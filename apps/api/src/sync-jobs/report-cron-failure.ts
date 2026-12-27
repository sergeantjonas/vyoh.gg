import * as Sentry from "@sentry/nestjs";

/**
 * For a `@Cron` handler that does not run through `SyncJobRegistry`. Nest only
 * logs what a job throws, and Sentry cannot wrap the decorator itself: it hooks
 * into `require`, and `@nestjs/schedule` is an ES module since version 12.
 */
export async function reportCronFailure(
  job: string,
  work: () => Promise<unknown>
): Promise<void> {
  try {
    await work();
  } catch (err) {
    Sentry.captureException(err, { tags: { syncJob: job } });
    throw err;
  }
}
