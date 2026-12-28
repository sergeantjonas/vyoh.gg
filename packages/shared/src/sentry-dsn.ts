/**
 * Where the errors of the site go, from the browser and from the page server. An
 * address that takes reports and gives nothing back, and that every page has to
 * hold anyway. The api has one of its own, which nobody sees, so that is a secret.
 */
export const WEB_SENTRY_DSN =
  'https://5385bf32fae752efb9f9aa45241415bf@o4512098519220224.ingest.de.sentry.io/4512098568241232';

/**
 * The DSN for the page server, which is off without one. Only the live version
 * reports: the one that a deploy told its commit, and that is no check of a new
 * version. A `SENTRY_DSN` wins, also an empty one, so a trial of an image reports
 * to a stand-in or not at all.
 */
export function pageServerDsn(env: Record<string, string | undefined>): string | undefined {
  if (env.SENTRY_DSN !== undefined) return env.SENTRY_DSN;
  const isDeployed = Boolean(env.COMMIT || env.BUILD_COMMIT) && env.NODE_ENV === 'production';
  const isTrial = [env.DEPLOY_CHECK, env.EXAMPLE_SECRETS].some((set) => set && set !== 'false');
  return isDeployed && !isTrial ? WEB_SENTRY_DSN : undefined;
}
