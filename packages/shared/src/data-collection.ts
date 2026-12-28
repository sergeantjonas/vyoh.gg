/**
 * What the error tracker may collect by itself, for the browser, the page server
 * and the api alike. Everything left out of this object is collected: who the
 * visitor is, the bodies of requests, the values in a query, and the local
 * variables of every function in a stack.
 *
 * So each `Sentry.init` takes it with `satisfies ExhaustiveDataCollection`. When
 * an update of the SDK can collect something new, the typecheck fails until it
 * is decided here. No type of Sentry's in this file, because this package does
 * not depend on it.
 *
 * `scrubPayload` still runs over what is left. This decides what is picked up at
 * all, and that one takes credentials out of it.
 */
export const DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: {
    // Named one by one, because nginx puts the visitor's address in two others.
    // A name counts when it *contains* one of these, so `accept-language` passes.
    request: {
      allow: [
        "host",
        "user-agent",
        "referer",
        "accept",
        "content-type",
        "content-length",
      ],
    },
    response: false,
  },
  httpBodies: [],
  // Which filter or sort a page had on when it broke. The SDK blanks the ones
  // named like a credential.
  urlQueryParams: true,
  databaseQueryData: false,
  stackFrameVariables: false,
  // Lines of our own source around a frame. The repo is public.
  frameContextLines: 7,
  // Nothing here uses these four.
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  queues: false,
};
