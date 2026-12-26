import { useAccountFromSlug } from "@/lol/_shared/account/use-account-from-slug";
import { useSplashChampion } from "@/lol/_shared/assets/splash-backdrop";
import {
  useChampionAliasFromName,
  useChampionName,
  useChampions,
} from "@/lol/champions/use-champions";
import { useCachedMatchesWindow } from "@/lol/matches/use-matches";
import { usePatchChanges } from "@/lol/patches/use-patch-changes";
import { usePatchList } from "@/lol/patches/use-patch-list";
import { fireEvent, render, screen } from "@testing-library/react";
import type {
  LolAccount,
  MatchSummary,
  PatchChangesResponse,
  PatchListEntry,
} from "@vyoh/shared";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PatchesPage } from "./patches-page";

const navigateMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigateMock,
  Link: ({ to, hash, children }: { to: string; hash: string; children: ReactNode }) => (
    <a href={`${to}#${hash}`}>{children}</a>
  ),
}));

vi.mock("@/lol/_shared/account/use-account-from-slug", () => ({
  useAccountFromSlug: vi.fn(),
}));

vi.mock("@/lol/matches/use-matches", () => ({
  useCachedMatchesWindow: vi.fn(),
}));

vi.mock("@/lol/champions/use-champions", () => ({
  useChampionName: vi.fn(),
  useChampionAliasFromName: vi.fn(),
  useChampions: vi.fn(),
}));

vi.mock("@/lol/patches/use-patch-list", () => ({
  usePatchList: vi.fn(),
}));

vi.mock("@/lol/patches/use-patch-changes", () => ({
  usePatchChanges: vi.fn(),
}));

vi.mock("@/lol/_shared/assets/splash-backdrop", () => ({
  useSplashChampion: vi.fn(),
}));

vi.mock("@/lol/_shared/assets/champion-square-icon", () => ({
  ChampionSquareIcon: ({ alt, championName }: { alt: string; championName: string }) => (
    <img alt={alt} data-champion={championName} />
  ),
}));

vi.mock("@/lol/_shared/assets/item-icon", () => ({
  ItemIcon: ({ alt }: { alt: string }) => <img alt={alt} />,
}));

function setupChampions() {
  vi.mocked(useChampions).mockReturnValue({
    isSuccess: true,
  } as unknown as ReturnType<typeof useChampions>);
  vi.mocked(useChampionName).mockReturnValue((alias: string) => alias);
  vi.mocked(useChampionAliasFromName).mockReturnValue((name: string) => name);
}

function mockPatchList(
  list: PatchListEntry[] | undefined,
  extra: { isError?: boolean; refetch?: () => void } = {}
) {
  vi.mocked(usePatchList).mockReturnValue({
    data: list,
    isError: extra.isError ?? false,
    refetch: extra.refetch ?? vi.fn(),
  } as unknown as ReturnType<typeof usePatchList>);
}

function mockPatchChanges(value: {
  data?: PatchChangesResponse | undefined;
  isPending?: boolean;
  isError?: boolean;
  refetch?: () => void;
}) {
  vi.mocked(usePatchChanges).mockReturnValue({
    data: value.data,
    isPending: value.isPending ?? false,
    isError: value.isError ?? false,
    refetch: value.refetch ?? vi.fn(),
  } as unknown as ReturnType<typeof usePatchChanges>);
}

function mockMatches(matches: MatchSummary[] | undefined) {
  vi.mocked(useCachedMatchesWindow).mockReturnValue({
    data: matches ? { matches, total: matches.length } : undefined,
  } as unknown as ReturnType<typeof useCachedMatchesWindow>);
}

beforeEach(() => {
  setupChampions();
  vi.mocked(useAccountFromSlug).mockReturnValue({
    slug: "jonas-euw",
  } as unknown as LolAccount);
  mockMatches([]);
});

afterEach(() => {
  navigateMock.mockReset();
  vi.mocked(useAccountFromSlug).mockReset();
  vi.mocked(useCachedMatchesWindow).mockReset();
  vi.mocked(useChampions).mockReset();
  vi.mocked(useChampionName).mockReset();
  vi.mocked(useChampionAliasFromName).mockReset();
  vi.mocked(usePatchList).mockReset();
  vi.mocked(usePatchChanges).mockReset();
  vi.mocked(useSplashChampion).mockReset();
});

describe("PatchesPage", () => {
  it("renders the loading skeleton while the patch list is undefined", () => {
    mockPatchList(undefined);
    mockPatchChanges({ data: undefined, isPending: true });
    const { container } = render(
      <PatchesPage versionParam={undefined} asSlug="jonas-euw" />
    );
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(0);
  });

  it("renders the empty placeholder when no patches are synced yet", () => {
    mockPatchList([]);
    mockPatchChanges({ data: undefined });
    render(<PatchesPage versionParam={undefined} asSlug="jonas-euw" />);
    expect(screen.getByText(/No patches synced yet/)).toBeTruthy();
  });

  it("renders the patch header and champion list when changes load", () => {
    mockPatchList([
      { version: "16.10.1", patchDate: "2026-05-08T00:00:00Z" },
    ] as PatchListEntry[]);
    mockPatchChanges({
      data: {
        patchVersion: "16.10.1",
        champions: [
          {
            champion: "Ahri",
            changes: [
              {
                ability: "Q",
                slot: "Q",
                abilityIndex: 0,
                changeType: "buff",
                changeText: "Damage up",
              },
            ],
          },
        ],
        items: [],
        runes: [],
      } as unknown as PatchChangesResponse,
    });
    render(<PatchesPage versionParam={undefined} asSlug="jonas-euw" />);
    expect(screen.getByText(/Patch 16\.10\.1/)).toBeTruthy();
    expect(screen.getByText(/Champion changes/)).toBeTruthy();
    expect(screen.getByText("Ahri")).toBeTruthy();
    expect(screen.getByText(/1 champion changed/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Disclaimers" }).getAttribute("href")).toBe(
      "/status#disclaimers"
    );
  });

  it("anchors view-transition-name on the patch header and per-champion rows so cross-version morphs pair", () => {
    mockPatchList([
      { version: "16.10.1", patchDate: "2026-05-08T00:00:00Z" },
    ] as PatchListEntry[]);
    mockPatchChanges({
      data: {
        patchVersion: "16.10.1",
        champions: [
          {
            champion: "Ahri",
            championAlias: "Ahri",
            changes: [{ changeType: "buff", changeText: "Damage up" }],
          },
          {
            champion: "Lee Sin",
            championAlias: "LeeSin",
            changes: [{ changeType: "nerf", changeText: "Mana cost up" }],
          },
        ],
        items: [],
        runes: [],
      } as unknown as PatchChangesResponse,
    });
    const { container } = render(
      <PatchesPage versionParam={undefined} asSlug="jonas-euw" />
    );
    const header = screen.getByText(/Patch 16\.10\.1/) as HTMLElement;
    expect(header.style.viewTransitionName).toBe("patches-header");
    const championLis = Array.from(
      container.querySelectorAll<HTMLLIElement>("li")
    ).filter((li) => (li.style.viewTransitionName ?? "").startsWith("patches-champion-"));
    expect(championLis.map((li) => li.style.viewTransitionName)).toEqual([
      "patches-champion-Ahri",
      "patches-champion-LeeSin",
    ]);
  });

  it("names the icon by the api's alias before the champion map can reverse the display name", () => {
    // Pre-load, the client reverse lookup hands the display name straight
    // back, and the proxy has no `wukong` — only `monkeyking`.
    vi.mocked(useChampions).mockReturnValue({
      isSuccess: false,
    } as unknown as ReturnType<typeof useChampions>);
    mockPatchList([
      { version: "16.10.1", patchDate: "2026-05-08T00:00:00Z" },
    ] as PatchListEntry[]);
    mockPatchChanges({
      data: {
        patchVersion: "16.10.1",
        champions: [
          {
            champion: "Wukong",
            championId: 62,
            championAlias: "MonkeyKing",
            changes: [{ changeType: "buff", changeText: "Damage up" }],
          },
        ],
        items: [],
        runes: [],
      } as unknown as PatchChangesResponse,
    });
    render(<PatchesPage versionParam={undefined} asSlug="jonas-euw" />);
    expect(screen.getByAltText("Wukong").getAttribute("data-champion")).toBe(
      "MonkeyKing"
    );
  });

  it("filters to 'my champions' when the toggle is pressed and shows the empty message when none match", () => {
    mockPatchList([
      { version: "16.10.1", patchDate: null },
    ] as unknown as PatchListEntry[]);
    mockPatchChanges({
      data: {
        patchVersion: "16.10.1",
        champions: [
          {
            champion: "Ahri",
            changes: [
              {
                ability: null,
                slot: null,
                abilityIndex: 0,
                changeType: "buff",
                changeText: "x",
              },
            ],
          },
        ],
        items: [],
        runes: [],
      } as unknown as PatchChangesResponse,
    });
    render(<PatchesPage versionParam={undefined} asSlug="jonas-euw" />);
    expect(screen.getByText("Ahri")).toBeTruthy();
    fireEvent.click(screen.getByText("My champions only"));
    expect(
      screen.getByText(/None of your most-played champions were changed/)
    ).toBeTruthy();
  });

  it("renders the empty message when zero champions changed this patch", () => {
    mockPatchList([
      { version: "16.10.1", patchDate: null },
    ] as unknown as PatchListEntry[]);
    mockPatchChanges({
      data: {
        patchVersion: "16.10.1",
        champions: [],
        items: [],
        runes: [],
      } as unknown as PatchChangesResponse,
    });
    render(<PatchesPage versionParam={undefined} asSlug="jonas-euw" />);
    expect(screen.getByText(/No champion changes for this patch/)).toBeTruthy();
    expect(screen.getByText(/0 champions changed/)).toBeTruthy();
  });

  it("renders the collapsible Item changes section and toggles it open on click", () => {
    mockPatchList([
      { version: "16.10.1", patchDate: null },
    ] as unknown as PatchListEntry[]);
    mockPatchChanges({
      data: {
        patchVersion: "16.10.1",
        champions: [],
        items: [
          {
            name: "Trinity Force",
            entityId: 3078,
            changes: [{ changeType: "buff", changeText: "AD up" }],
          },
        ],
        runes: [],
      } as unknown as PatchChangesResponse,
    });
    render(<PatchesPage versionParam={undefined} asSlug="jonas-euw" />);
    const trigger = screen.getByRole("button", { name: /Item changes/ });
    expect(trigger).toBeTruthy();
    expect(screen.queryByAltText("Trinity Force")).toBeNull();
    fireEvent.click(trigger);
    expect(screen.getByAltText("Trinity Force")).toBeTruthy();
  });

  it("renders the collapsible Rune changes section when runes are present", () => {
    mockPatchList([
      { version: "16.10.1", patchDate: null },
    ] as unknown as PatchListEntry[]);
    mockPatchChanges({
      data: {
        patchVersion: "16.10.1",
        champions: [],
        items: [],
        runes: [
          {
            name: "Conqueror",
            entityId: 8010,
            changes: [{ changeType: "nerf", changeText: "Stacks tuned" }],
          },
        ],
      } as unknown as PatchChangesResponse,
    });
    render(<PatchesPage versionParam={undefined} asSlug="jonas-euw" />);
    expect(screen.getByRole("button", { name: /Rune changes/ })).toBeTruthy();
  });

  it("sorts the user's most-played champion to the top of the list", () => {
    mockMatches([
      { remake: false, champion: "Ahri" },
      { remake: false, champion: "Ahri" },
      { remake: false, champion: "Lux" },
    ] as unknown as MatchSummary[]);
    mockPatchList([
      { version: "16.10.1", patchDate: null },
    ] as unknown as PatchListEntry[]);
    mockPatchChanges({
      data: {
        patchVersion: "16.10.1",
        champions: [
          { champion: "Brand", changes: [{ changeType: "buff", changeText: "x" }] },
          { champion: "Ahri", changes: [{ changeType: "buff", changeText: "x" }] },
          { champion: "Lux", changes: [{ changeType: "buff", changeText: "x" }] },
        ],
        items: [],
        runes: [],
      } as unknown as PatchChangesResponse,
    });
    const { container } = render(
      <PatchesPage versionParam={undefined} asSlug="jonas-euw" />
    );
    const firstName = container.querySelector("ul li");
    expect(firstName?.textContent).toContain("Ahri");
  });

  it("claims the page splash for the headline champion (most-played changed)", () => {
    mockMatches([
      { remake: false, champion: "Ahri" },
      { remake: false, champion: "Ahri" },
    ] as unknown as MatchSummary[]);
    mockPatchList([
      { version: "16.10.1", patchDate: null },
    ] as unknown as PatchListEntry[]);
    mockPatchChanges({
      data: {
        patchVersion: "16.10.1",
        champions: [
          { champion: "Brand", changes: [{ changeType: "buff", changeText: "x" }] },
          { champion: "Ahri", changes: [{ changeType: "buff", changeText: "x" }] },
        ],
        items: [],
        runes: [],
      } as unknown as PatchChangesResponse,
    });
    render(<PatchesPage versionParam={undefined} asSlug="jonas-euw" />);
    expect(vi.mocked(useSplashChampion)).toHaveBeenLastCalledWith("Ahri");
  });

  it("mounts the cascade: bare header staggers, frosted cards use the frost-safe variant", () => {
    mockPatchList([
      { version: "16.10.1", patchDate: null },
    ] as unknown as PatchListEntry[]);
    mockPatchChanges({
      data: {
        patchVersion: "16.10.1",
        champions: [
          { champion: "Ahri", changes: [{ changeType: "buff", changeText: "x" }] },
        ],
        items: [
          {
            name: "Trinity Force",
            entityId: 3078,
            changes: [{ changeType: "buff", changeText: "AD up" }],
          },
        ],
        runes: [],
      } as unknown as PatchChangesResponse,
    });
    const { container } = render(
      <PatchesPage versionParam={undefined} asSlug="jonas-euw" />
    );
    expect(container.querySelectorAll("[data-mount-stagger]").length).toBe(3);
    // Frosted cards must ride the translate-only variant — animating their
    // opacity would suppress backdrop-filter until the fade completes.
    const frosted = container.querySelectorAll("[data-mount-stagger-frosted]");
    expect(frosted.length).toBe(2);
    for (const el of frosted) {
      expect(el.className).toContain("backdrop-blur-sm");
      expect(el.hasAttribute("data-mount-stagger")).toBe(false);
    }
  });

  it("claims no splash while the patch has no champion changes", () => {
    mockPatchList([
      { version: "16.10.1", patchDate: null },
    ] as unknown as PatchListEntry[]);
    mockPatchChanges({
      data: {
        patchVersion: "16.10.1",
        champions: [],
        items: [],
        runes: [],
      } as unknown as PatchChangesResponse,
    });
    render(<PatchesPage versionParam={undefined} asSlug="jonas-euw" />);
    expect(vi.mocked(useSplashChampion)).toHaveBeenLastCalledWith(null);
  });

  describe("neutral mode (no asSlug)", () => {
    it("hides the 'My champions only' toggle", () => {
      mockPatchList([
        { version: "16.10.1", patchDate: null },
      ] as unknown as PatchListEntry[]);
      mockPatchChanges({
        data: {
          patchVersion: "16.10.1",
          champions: [
            { champion: "Ahri", changes: [{ changeType: "buff", changeText: "x" }] },
          ],
          items: [],
          runes: [],
        } as unknown as PatchChangesResponse,
      });
      render(<PatchesPage versionParam={undefined} asSlug={undefined} />);
      expect(screen.queryByText("My champions only")).toBeNull();
    });

    it("does not fetch matches and renders champions in alpha order", () => {
      mockMatches([
        { remake: false, champion: "Ahri" },
        { remake: false, champion: "Ahri" },
      ] as unknown as MatchSummary[]);
      mockPatchList([
        { version: "16.10.1", patchDate: null },
      ] as unknown as PatchListEntry[]);
      mockPatchChanges({
        data: {
          patchVersion: "16.10.1",
          champions: [
            { champion: "Brand", changes: [{ changeType: "buff", changeText: "x" }] },
            { champion: "Ahri", changes: [{ changeType: "buff", changeText: "x" }] },
          ],
          items: [],
          runes: [],
        } as unknown as PatchChangesResponse,
      });
      const { container } = render(
        <PatchesPage versionParam={undefined} asSlug={undefined} />
      );
      const firstName = container.querySelector("ul li");
      // Alpha order: Ahri before Brand. Matches mock was wired but the page
      // ignores match data when asSlug is absent, so play-counts don't apply.
      expect(firstName?.textContent).toContain("Ahri");
      expect(screen.queryByText(/Yours are ringed/)).toBeNull();
    });
  });

  describe("version selection UI", () => {
    it("renders 'current' marker on the newest patch in neutral mode", () => {
      mockPatchList([
        { version: "16.10.1", patchDate: null },
        { version: "16.9.1", patchDate: null },
      ] as unknown as PatchListEntry[]);
      mockPatchChanges({
        data: {
          patchVersion: "16.10.1",
          champions: [],
          items: [],
          runes: [],
        } as unknown as PatchChangesResponse,
      });
      render(<PatchesPage versionParam={undefined} asSlug={undefined} />);
      expect(screen.getByText("current")).toBeTruthy();
    });

    it("omits the 'current' marker when viewing a non-newest patch", () => {
      mockPatchList([
        { version: "16.10.1", patchDate: null },
        { version: "16.9.1", patchDate: null },
      ] as unknown as PatchListEntry[]);
      mockPatchChanges({
        data: {
          patchVersion: "16.9.1",
          champions: [],
          items: [],
          runes: [],
        } as unknown as PatchChangesResponse,
      });
      render(<PatchesPage versionParam="16.9.1" asSlug={undefined} />);
      expect(screen.queryByText("current")).toBeNull();
    });
  });

  // A failed query leaves `data` undefined exactly like a pending one, so the
  // loading gate cannot tell them apart on its own. Before this branch existed
  // an outage parked the page on its skeleton with nothing left to advance it.
  describe("when a query fails", () => {
    it("stops holding the skeleton when the patch list fails", () => {
      mockPatchList(undefined, { isError: true });
      mockPatchChanges({ data: undefined });

      const { container } = render(
        <PatchesPage versionParam={undefined} asSlug="jonas-euw" />
      );

      expect(container.querySelectorAll(".animate-pulse").length).toBe(0);
      expect(screen.getByText(/unavailable right now/)).toBeTruthy();
    });

    it("does not claim the patches simply haven't synced", () => {
      // `PatchesEmpty` states a fact about the sync schedule. During an outage
      // that sends the visitor away to wait for something that already ran.
      mockPatchList([
        { version: "16.10.1", patchDate: null },
      ] as unknown as PatchListEntry[]);
      mockPatchChanges({ data: undefined, isError: true });

      render(<PatchesPage versionParam={undefined} asSlug="jonas-euw" />);

      expect(screen.queryByText(/No patches synced yet/)).toBeNull();
      expect(screen.getByText(/unavailable right now/)).toBeTruthy();
    });

    it("still renders the page when only the list fails and the version is in the path", () => {
      // The `$version` loader tolerates a failed list precisely because this
      // renders. An error branch that bailed on any failure would undo that.
      mockPatchList(undefined, { isError: true });
      mockPatchChanges({
        data: {
          patchVersion: "16.9.1",
          champions: [],
          items: [],
          runes: [],
        } as unknown as PatchChangesResponse,
      });

      render(<PatchesPage versionParam="16.9.1" asSlug={undefined} />);

      expect(screen.queryByText(/unavailable right now/)).toBeNull();
      expect(screen.getByText(/16\.9\.1/)).toBeTruthy();
    });

    it("retries only the query that failed", () => {
      const refetchList = vi.fn();
      const refetchChanges = vi.fn();
      mockPatchList(undefined, { isError: true, refetch: refetchList });
      mockPatchChanges({ data: undefined, refetch: refetchChanges });

      render(<PatchesPage versionParam={undefined} asSlug="jonas-euw" />);
      fireEvent.click(screen.getByRole("button", { name: /try again/i }));

      expect(refetchList).toHaveBeenCalled();
      expect(refetchChanges).not.toHaveBeenCalled();
    });
  });
});
