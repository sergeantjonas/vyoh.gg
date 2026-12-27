import { SplashProvider } from "@/lol/_shared/assets/splash-backdrop";
import { liveGameQueryOptions } from "@/lol/matches/use-live-match";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { RouteComponent } from "@tanstack/react-router";
import type { LiveMatch } from "@vyoh/shared";
import { type ReactNode, act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { meQueryOptions } from "./identity/use-me";
import { Route } from "./routes/lol/$accountSlug/live";

// Beside root-route.test.tsx rather than in src/routes/, for the reason given
// there.

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children?: ReactNode }) => <a href="/lol/ahri">{children}</a>,
}));

const account = {
  slug: "ahri",
  region: "euw1",
  gameName: "Vyoh",
  tagLine: "Ahri",
} as const;

const match: LiveMatch = {
  gameId: 1,
  gameStartTime: 0,
  gameLength: 600,
  polledAt: Date.parse("2026-12-27T12:00:00Z"),
  queueId: 420,
  mapId: 11,
  gameMode: "CLASSIC",
  platformId: "EUW1",
  participants: [],
  bans: [],
};

const LivePage = Route.options.component as RouteComponent;

function page(live: LiveMatch | null) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY, retry: false } },
  });
  client.setQueryData(meQueryOptions().queryKey, { lol: [account] } as never);
  client.setQueryData(liveGameQueryOptions(account).queryKey, live);
  return (
    <QueryClientProvider client={client}>
      <SplashProvider>
        <LivePage />
      </SplashProvider>
    </QueryClientProvider>
  );
}

// The router plugin code-splits the component, and `renderToString` cannot wait.
beforeAll(async () => {
  await LivePage.preload?.();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the live page keeps the server's markup", () => {
  it.each([
    { state: "no game", live: null, served: /Not currently in a game/ },
    { state: "a running game", live: match, served: /animate-pulse/ },
  ])("with $state", async ({ live, served }) => {
    vi.spyOn(Route, "useParams").mockReturnValue({ accountSlug: "ahri" });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {}))
    );
    vi.useFakeTimers({ toFake: ["Date"], now: match.polledAt });
    const container = document.createElement("div");
    container.innerHTML = renderToString(page(live));
    expect(container.innerHTML).toMatch(served);
    expect(container.innerHTML).not.toMatch(/opacity:\s*0[;"]/);

    // The match clock moves on between the server's render and the browser's.
    vi.setSystemTime(match.polledAt + 5_000);
    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(container, page(live), { onRecoverableError })
    );

    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container.textContent).toContain(live ? "10:05" : "Not currently in a game");
    act(() => root.unmount());
  });
});
