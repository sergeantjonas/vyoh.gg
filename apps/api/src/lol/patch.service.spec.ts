import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../prisma/prisma.service";
import { SyncJobRegistry } from "../sync-jobs/sync-job-registry.service";
import { PatchService, truncateVersion, wikiPageTitle } from "./patch.service";

interface PatchPrismaStubs {
  patchVersion: {
    findFirst: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    upsert: ReturnType<typeof vi.fn>;
  };
  patchChange: {
    findMany: ReturnType<typeof vi.fn>;
    deleteMany: ReturnType<typeof vi.fn>;
    createMany: ReturnType<typeof vi.fn>;
  };
  lolChampion: { findMany: ReturnType<typeof vi.fn> };
  lolChampionAbility: { findMany: ReturnType<typeof vi.fn> };
  lolItem: { findMany: ReturnType<typeof vi.fn> };
  lolPerk: { findMany: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
}

function makePrisma(): PatchPrismaStubs {
  return {
    patchVersion: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    patchChange: {
      findMany: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    // Identity-resolution lookups: default to empty so the legacy tests
    // (which assert no DB content for these tables) see null championId /
    // abilityIndex / entityId on the wire. Tests that exercise the lookup
    // override these per-test.
    lolChampion: { findMany: vi.fn().mockResolvedValue([]) },
    lolChampionAbility: { findMany: vi.fn().mockResolvedValue([]) },
    lolItem: { findMany: vi.fn().mockResolvedValue([]) },
    lolPerk: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn().mockResolvedValue([]),
  };
}

function makeService(prisma: PatchPrismaStubs): PatchService {
  return new PatchService(prisma as unknown as PrismaService, new SyncJobRegistry());
}

describe("truncateVersion", () => {
  it("translates legacy season major to year-based (+10)", () => {
    expect(truncateVersion("16.10.1")).toBe("26.10");
    expect(truncateVersion("14.20.1")).toBe("24.20");
  });

  it("passes through when major already looks year-shaped (>= 20)", () => {
    expect(truncateVersion("26.10.1")).toBe("26.10");
  });

  it("returns input untouched when malformed", () => {
    expect(truncateVersion("notaversion")).toBe("notaversion");
    expect(truncateVersion("16")).toBe("16");
  });
});

describe("wikiPageTitle", () => {
  it("zero-pads single-digit minor to match wiki page naming", () => {
    expect(wikiPageTitle("26.9")).toBe("V26.09");
    expect(wikiPageTitle("26.1")).toBe("V26.01");
  });

  it("leaves two-digit minor untouched", () => {
    expect(wikiPageTitle("26.10")).toBe("V26.10");
  });
});

describe("PatchService.getCurrentChanges", () => {
  it("returns null version + no changes when no patches are synced yet", async () => {
    const prisma = makePrisma();
    prisma.patchVersion.findFirst.mockResolvedValue(null);

    const result = await makeService(prisma).getCurrentChanges(["Ahri"]);

    expect(result).toEqual({ patchVersion: null, changes: [] });
    expect(prisma.patchChange.findMany).not.toHaveBeenCalled();
  });

  it("returns the patch version with empty changes when no champion filter is given", async () => {
    const prisma = makePrisma();
    prisma.patchVersion.findFirst.mockResolvedValue({ version: "26.10" });

    const result = await makeService(prisma).getCurrentChanges([]);

    // Skip the DB hit entirely — PN2 always passes a filter, and an empty
    // filter is a "tell me the patch label" probe, not a request for the
    // entire patch's changes.
    expect(result).toEqual({ patchVersion: "26.10", changes: [] });
    expect(prisma.patchChange.findMany).not.toHaveBeenCalled();
  });

  it("carries the Riot alias a display name resolves to, so the icon needs no client lookup", async () => {
    const prisma = makePrisma();
    prisma.patchVersion.findFirst.mockResolvedValue({ version: "26.10" });
    prisma.patchChange.findMany.mockResolvedValue([
      { subject: "Wukong", ability: "Q", changeText: "Damage up.", changeType: "buff" },
    ]);
    prisma.lolChampion.findMany.mockResolvedValue([
      { id: 62, name: "Wukong", alias: "MonkeyKing" },
    ]);

    const result = await makeService(prisma).getCurrentChanges(["Wukong"]);

    expect(result.changes[0]).toMatchObject({
      champion: "Wukong",
      championId: 62,
      championAlias: "MonkeyKing",
    });
  });

  it("groups rows by champion and preserves DB order within each group", async () => {
    const prisma = makePrisma();
    prisma.patchVersion.findFirst.mockResolvedValue({ version: "26.10" });
    prisma.patchChange.findMany.mockResolvedValue([
      {
        subject: "Ahri",
        ability: "Q",
        changeText: "Damage increased to 50 from 40.",
        changeType: "buff",
      },
      {
        subject: "Ahri",
        ability: "Q",
        changeText: "Cooldown reduced to 7 from 8.",
        changeType: "buff",
      },
      {
        subject: "Lee Sin",
        ability: "W",
        changeText: "Shield reduced to 60 from 70.",
        changeType: "nerf",
      },
    ]);

    const result = await makeService(prisma).getCurrentChanges(["Ahri", "Lee Sin"]);

    expect(result.patchVersion).toBe("26.10");
    expect(result.changes).toEqual([
      {
        champion: "Ahri",
        championId: null,
        championAlias: null,
        changes: [
          {
            ability: "Q",
            abilityIndex: null,
            changeText: "Damage increased to 50 from 40.",
            changeType: "buff",
          },
          {
            ability: "Q",
            abilityIndex: null,
            changeText: "Cooldown reduced to 7 from 8.",
            changeType: "buff",
          },
        ],
      },
      {
        champion: "Lee Sin",
        championId: null,
        championAlias: null,
        changes: [
          {
            ability: "W",
            abilityIndex: null,
            changeText: "Shield reduced to 60 from 70.",
            changeType: "nerf",
          },
        ],
      },
    ]);
    expect(prisma.patchChange.findMany).toHaveBeenCalledWith({
      where: {
        patchVersion: "26.10",
        section: "champion",
        subject: { in: ["Ahri", "Lee Sin"] },
      },
      orderBy: [{ subject: "asc" }, { id: "asc" }],
    });
  });
});

describe("PatchService.listPatches", () => {
  it("returns an empty list when nothing has been synced", async () => {
    const prisma = makePrisma();
    prisma.patchVersion.findMany.mockResolvedValue([]);

    const result = await makeService(prisma).listPatches();

    expect(result).toEqual([]);
    expect(prisma.patchVersion.findMany).toHaveBeenCalledWith({
      orderBy: [{ patchDate: { sort: "desc", nulls: "last" } }, { version: "desc" }],
      take: 10,
    });
  });

  it("serializes DateTime fields to ISO strings and preserves DB order", async () => {
    const prisma = makePrisma();
    const fetched = new Date("2026-05-17T01:00:00.000Z");
    const patchDate = new Date("2026-05-15T00:00:00.000Z");
    prisma.patchVersion.findMany.mockResolvedValue([
      { version: "26.10", patchDate, fetchedAt: fetched },
      {
        version: "26.9",
        patchDate: null,
        fetchedAt: new Date("2026-05-01T00:00:00.000Z"),
      },
    ]);

    const result = await makeService(prisma).listPatches();

    expect(result).toEqual([
      {
        version: "26.10",
        patchDate: "2026-05-15T00:00:00.000Z",
        fetchedAt: "2026-05-17T01:00:00.000Z",
      },
      {
        version: "26.9",
        patchDate: null,
        fetchedAt: "2026-05-01T00:00:00.000Z",
      },
    ]);
  });

  it("honors a custom limit", async () => {
    const prisma = makePrisma();
    prisma.patchVersion.findMany.mockResolvedValue([]);

    await makeService(prisma).listPatches(3);

    expect(prisma.patchVersion.findMany).toHaveBeenCalledWith({
      orderBy: [{ patchDate: { sort: "desc", nulls: "last" } }, { version: "desc" }],
      take: 3,
    });
  });
});

describe("PatchService.fetchVersionList", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the version list from ddragon", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify(["16.10.1", "16.9.1"]), { status: 200 })
        )
    );
    const result = await makeService(makePrisma()).fetchVersionList();
    expect(result).toEqual(["16.10.1", "16.9.1"]);
  });

  it("throws on a non-OK response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("nope", { status: 500 }))
    );
    await expect(makeService(makePrisma()).fetchVersionList()).rejects.toThrow(
      /ddragon versions HTTP 500/
    );
  });

  it("throws when ddragon returns an empty list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("[]", { status: 200 }))
    );
    await expect(makeService(makePrisma()).fetchVersionList()).rejects.toThrow(
      /response was empty/
    );
  });
});

describe("PatchService.getDdragonVersion", () => {
  const versions = (...list: string[]) => new Response(JSON.stringify(list));

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shares one upstream fetch and then answers from memory", async () => {
    const fetchMock = vi.fn().mockResolvedValue(versions("16.24.1", "16.23.1"));
    vi.stubGlobal("fetch", fetchMock);
    const service = makeService(makePrisma());

    expect(
      await Promise.all([service.getDdragonVersion(), service.getDdragonVersion()])
    ).toEqual(["16.24.1", "16.24.1"]);
    expect(await service.getDdragonVersion()).toBe("16.24.1");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("serves the known version while a refresh is still running", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValueOnce(versions("16.23.1"));
    vi.stubGlobal("fetch", fetchMock);
    const service = makeService(makePrisma());
    await service.getDdragonVersion();

    vi.advanceTimersByTime(5 * 60 * 1000);
    let answer: (res: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        answer = resolve;
      })
    );
    expect(await service.getDdragonVersion()).toBe("16.23.1");

    answer(versions("16.24.1"));
    await vi.waitFor(async () =>
      expect(await service.getDdragonVersion()).toBe("16.24.1")
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the known version when a refresh fails, and waits before asking again", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValueOnce(versions("16.24.1"));
    vi.stubGlobal("fetch", fetchMock);
    const service = makeService(makePrisma());
    await service.getDdragonVersion();

    vi.advanceTimersByTime(5 * 60 * 1000);
    fetchMock.mockRejectedValue(new Error("down"));
    expect(await service.getDdragonVersion()).toBe("16.24.1");
    await vi.advanceTimersByTimeAsync(29 * 1000);
    expect(await service.getDdragonVersion()).toBe("16.24.1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up on a DDragon that never answers", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) =>
        init?.signal?.aborted
          ? Promise.reject(init.signal.reason)
          : new Promise<Response>(() => {})
      )
    );

    expect(await makeService(makePrisma()).getDdragonVersion()).toBeNull();
    expect(timeout).toHaveBeenCalledWith(2000);
    timeout.mockRestore();
  });

  it("picks up the version the patch cron saw without waiting on a fetch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(versions("16.24.1"));
    vi.stubGlobal("fetch", fetchMock);
    const prisma = makePrisma();
    prisma.patchVersion.findUnique.mockResolvedValue({ version: "26.24" });
    const service = makeService(prisma);
    await service.syncIfNewPatch();

    fetchMock.mockReturnValue(new Promise<Response>(() => {}));
    expect(await service.getDdragonVersion()).toBe("16.24.1");
  });

  it("answers null when DDragon is down, and waits before asking again", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockRejectedValue(new Error("down"));
    vi.stubGlobal("fetch", fetchMock);
    const service = makeService(makePrisma());

    expect(await service.getDdragonVersion()).toBeNull();
    expect(await service.getDdragonVersion()).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(30 * 1000);
    fetchMock.mockResolvedValueOnce(versions("16.24.1"));
    expect(await service.getDdragonVersion()).toBe("16.24.1");
  });
});

describe("PatchService.syncIfNewPatch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns null when the latest patch is already recorded", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(new Response(JSON.stringify(["16.10.1"]), { status: 200 }))
    );
    const prisma = makePrisma();
    prisma.patchVersion.findUnique.mockResolvedValue({ version: "26.10" });
    const result = await makeService(prisma).syncIfNewPatch();
    expect(result).toBeNull();
    expect(prisma.patchVersion.findUnique).toHaveBeenCalledWith({
      where: { version: "26.10" },
    });
  });

  it("syncs the latest version when not already recorded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: unknown) => {
        const url = String(input);
        if (url.includes("api/versions.json")) {
          return new Response(JSON.stringify(["16.10.1"]), { status: 200 });
        }
        if (url.includes("wiki.leagueoflegends.com/api.php") && url.includes("page=")) {
          return new Response(
            JSON.stringify({
              parse: {
                title: "V26.10",
                wikitext: {
                  "*": "== Champions ==\n;{{ci|Ahri}}\n* {{ai|Orb of Deception|Ahri}}\n** Damage increased.\n",
                },
              },
            }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 200 });
      })
    );
    const prisma = makePrisma();
    prisma.patchVersion.findUnique.mockResolvedValue(null);
    const result = await makeService(prisma).syncIfNewPatch();
    expect(result).toBe("26.10");
    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });
});

describe("PatchService.syncVersion", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockWikitext(text: string): ReturnType<typeof vi.fn> {
    return vi.fn().mockImplementation(async (input: unknown) => {
      const url = String(input);
      if (url.includes("wiki.leagueoflegends.com/api.php") && url.includes("page=")) {
        return new Response(
          JSON.stringify({ parse: { title: "V26.10", wikitext: { "*": text } } }),
          { status: 200 }
        );
      }
      // ddragon champion list
      if (url.includes("ddragon.leagueoflegends.com/cdn/")) {
        return new Response(JSON.stringify({ data: { Ahri: { name: "Ahri" } } }), {
          status: 200,
        });
      }
      // wiki module
      if (url.includes("Module:ChampionData")) {
        return new Response(
          JSON.stringify({
            query: {
              pages: {
                "1": {
                  revisions: [
                    {
                      slots: {
                        main: {
                          "*": '\n  ["Ahri"] = {\n    ["skill_q"] = {\n      [1] = "Orb of Deception",\n    }\n  }',
                        },
                      },
                    },
                  ],
                },
              },
            },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 200 });
    });
  }

  it("persists parsed changes via a single prisma transaction (idempotent: pre-deletes existing)", async () => {
    vi.stubGlobal(
      "fetch",
      mockWikitext(
        "== Champions ==\n=== Ahri ===\n* '''Q - Orb of Deception''': Damage increased to 50 from 40."
      )
    );
    const prisma = makePrisma();
    const tx = prisma.$transaction;
    await makeService(prisma).syncVersion("26.10");
    expect(tx).toHaveBeenCalledOnce();
  });

  it("throws when the wiki returns an error envelope", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ error: { code: "missingtitle", info: "Page not found" } }),
            { status: 200 }
          )
        )
    );
    const prisma = makePrisma();
    await expect(makeService(prisma).syncVersion("99.99")).rejects.toThrow(
      /wiki error missingtitle/
    );
  });

  it("throws when the wiki HTTP request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("oops", { status: 500 }))
    );
    const prisma = makePrisma();
    await expect(makeService(prisma).syncVersion("26.10")).rejects.toThrow(
      /wiki parse HTTP 500/
    );
  });

  it("throws when wikitext is missing from the response", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ parse: { title: "V26.10" } }), { status: 200 })
        )
    );
    const prisma = makePrisma();
    await expect(makeService(prisma).syncVersion("26.10")).rejects.toThrow(/no wikitext/);
  });

  it("resolves champion ability slot from the wiki module when fullDdragonVersion is given", async () => {
    const wikitext =
      "== Champions ==\n;{{ci|Ahri}}\n* {{ai|Orb of Deception|Ahri}}\n** Damage increased to 50 from 40.\n== Items ==\n;{{ii|Lich Bane}}\n* Movement speed increased to 6% from 4%.\n== Runes ==\n;{{ri|Phase Rush}}\n* Base damage reduced.\n";

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: unknown) => {
        const url = String(input);
        if (url.includes("wiki.leagueoflegends.com/api.php") && url.includes("page=")) {
          return new Response(
            JSON.stringify({
              parse: { title: "V26.10", wikitext: { "*": wikitext } },
            }),
            { status: 200 }
          );
        }
        if (url.includes("ddragon.leagueoflegends.com/cdn/")) {
          return new Response(
            JSON.stringify({
              data: {
                Ahri: { name: "Ahri" },
                MonkeyKing: { name: "Wukong" },
              },
            }),
            { status: 200 }
          );
        }
        if (url.includes("Module:ChampionData")) {
          return new Response(
            JSON.stringify({
              query: {
                pages: {
                  "1": {
                    revisions: [
                      {
                        slots: {
                          main: {
                            "*":
                              '\n  ["Ahri"] = {\n' +
                              '    ["skill_q"] = {\n' +
                              '      [1] = "Orb of Deception",\n' +
                              "    }\n" +
                              "  }",
                          },
                        },
                      },
                    ],
                  },
                },
              },
            }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 200 });
      })
    );

    const prisma = makePrisma();
    await makeService(prisma).syncVersion("26.10", "16.10.1");

    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(prisma.patchChange.createMany).toHaveBeenCalledOnce();
    const createCall = prisma.patchChange.createMany.mock.calls[0]?.[0] as {
      data: Array<{
        section: string;
        subject: string;
        ability: string | null;
        slot: string | null;
        iconPath: string | null;
      }>;
    };
    const rows = createCall.data;

    // Slot is still resolved at sync time (from the wiki skill module) so the
    // read-side can join `(championId, slot, ability) → abilityIndex`.
    const ahri = rows.find((r) => r.subject === "Ahri");
    expect(ahri?.slot).toBe("Q");
    // iconPath is no longer persisted — identity (championId + abilityIndex
    // / entityId) is resolved at read time and the web composes the proxy
    // URL. The column is kept as a nullable legacy artefact.
    expect(ahri?.iconPath).toBeNull();

    const lichBane = rows.find((r) => r.subject === "Lich Bane");
    expect(lichBane?.section).toBe("item");
    expect(lichBane?.iconPath).toBeNull();

    const phaseRush = rows.find((r) => r.subject === "Phase Rush");
    expect(phaseRush?.section).toBe("rune");
    expect(phaseRush?.iconPath).toBeNull();
  });

  it("persists the 'Passive' slot label for passive ability rows", async () => {
    // Passive abilities resolve through the `skill_i` wiki module entry. The
    // read-side join uses the slot label verbatim against
    // `LolChampionAbility.slot`, which stores `"Passive"` (not `"P"`/`"p"`).
    const wikitext =
      "== Champions ==\n;{{ci|Ahri}}\n* {{ai|Essence Theft|Ahri}}\n** Heal increased to 4 from 3.\n";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: unknown) => {
        const url = String(input);
        if (url.includes("wiki.leagueoflegends.com/api.php") && url.includes("page=")) {
          return new Response(
            JSON.stringify({
              parse: { title: "V26.10", wikitext: { "*": wikitext } },
            }),
            { status: 200 }
          );
        }
        if (url.includes("ddragon.leagueoflegends.com/cdn/")) {
          return new Response(JSON.stringify({ data: { Ahri: { name: "Ahri" } } }), {
            status: 200,
          });
        }
        if (url.includes("Module:ChampionData")) {
          return new Response(
            JSON.stringify({
              query: {
                pages: {
                  "1": {
                    revisions: [
                      {
                        slots: {
                          main: {
                            "*":
                              '\n  ["Ahri"] = {\n' +
                              '    ["skill_i"] = {\n' +
                              '      [1] = "Essence Theft",\n' +
                              "    }\n" +
                              "  }",
                          },
                        },
                      },
                    ],
                  },
                },
              },
            }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 200 });
      })
    );

    const prisma = makePrisma();
    await makeService(prisma).syncVersion("26.10", "16.10.1");

    const createCall = prisma.patchChange.createMany.mock.calls[0]?.[0] as {
      data: Array<{ subject: string; slot: string | null; iconPath: string | null }>;
    };
    const ahri = createCall.data.find((r) => r.subject === "Ahri");
    expect(ahri?.slot).toBe("Passive");
    expect(ahri?.iconPath).toBeNull();
  });

  it("falls back to stripping a trailing digit when the ability name has a wiki variant suffix", async () => {
    // Wiki sometimes renders empowered or numbered variants as "Q 2" / "W 1"
    // in patch notes even though the canonical skill module entry is just
    // "Q" / "W". Without the fallback, those rows would lose their slot.
    const wikitext =
      "== Champions ==\n;{{ci|Aphelios}}\n* {{ai|Onslaught 2|Aphelios}}\n** Damage tweaked.\n";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: unknown) => {
        const url = String(input);
        if (url.includes("wiki.leagueoflegends.com/api.php") && url.includes("page=")) {
          return new Response(
            JSON.stringify({
              parse: { title: "V26.10", wikitext: { "*": wikitext } },
            }),
            { status: 200 }
          );
        }
        if (url.includes("ddragon.leagueoflegends.com/cdn/")) {
          return new Response(
            JSON.stringify({ data: { Aphelios: { name: "Aphelios" } } }),
            { status: 200 }
          );
        }
        if (url.includes("Module:ChampionData")) {
          return new Response(
            JSON.stringify({
              query: {
                pages: {
                  "1": {
                    revisions: [
                      {
                        slots: {
                          main: {
                            "*":
                              '\n  ["Aphelios"] = {\n' +
                              '    ["skill_q"] = {\n' +
                              '      [1] = "Onslaught",\n' +
                              "    }\n" +
                              "  }",
                          },
                        },
                      },
                    ],
                  },
                },
              },
            }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 200 });
      })
    );

    const prisma = makePrisma();
    await makeService(prisma).syncVersion("26.10", "16.10.1");

    const createCall = prisma.patchChange.createMany.mock.calls[0]?.[0] as {
      data: Array<{ subject: string; slot: string | null }>;
    };
    const aphelios = createCall.data.find((r) => r.subject === "Aphelios");
    expect(aphelios?.slot).toBe("Q");
  });

  it("silently skips slot annotation when the wiki module has no entry for the champion", async () => {
    // Realistic during champion launches: patch notes mention a brand-new
    // champion before the wiki ChampionData module is updated. The sync must
    // persist the change (verbatim ability name) without crashing.
    const wikitext =
      "== Champions ==\n;{{ci|NewChamp}}\n* {{ai|Mystery Ability|NewChamp}}\n** Damage increased.\n";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: unknown) => {
        const url = String(input);
        if (url.includes("wiki.leagueoflegends.com/api.php") && url.includes("page=")) {
          return new Response(
            JSON.stringify({
              parse: { title: "V26.10", wikitext: { "*": wikitext } },
            }),
            { status: 200 }
          );
        }
        if (url.includes("ddragon.leagueoflegends.com/cdn/")) {
          return new Response(JSON.stringify({ data: { Ahri: { name: "Ahri" } } }), {
            status: 200,
          });
        }
        if (url.includes("Module:ChampionData")) {
          // Wiki module returns only Ahri — NewChamp is absent.
          return new Response(
            JSON.stringify({
              query: {
                pages: {
                  "1": {
                    revisions: [
                      {
                        slots: {
                          main: {
                            "*":
                              '\n  ["Ahri"] = {\n' +
                              '    ["skill_q"] = {\n' +
                              '      [1] = "Orb of Deception",\n' +
                              "    }\n" +
                              "  }",
                          },
                        },
                      },
                    ],
                  },
                },
              },
            }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 200 });
      })
    );

    const prisma = makePrisma();
    await makeService(prisma).syncVersion("26.10", "16.10.1");
    const createCall = prisma.patchChange.createMany.mock.calls[0]?.[0] as {
      data: Array<{ subject: string; ability: string | null; slot: string | null }>;
    };
    const newChamp = createCall.data.find((r) => r.subject === "NewChamp");
    // Change row persisted (ability stored verbatim) but slot is null.
    expect(newChamp?.ability).toBe("Mystery Ability");
    expect(newChamp?.slot).toBeNull();
  });

  it("leaves ability slot null when the ability is 'Base' (skipped resolution)", async () => {
    const wikitext =
      "== Champions ==\n;{{ci|Ahri}}\n* {{ai|Base|Ahri}}\n** Base stat tweak.\n";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: unknown) => {
        const url = String(input);
        if (url.includes("wiki.leagueoflegends.com/api.php") && url.includes("page=")) {
          return new Response(
            JSON.stringify({
              parse: { title: "V26.10", wikitext: { "*": wikitext } },
            }),
            { status: 200 }
          );
        }
        if (url.includes("ddragon.leagueoflegends.com/cdn/")) {
          return new Response(JSON.stringify({ data: { Ahri: { name: "Ahri" } } }), {
            status: 200,
          });
        }
        if (url.includes("Module:ChampionData")) {
          return new Response(
            JSON.stringify({
              query: {
                pages: {
                  "1": {
                    revisions: [
                      {
                        slots: {
                          main: {
                            "*": '\n  ["Ahri"] = {\n    ["skill_q"] = {\n      [1] = "Orb of Deception",\n    }\n  }',
                          },
                        },
                      },
                    ],
                  },
                },
              },
            }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 200 });
      })
    );

    const prisma = makePrisma();
    await makeService(prisma).syncVersion("26.10", "16.10.1");
    const createCall = prisma.patchChange.createMany.mock.calls[0]?.[0] as {
      data: Array<{ ability: string | null; slot: string | null }>;
    };
    const baseRow = createCall.data.find((r) => r.ability === "Base");
    expect(baseRow?.slot).toBeNull();
  });

  it("warns and proceeds when champion ability data fetch fails (no slot annotation)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: unknown) => {
        const url = String(input);
        if (url.includes("wiki.leagueoflegends.com/api.php") && url.includes("page=")) {
          return new Response(
            JSON.stringify({
              parse: {
                title: "V26.10",
                wikitext: {
                  "*": "== Champions ==\n=== Ahri ===\n* '''Q - Orb of Deception''': Damage increased.",
                },
              },
            }),
            { status: 200 }
          );
        }
        // Fail ability data fetches
        return new Response("nope", { status: 500 });
      })
    );
    const prisma = makePrisma();
    const tx = prisma.$transaction;
    await makeService(prisma).syncVersion("26.10", "16.10.1");
    expect(tx).toHaveBeenCalledOnce();
  });
});

describe("PatchService.cronTick", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("swallows errors thrown by the underlying sync", async () => {
    // fetchVersionList throws → cronTick should catch.
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("boom")));
    const prisma = makePrisma();
    await expect(makeService(prisma).cronTick()).resolves.toBeUndefined();
  });
});

describe("PatchService.getChangesForVersion", () => {
  it("returns null patchVersion + empty section arrays when the requested version isn't in the DB", async () => {
    const prisma = makePrisma();
    prisma.patchVersion.findUnique.mockResolvedValue(null);

    const result = await makeService(prisma).getChangesForVersion("99.9");

    expect(result).toEqual({
      patchVersion: null,
      champions: [],
      items: [],
      runes: [],
    });
    expect(prisma.patchChange.findMany).not.toHaveBeenCalled();
  });

  it("partitions rows into champions/items/runes and groups each section by subject", async () => {
    const prisma = makePrisma();
    prisma.patchVersion.findUnique.mockResolvedValue({ version: "26.10" });
    prisma.patchChange.findMany.mockResolvedValue([
      {
        section: "champion",
        subject: "Ahri",
        ability: "Q",
        changeText: "Damage increased to 50 from 40.",
        changeType: "buff",
      },
      {
        section: "champion",
        subject: "Yasuo",
        ability: "Passive",
        changeText: "Shield reduced to 100 from 120.",
        changeType: "nerf",
      },
      {
        section: "item",
        subject: "Lich Bane",
        ability: null,
        changeText: "Movement speed increased to 6% from 4%.",
        changeType: "buff",
      },
      {
        section: "item",
        subject: "Lich Bane",
        ability: null,
        changeText: "Cost reduced to 3000 from 3200.",
        changeType: "buff",
      },
      {
        section: "rune",
        subject: "Deathfire Touch",
        ability: null,
        changeText: "Base damage reduced.",
        changeType: "nerf",
      },
    ]);

    const result = await makeService(prisma).getChangesForVersion("26.10");

    expect(result.patchVersion).toBe("26.10");
    expect(result.champions).toHaveLength(2);
    expect(result.champions[0]?.champion).toBe("Ahri");
    expect(result.champions[1]?.champion).toBe("Yasuo");
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.name).toBe("Lich Bane");
    expect(result.items[0]?.changes).toHaveLength(2);
    expect(result.runes).toHaveLength(1);
    expect(result.runes[0]?.name).toBe("Deathfire Touch");
    expect(prisma.patchChange.findMany).toHaveBeenCalledWith({
      where: { patchVersion: "26.10" },
      orderBy: [{ section: "asc" }, { subject: "asc" }, { id: "asc" }],
    });
  });
});

describe("PatchService.getRankedEmblemYear", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the current year when the wiki has that year's emblem", async () => {
    const currentYear = new Date().getUTCFullYear();
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));

    const service = makeService(makePrisma());
    const year = await service.getRankedEmblemYear();

    expect(year).toBe(currentYear);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const firstCallUrl = String(fetchSpy.mock.calls[0]?.[0]);
    expect(firstCallUrl).toContain(`Season_${currentYear}_-_Diamond.png`);
  });

  it("walks backwards until it finds an existing year", async () => {
    const currentYear = new Date().getUTCFullYear();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      const ok = url.includes(`Season_${currentYear - 2}_-_Diamond.png`);
      return Promise.resolve(new Response(null, { status: ok ? 200 : 404 }));
    });

    const service = makeService(makePrisma());
    const year = await service.getRankedEmblemYear();

    expect(year).toBe(currentYear - 2);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("falls back to 2023 when every probe fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 404 }));

    const year = await makeService(makePrisma()).getRankedEmblemYear();

    expect(year).toBe(2023);
  });

  it("caches the result across calls", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));

    const service = makeService(makePrisma());
    const first = await service.getRankedEmblemYear();
    const second = await service.getRankedEmblemYear();

    expect(first).toBe(second);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
