// Firefox engine detection. Use sparingly — feature detection beats UA
// sniffing in almost every case. Paired with `is-webkit.ts`. Never call it
// directly in a render, because the server render does not know the engine: go
// through a hook with a server snapshot, such as `useViewTransitionsSupported()`.
// A style that depends on it goes behind `@supports (-moz-appearance: none)`, as
// the orb's entrance does.
//
// `navigator.userAgent.includes("Firefox")` catches desktop Firefox plus
// mobile Firefox on Android. On iOS, Firefox wraps WKWebView so its UA also
// reports "FxiOS" but `isWebKit()` already catches that case — there is no
// "Firefox engine" on iOS to worry about here.
//
// Cached at module load. The UA string does not change at runtime.
const cached: boolean =
  typeof navigator !== "undefined" && navigator.userAgent.includes("Firefox");

export function isFirefox(): boolean {
  return cached;
}
