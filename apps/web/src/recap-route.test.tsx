import type { MatchSummary } from "@vyoh/shared";
import type { ComponentType, ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Beside route-loaders.test.ts, not in src/routes/: see root-route.test.tsx.

const data = vi.hoisted(() => ({ matches: undefined as MatchSummary[] | undefined }));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    createFileRoute: () => (options: object) => ({
      options,
      useParams: () => ({ accountSlug: "ahri" }),
    }),
    Link: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  };
});
vi.mock("@/lol/_shared/account/use-account-from-slug", () => ({
  useAccountFromSlug: () => undefined,
}));
vi.mock("@/lol/_shared/assets/splash-backdrop", () => ({ useSplashChampion: () => {} }));
vi.mock("@/lol/_shared/patch/use-ddragon-version", () => ({
  useDDragonVersion: () => "16.24.1",
}));
vi.mock("@/lol/_shared/serious-queues/serious-queues", () => ({
  useSeriousMatches: () => ({ matches: data.matches }),
}));
vi.mock("@/lol/champions/use-champions", () => ({
  useChampionName: () => (alias: string) => alias,
}));
vi.mock("@/lol/matches/use-matches", () => ({
  useCachedMatchesWindow: () => ({
    data: data.matches && { matches: data.matches, total: data.matches.length },
    isPending: data.matches === undefined,
  }),
}));
vi.mock("@/lol/profile/use-duos", () => ({ useDuos: () => ({ data: undefined }) }));
vi.mock("@/lol/profile/use-rank-history", () => ({
  useRankHistory: () => ({ data: undefined }),
}));

const { Route } = await import("./routes/lol/$accountSlug/recap");
type SplitComponent = ComponentType & { preload: () => Promise<unknown> };
const RecapPage = (Route as unknown as { options: { component: SplitComponent } }).options
  .component;
// The router plugin splits the component off; without this the render suspends.
await RecapPage.preload();

function played(index: number): MatchSummary {
  return {
    matchId: `EUW1_${index}`,
    queueId: 420,
    champion: "Ahri",
    kills: 8,
    deaths: 2,
    assists: 6,
    win: index % 3 !== 0,
    durationSec: 1800,
    playedAt: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(),
    remake: false,
    teamPosition: "MIDDLE",
    gameVersion: index < 10 ? "16.1.1.1" : "16.2.1.1",
    teamGoldDiffAt15: 0,
  } as MatchSummary;
}

describe("the served recap page", () => {
  // React never repairs a style the server wrote, so what is not marked for the
  // stylesheet shows late, or never, for visitors with reduced motion.
  it.each([
    ["before the matches are known", undefined, "Signature game"],
    ["with matches", Array.from({ length: 20 }, (_, i) => played(i)), "Standout win"],
  ])("marks everything it hides for an entrance, %s", (_, matches, landmark) => {
    data.matches = matches;
    const page = document.createElement("div");
    page.innerHTML = renderToString(<RecapPage />);
    expect(page.textContent).toContain(landmark);

    const hidden = [
      ...page.querySelectorAll('[style*="opacity:0"], [style*="clip-path:inset"]'),
    ];
    expect(hidden.length).toBeGreaterThan(5);
    const unmarked = hidden.filter((el) => !el.classList.contains("motion-entrance"));
    expect(unmarked.map((el) => el.textContent)).toEqual([]);
  });
});
