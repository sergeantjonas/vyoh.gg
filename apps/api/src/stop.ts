// Ends the process with code 0 when it is asked to stop. `main.ts` imports this
// before everything else: a container's first process ignores a signal that it
// does not listen to yet, and loading the rest takes most of a second.
//
// Nest's `enableShutdownHooks` is not used, because it closes the database while
// jobs still use it, waits for the live streams, which never end, and then ends
// by the signal and not with 0. A job that is under way is cut off here, as it is
// by a crash. Postgres takes back what was not committed, and the next run of
// the job does the rest.
import type { Server, ServerResponse } from 'node:http';

/** What a request that is under way may still take. */
const LAST_REQUESTS_MS = 5_000;
/** Docker kills a container after ten seconds, without a word. */
const GIVE_UP_MS = 8_000;

let server: Server | undefined;
let isStopping = false;
const streams = new Set<ServerResponse>();

process.on('SIGTERM', stop);
process.on('SIGINT', stop);

/** From now on, stopping waits for what this server is answering. */
export function closeWhenStopping(started: Server): void {
  server = started;
  started.prependListener('request', (request, response: ServerResponse) => {
    if (!request.headers.accept?.includes('text/event-stream')) return;
    streams.add(response);
    response.once('close', () => streams.delete(response));
  });
}

async function stop(signal: NodeJS.Signals): Promise<void> {
  if (isStopping) return;
  isStopping = true;
  console.log(`api received ${signal}, stopping`);
  setTimeout(() => {
    console.error('stopping took too long');
    process.exit(1);
  }, GIVE_UP_MS).unref();
  if (server) await closeServer(server);
  // Not at the top, where it would delay the handlers above.
  const Sentry = await import('@sentry/nestjs');
  await Sentry.close(1_000);
  process.exit(0);
}

async function closeServer(started: Server): Promise<void> {
  const closed = new Promise((resolve) => started.close(resolve));
  for (const stream of streams) stream.end();
  // A connection stays open after its answer, and Node closes only those that
  // were idle at the start.
  const sweep = setInterval(() => started.closeIdleConnections(), 50);
  const last = setTimeout(() => started.closeAllConnections(), LAST_REQUESTS_MS);
  await closed;
  clearInterval(sweep);
  clearTimeout(last);
}
