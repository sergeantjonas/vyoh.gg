import { setSourceMapsSupport } from 'node:module';
import * as Sentry from '@sentry/node';
import { DATA_COLLECTION, scrubPayload } from '@vyoh/shared';
import { isClientDisconnect } from './client-disconnect.ts';

/**
 * Error reporting for the SSR tier. Imported first in `index.ts` for its side
 * effect; an absent `SENTRY_DSN` disables the SDK, so this is inert until the
 * value is set and silent in every local run.
 *
 * Kept erasable-syntax-only along with the rest of `server/` — this file runs as
 * raw TypeScript under Node's type stripping, not through a build.
 */

// A stack from the built bundle then names the file and line that it came from.
// Node reads the maps from disk, so nothing has to be uploaded to Sentry. Before
// the bundle is loaded, because Node only remembers the map of what it loads
// after this. Without those of libraries, which only cost memory.
setSourceMapsSupport(true, { nodeModules: false });

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.NODE_ENV ?? 'development',
  release: process.env.BUILD_COMMIT || undefined,
  dataCollection: DATA_COLLECTION satisfies Sentry.ExhaustiveDataCollection,
  // Repeats are sent too, for the reason in the api's `instrument.ts`.
  integrations: (defaults) => defaults.filter(({ name }) => name !== 'Dedupe'),
  // Tracing is omitted rather than zeroed, and `|| 1` rather than `??`, for the reasons
  // spelled out in the api's `instrument.ts`: a zero still installs the whole
  // performance stack, and a set-but-empty sample rate parses to 0 and silently
  // discards every error.
  sampleRate: Number(process.env.SENTRY_SAMPLE_RATE || 1),
  beforeSend: (event) => (isClientDisconnect(event) ? null : scrubPayload(event)),
  beforeSendTransaction: scrubPayload,
  beforeBreadcrumb: scrubPayload,
});
