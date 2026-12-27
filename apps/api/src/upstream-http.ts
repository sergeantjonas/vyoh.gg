import { Agent, setGlobalDispatcher } from "undici";

// Node's `fetch` speaks HTTP/2 since version 26, and puts everything for one host
// on a single connection. The 242 pictures of a few pages took 7 seconds that way
// and 2.5 over HTTP/1.1, and one of them ran into its limit of 5 seconds.
//
// Imported for its side effect: it sets what Node's own `fetch` uses. Only the api
// itself does so, and not the scripts.
setGlobalDispatcher(new Agent({ allowH2: false }));
