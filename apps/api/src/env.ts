export function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required env var: ${key}`);
  }
  return value;
}

/** The site. `www` is an origin of its own to a browser, though nginx only sends it on. */
const LIVE_WEB_ORIGIN = 'https://vyoh.gg,https://www.vyoh.gg';

/** `WEB_ORIGIN` wins, for a trial of the image on another address. Unset in dev. */
export function readWebOrigin(env: NodeJS.ProcessEnv): string | undefined {
  return env.WEB_ORIGIN || (env.NODE_ENV === 'production' ? LIVE_WEB_ORIGIN : undefined);
}

/**
 * Any localhost port. Dev serves the app on :2009 and probes bind ephemeral
 * ports, so pinning one number would break both.
 */
const LOCALHOST_ORIGINS = /^http:\/\/localhost:\d+$/;

/**
 * Resolve what `readWebOrigin` gives into what `enableCors` wants: a
 * comma-separated list of absolute origins, or in dev the localhost pattern.
 */
export function resolveCorsOrigin(value: string | undefined): string[] | RegExp {
  const origins = splitOrigins(value);
  return origins.length > 0 ? origins : LOCALHOST_ORIGINS;
}

/** Where the Vite dev server runs — the api is on :2010, so a relative redirect misses it. */
const DEV_WEB_ORIGIN = 'http://localhost:2009';

/**
 * The absolute origin to send a browser back to after an OAuth round-trip.
 *
 * In production api and web share one host behind nginx, so this is the site
 * itself and the first `WEB_ORIGIN` entry is it (apex first, `www` second, by
 * convention of how the var is written). In dev they are different ports, so a
 * relative `Location: /status` would land on the api's own status endpoint
 * rather than the page.
 */
export function resolveWebOrigin(value: string | undefined): string {
  return splitOrigins(value)[0] ?? DEV_WEB_ORIGIN;
}

function splitOrigins(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}
