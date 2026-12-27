import { queryOptions, useQuery } from "@tanstack/react-query";
import type { DDragonVersion } from "@vyoh/shared";

import { API_URL } from "@/lib/api-url";
import { HttpError } from "@/lib/http-error";

// Only reached when the api could not name a version. DDragon drops old
// versions, so a profile icon can 404 under it; the wiki-sourced images only
// use it as a cache key.
const FALLBACK_VERSION = "16.24.1";

async function fetchDDragonVersion(): Promise<string> {
  const res = await fetch(`${API_URL}/lol/patches/ddragon-version`);
  if (!res.ok) {
    throw new HttpError(res.status, `Failed to load DDragon version: HTTP ${res.status}`);
  }
  const { version } = (await res.json()) as DDragonVersion;
  // Thrown rather than replaced by the fallback, which would be cached for the
  // whole session and, from the server render, handed to the browser as fact.
  // An HttpError because the api has already logged the outage.
  if (!version) throw new HttpError(503, "The api has no DDragon version yet");
  return version;
}

export function ddragonVersionQueryOptions() {
  return queryOptions({
    queryKey: ["ddragon-version"],
    queryFn: fetchDDragonVersion,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  });
}

// The full DDragon version (e.g. "16.24.1"), used as the `:patch` segment of
// the api's `/img/lol/*` proxy. Deliberately NOT sourced from
// `useLolStatic().patchVersion`: that field is the truncated year-display form
// ("26.10") for human-readable headers, and the image proxy resolves real CDN
// paths from the full string.
//
// The root loader primes it, so the served HTML already carries the URLs the
// browser will keep. Without that, every image is requested twice: once under
// the fallback and again when the real version lands.
export function useDDragonVersion(): string {
  const { data } = useQuery(ddragonVersionQueryOptions());
  return data ?? FALLBACK_VERSION;
}
