declare const __BUILD_TIME__: string;
declare const __BUILD_COMMIT__: string;

// Merges into the interface vite/client declares. Without this, the var comes
// back as `any` through that interface's index signature, so a typo in the
// name would silently read `undefined` and fall through to the dev origin.
interface ImportMetaEnv {
  /** Another public origin of the api than the live one, for a trial of a build. See `src/lib/api-url.ts`. */
  readonly VITE_API_URL?: string;
  /** Another Sentry than the live one, for a trial of a build. See `src/instrument.ts`. */
  readonly VITE_SENTRY_DSN?: string;
}
