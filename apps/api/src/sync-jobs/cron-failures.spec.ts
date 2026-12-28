import * as Sentry from '@sentry/nestjs';
import { expect, it } from 'vitest';
import type { LolService } from '../lol/lol.service';
import type { MatchEventsService } from '../lol/match-events.service';

// The real SDK, not a mock: a job that does not run through `SyncJobRegistry` is
// reported only because Sentry changes `@Cron` while its module loads. An update
// of either library can end that without a word, as `@nestjs/schedule` 12 did.
it('reports a job that fails to Sentry, once', async () => {
  const reports: unknown[] = [];
  Sentry.init({
    dsn: 'http://public@localhost/1',
    // As in `instrument.ts`. With it, the SDK would hide a second report here.
    integrations: (defaults) => defaults.filter(({ name }) => name !== 'Dedupe'),
    transport: () => ({ send: async () => ({}), flush: async () => true }),
    beforeSend: (event) => {
      reports.push([event.exception?.values?.at(-1)?.value, event.tags]);
      return null;
    },
  });
  const { MatchSyncService } = await import('../lol/match-sync.service.js');
  const failure = new Error('no roster');
  const identity = {
    getSyncableLolAccounts: () => {
      throw failure;
    },
  };
  const job = new MatchSyncService(
    {} as LolService,
    identity as never,
    { emitSyncTick: () => {} } as unknown as MatchEventsService,
  );
  const once = [['no roster', { syncJob: 'match-sync' }]];

  await expect(job.syncAll()).rejects.toBe(failure);
  await Sentry.flush(1000);
  expect(reports).toEqual(once);

  // What a caller that catches it does, `BackgroundWork` for one.
  Sentry.captureException(failure);
  await Sentry.flush(1000);
  expect(reports).toEqual(once);
});
