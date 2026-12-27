import { Readable } from "node:stream";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import * as Sentry from "@sentry/nestjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImgController } from "./img.controller";
import { LolImageService } from "./lol-image.service";
import { SteamImageService } from "./steam-image.service";
import * as upstream from "./upstream";

vi.mock("@sentry/nestjs", () => ({ captureException: vi.fn() }));

const fetchChainSpy = vi.spyOn(upstream, "fetchUpstreamChain");
const transcodeSpy = vi.spyOn(upstream, "transcodeToWebp");
const streamSpy = vi.spyOn(upstream, "streamUpstream");
const relaySpy = vi.spyOn(upstream, "relayBody").mockResolvedValue(undefined);

interface ResStub {
  status: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
  setHeader: ReturnType<typeof vi.fn>;
}

function makeRes(): ResStub & { _status: number; _headers: Record<string, string> } {
  const send = vi.fn();
  const setHeader = vi.fn();
  const wrapper: ResStub & { _status: number; _headers: Record<string, string> } = {
    _status: 200,
    _headers: {},
    status: vi.fn(),
    send,
    setHeader,
  };
  wrapper.status.mockImplementation((code: number) => {
    wrapper._status = code;
    return wrapper;
  });
  wrapper.setHeader.mockImplementation((name: string, value: string) => {
    wrapper._headers[name] = value;
    return wrapper;
  });
  return wrapper;
}

function makeController(
  lolOverrides: Partial<LolImageService> = {},
  steamOverrides: Partial<SteamImageService> = {}
): ImgController {
  const lol = {
    champion: vi.fn().mockResolvedValue({ urls: ["https://lol/champ"], params: {} }),
    item: vi.fn().mockReturnValue({ urls: ["https://lol/item"], params: {} }),
    profileIcon: vi
      .fn()
      .mockResolvedValue({ urls: ["https://lol/profile-icon"], params: {} }),
    ability: vi.fn().mockResolvedValue({ urls: ["https://lol/ability"], params: {} }),
    map: vi.fn().mockReturnValue({ urls: ["https://lol/map"], params: {} }),
    rankEmblem: vi.fn().mockReturnValue({ urls: ["https://lol/rank"], params: {} }),
    uiIcon: vi.fn().mockReturnValue({ urls: ["https://lol/ui"], params: {} }),
    rune: vi.fn().mockResolvedValue({ urls: ["https://lol/rune"], params: {} }),
    spell: vi.fn().mockResolvedValue({ urls: ["https://lol/spell"], params: {} }),
    role: vi.fn().mockReturnValue({ urls: ["https://lol/role-mid"], params: {} }),
    champClass: vi.fn().mockReturnValue({ urls: ["https://lol/class-mage"], params: {} }),
    ...lolOverrides,
  } as unknown as LolImageService;
  const steam = {
    capsule: vi.fn().mockResolvedValue({ urls: ["https://steam/cap"], params: {} }),
    capsuleLarge: vi
      .fn()
      .mockResolvedValue({ urls: ["https://steam/cap-large"], params: {} }),
    libraryCapsule: vi
      .fn()
      .mockResolvedValue({ urls: ["https://steam/lib"], params: {} }),
    hero: vi.fn().mockResolvedValue({ urls: ["https://steam/hero"], params: {} }),
    logo: vi.fn().mockResolvedValue({ urls: ["https://steam/logo"], params: {} }),
    backdrop: vi.fn().mockResolvedValue({ urls: ["https://steam/backdrop"], params: {} }),
    achievement: vi.fn().mockResolvedValue({ urls: ["https://steam/ach"], params: {} }),
    achievementGray: vi
      .fn()
      .mockResolvedValue({ urls: ["https://steam/ach-gray"], params: {} }),
    ...steamOverrides,
  } as unknown as SteamImageService;
  return new ImgController(lol, steam);
}

beforeEach(() => {
  fetchChainSpy.mockResolvedValue(Buffer.from([1, 2, 3]));
  transcodeSpy.mockResolvedValue(Buffer.from([4, 5, 6]));
});

afterEach(() => {
  fetchChainSpy.mockReset();
  transcodeSpy.mockReset();
  streamSpy.mockReset();
  vi.mocked(Sentry.captureException).mockClear();
});

describe("ImgController.champion", () => {
  it("returns 400 for an unknown variant slug", async () => {
    const res = makeRes();
    await makeController().champion("ahri", "garbage", res as never);
    expect(res._status).toBe(400);
    expect(res.send).toHaveBeenCalled();
  });

  it("proxies through fetchUpstreamChain + transcodeToWebp for a valid variant", async () => {
    const res = makeRes();
    await makeController().champion("ahri", "square", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
    expect(upstream.transcodeToWebp).toHaveBeenCalled();
    expect(res.send).toHaveBeenCalled();
  });

  it("returns 502 when the upstream chain throws an UpstreamError", async () => {
    fetchChainSpy.mockRejectedValueOnce(
      new upstream.UpstreamError("https://up", new Error("all upstreams failed"))
    );
    const res = makeRes();
    await makeController().champion("ahri", "square", res as never);
    expect(res._status).toBe(502);
  });

  it("rethrows non-UpstreamError errors", async () => {
    fetchChainSpy.mockRejectedValueOnce(new Error("real bug"));
    const res = makeRes();
    await expect(
      makeController().champion("ahri", "square", res as never)
    ).rejects.toThrow(/real bug/);
  });
});

// Nest sets the route's `@Header` Cache-Control before the handler runs, so
// each failure answer has to replace it or ship the success response's.
describe("ImgController upstream failure answers", () => {
  const outage = (host = "cdn.example") =>
    new upstream.UpstreamError(`https://${host}/a.png`, "HTTP 503", 503);

  afterEach(() => {
    vi.useRealTimers();
  });

  it("relays a missing asset as a 404 with a short cache, unreported", async () => {
    fetchChainSpy.mockRejectedValueOnce(
      new upstream.UpstreamError("https://cdn.example/a.png", "HTTP 404", 404)
    );
    const res = makeRes();
    await makeController().champion("ahri", "square", res as never);
    expect(res._status).toBe(404);
    expect(res._headers["Cache-Control"]).toBe("public, max-age=3600");
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("answers an outage with an uncacheable 502 and reports it", async () => {
    fetchChainSpy.mockRejectedValueOnce(outage());
    const res = makeRes();
    await makeController().champion("ahri", "square", res as never);
    expect(res._status).toBe(502);
    expect(res._headers["Cache-Control"]).toBe("no-store");
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(upstream.UpstreamError),
      { tags: { upstreamHost: "cdn.example" } }
    );
  });

  it("reports one outage per upstream host per window, not one per image", async () => {
    vi.useFakeTimers();
    const controller = makeController();
    const fail = async (host?: string) => {
      fetchChainSpy.mockRejectedValueOnce(outage(host));
      await controller.champion("ahri", "square", makeRes() as never);
    };

    await fail();
    await fail();
    await fail("other.example");
    expect(Sentry.captureException).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(10 * 60_000);
    await fail();
    expect(Sentry.captureException).toHaveBeenCalledTimes(3);
  });

  it("gives a streamed asset the same answers", async () => {
    streamSpy.mockRejectedValueOnce(
      new upstream.UpstreamError("https://cdn.example/clip.webm", "HTTP 404", 404)
    );
    const res = makeRes();
    await makeController().steamDescriptionAsset(
      "1245620",
      `${"a".repeat(32)}.webm`,
      undefined,
      res as never
    );
    expect(res._status).toBe(404);
    expect(res._headers["Cache-Control"]).toBe("public, max-age=3600");
  });

  it("answers an achievement the resolver cannot find with the short-cache 404", async () => {
    const controller = makeController({}, {
      achievement: vi.fn().mockRejectedValue(new NotFoundException("no row")),
    } as unknown as Partial<SteamImageService>);
    const res = makeRes();
    await controller.steamAchievement("1245620", "ACH_1", res as never);
    expect(res._status).toBe(404);
    expect(res._headers["Cache-Control"]).toBe("public, max-age=3600");
  });

  it("answers a failed rune manifest like any upstream outage", async () => {
    const controller = makeController({
      rune: vi
        .fn()
        .mockRejectedValue(
          new upstream.UpstreamError(
            "https://raw.communitydragon.org/perks.json",
            "HTTP 404"
          )
        ),
    } as unknown as Partial<LolImageService>);
    const res = makeRes();
    await controller.rune("8112", res as never);
    expect(res._status).toBe(502);
    expect(res._headers["Cache-Control"]).toBe("no-store");
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it("answers an unknown summoner spell with the short-cache 404", async () => {
    const controller = makeController({
      spell: vi
        .fn()
        .mockRejectedValue(new NotFoundException("unknown summoner spell id 99")),
    } as unknown as Partial<LolImageService>);
    const res = makeRes();
    await controller.spell("99", res as never);
    expect(res._status).toBe(404);
    expect(res._headers["Cache-Control"]).toBe("public, max-age=3600");
  });

  it("lets a resolver failure that is not a miss reach the exception filter", async () => {
    const controller = makeController({
      ability: vi.fn().mockRejectedValue(new Error("database unreachable")),
    } as unknown as Partial<LolImageService>);
    await expect(
      controller.ability("103", "Q", "1", "26.10.1", makeRes() as never)
    ).rejects.toThrow(/database unreachable/);
  });
});

describe("ImgController numeric-id BAD_REQUEST guards", () => {
  it.each([
    {
      name: "item",
      call: (c: ImgController, res: ResStub) => c.item("abc", "10.1", res as never),
    },
    {
      name: "profileIcon",
      call: (c: ImgController, res: ResStub) =>
        c.profileIcon("abc", "10.1", res as never),
    },
    {
      name: "rune",
      call: (c: ImgController, res: ResStub) => c.rune("abc", res as never),
    },
    {
      name: "spell",
      call: (c: ImgController, res: ResStub) => c.spell("abc", res as never),
    },
    {
      name: "steamCapsule",
      call: (c: ImgController, res: ResStub) => c.steamCapsule("abc", res as never),
    },
    {
      name: "steamCapsuleLarge",
      call: (c: ImgController, res: ResStub) => c.steamCapsuleLarge("abc", res as never),
    },
    {
      name: "steamLibraryCapsule",
      call: (c: ImgController, res: ResStub) =>
        c.steamLibraryCapsule("abc", res as never),
    },
    {
      name: "steamHero",
      call: (c: ImgController, res: ResStub) =>
        c.steamHero("abc", "noflip", res as never),
    },
    {
      name: "steamLogo",
      call: (c: ImgController, res: ResStub) => c.steamLogo("abc", res as never),
    },
    {
      name: "steamBackdrop",
      call: (c: ImgController, res: ResStub) =>
        c.steamBackdrop("abc", "noflip", res as never),
    },
    {
      name: "steamAchievement",
      call: (c: ImgController, res: ResStub) =>
        c.steamAchievement("abc", "FIRST_KILL", res as never),
    },
    {
      name: "steamAchievementGray",
      call: (c: ImgController, res: ResStub) =>
        c.steamAchievementGray("abc", "FIRST_KILL", res as never),
    },
  ])("$name returns 400 for a non-numeric id", async ({ call }) => {
    const res = makeRes();
    await call(makeController(), res);
    expect(res._status).toBe(400);
  });
});

describe("ImgController happy paths", () => {
  it("item proxies through the lol service and upstream chain", async () => {
    const res = makeRes();
    await makeController().item("3001", "26.10", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });

  it("profileIcon proxies through the lol service and upstream chain", async () => {
    const res = makeRes();
    await makeController().profileIcon("588", "26.10", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });

  it("rune awaits the lol.rune resolver and proxies the chain", async () => {
    const res = makeRes();
    await makeController().rune("8112", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });

  it("spell awaits the lol.spell resolver and proxies the chain", async () => {
    const res = makeRes();
    await makeController().spell("4", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });

  it.each([
    { method: "steamCapsule" as const },
    { method: "steamCapsuleLarge" as const },
    { method: "steamLibraryCapsule" as const },
    { method: "steamLogo" as const },
  ])("$method proxies the chain", async ({ method }) => {
    const res = makeRes();
    const controller = makeController();
    await (
      controller as unknown as Record<string, (a: string, b: never) => Promise<void>>
    )[method]?.("42", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });

  it("steamHero proxies the chain when the flip segment is `noflip`", async () => {
    const res = makeRes();
    await makeController().steamHero("42", "noflip", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });

  it("steamBackdrop proxies the chain when the flip segment is `noflip`", async () => {
    const res = makeRes();
    await makeController().steamBackdrop("42", "noflip", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });

  it("steamHero passes flop=true when the flip segment is `flip`", async () => {
    const transcodeSpy = vi.spyOn(upstream, "transcodeToWebp");
    const res = makeRes();
    await makeController().steamHero("42", "flip", res as never);
    const callArgs = transcodeSpy.mock.calls[0]?.[1] as { flop?: boolean } | undefined;
    expect(callArgs?.flop).toBe(true);
  });

  it("steamAchievement proxies the chain with appid + apiName", async () => {
    const res = makeRes();
    await makeController().steamAchievement("42", "FIRST_KILL", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });

  it("steamAchievementGray proxies the chain with appid + apiName", async () => {
    const res = makeRes();
    await makeController().steamAchievementGray("42", "FIRST_KILL", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });
});

describe("ImgController.ability", () => {
  it("returns 400 when championId is non-numeric", async () => {
    const res = makeRes();
    await makeController().ability("abc", "Q", "1", "26.10.1", res as never);
    expect(res._status).toBe(400);
  });

  it("returns 400 when abilityIndex is non-numeric", async () => {
    const res = makeRes();
    await makeController().ability("103", "Q", "x", "26.10.1", res as never);
    expect(res._status).toBe(400);
  });

  it("returns 404 when the resolver throws (ability row missing)", async () => {
    const controller = makeController({
      ability: vi
        .fn()
        .mockRejectedValue(new NotFoundException("unknown ability 999/Q/0")),
    } as unknown as Partial<LolImageService>);
    const res = makeRes();
    await controller.ability("999", "Q", "0", "26.10.1", res as never);
    expect(res._status).toBe(404);
    expect(res._headers["Cache-Control"]).toBe("public, max-age=3600");
    expect(upstream.fetchUpstreamChain).not.toHaveBeenCalled();
  });

  it("proxies through fetchUpstreamChain + transcodeToWebp for a valid ability", async () => {
    const res = makeRes();
    await makeController().ability("103", "Q", "1", "26.10.1", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
    expect(upstream.transcodeToWebp).toHaveBeenCalled();
    expect(res.send).toHaveBeenCalled();
  });
});

describe("ImgController.map", () => {
  it("returns 400 when mapId is non-numeric", async () => {
    const res = makeRes();
    await makeController().map("abc", res as never);
    expect(res._status).toBe(400);
  });

  it("returns 404 when the resolver throws (unknown mapId)", async () => {
    const controller = makeController({
      map: vi.fn().mockImplementation(() => {
        throw new NotFoundException("unknown mapId 999");
      }),
    } as unknown as Partial<LolImageService>);
    const res = makeRes();
    await controller.map("999", res as never);
    expect(res._status).toBe(404);
    expect(res._headers["Cache-Control"]).toBe("public, max-age=3600");
    expect(upstream.fetchUpstreamChain).not.toHaveBeenCalled();
  });

  it("proxies through the chain for a valid mapId", async () => {
    const res = makeRes();
    await makeController().map("11", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });
});

describe("ImgController.rankEmblem", () => {
  it("returns 400 when year is non-numeric", async () => {
    const res = makeRes();
    await makeController().rankEmblem("GOLD", "abc", res as never);
    expect(res._status).toBe(400);
  });

  it("proxies through the chain for a valid tier + year", async () => {
    const res = makeRes();
    await makeController().rankEmblem("GOLD", "2023", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });

  // The segment reaches an upstream URL by string interpolation, and Express
  // decodes `%2f` inside a segment — so an unvalidated tier picks the path we
  // fetch from the wiki and CDragon rather than just the emblem.
  it.each([
    ["..%2f..%2f..%2fsome-path"],
    ["../../../some-path"],
    ["gold/../../evil"],
    ["not-a-tier"],
    [""],
  ])("returns 400 and fetches nothing for tier %j", async (tier) => {
    const res = makeRes();
    await makeController().rankEmblem(tier, "2023", res as never);
    expect(res._status).toBe(400);
    expect(upstream.fetchUpstreamChain).not.toHaveBeenCalled();
  });

  it.each([
    ["IRON"],
    ["EMERALD"],
    ["MASTER"],
    ["GRANDMASTER"],
    ["CHALLENGER"],
    // Not a Riot tier, but both upstreams serve an emblem and the profile
    // hero requests it — a closed set that omitted it would 400 a live surface.
    ["UNRANKED"],
  ])("still serves the real tier %s", async (tier) => {
    const res = makeRes();
    await makeController().rankEmblem(tier, "2023", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });

  it("accepts a lowercase tier, since only casing distinguishes it", async () => {
    const res = makeRes();
    await makeController().rankEmblem("emerald", "2023", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
  });
});

// `alias` and `patch` reach CDragon and DDragon by the same interpolation that
// made `tier` exploitable. Neither is a closed set this api owns, so they get a
// charset — which means the bounds have to admit every real value.
describe("LolImageService segment validation", () => {
  // Empty lookup tables are fine here: with no display-name row the resolver
  // falls back to the CDragon-only URL, which is exactly the branch where the
  // caller's alias reaches the upstream unmediated.
  const prisma = {
    lolChampion: { findMany: vi.fn().mockResolvedValue([]) },
    lolItem: { findMany: vi.fn().mockResolvedValue([]) },
    lolChampionAbility: { findUnique: vi.fn().mockResolvedValue(null) },
  };
  const service = new LolImageService(prisma as never);

  it.each([["Ahri"], ["JarvanIV"], ["MonkeyKing"], ["Strawberry_Ahri"], ["Chogath"]])(
    "accepts the real champion alias %s",
    async (alias) => {
      await expect(service.champion(alias, "square")).resolves.toBeDefined();
    }
  );

  it.each([
    ["..%2f..%2fevil"],
    ["../../evil"],
    ["Ahri/../../x"],
    ["Ahri Ahri"],
    ["Ahri'"],
    [""],
    ["A".repeat(33)],
  ])("rejects the alias %j", async (alias) => {
    await expect(service.champion(alias, "square")).rejects.toBeInstanceOf(
      BadRequestException
    );
  });

  it.each([["26.15"], ["25.1"], ["15.13.1"], ["16.15.801.3452"], ["latest"]])(
    "accepts the real patch %s",
    async (patch) => {
      await expect(service.item(1001, patch)).resolves.toBeDefined();
    }
  );

  // `..` survives the charset on its own, since dots are legal in a version —
  // so it is rejected explicitly and that has to stay tested.
  it.each([["../../x"], [".."], ["15/../../x"], ["a".repeat(33)], [""]])(
    "rejects the patch %j",
    async (patch) => {
      await expect(service.item(1001, patch)).rejects.toBeInstanceOf(BadRequestException);
    }
  );
});

describe("ImgController.uiIcon", () => {
  it("returns 400 for an unknown UI icon name", async () => {
    const res = makeRes();
    await makeController().uiIcon("notarealicon", res as never);
    expect(res._status).toBe(400);
  });

  it.each([["gold"], ["minion"], ["ward"], ["attack"]])(
    "proxies the chain for the '%s' icon",
    async (name) => {
      const res = makeRes();
      await makeController().uiIcon(name, res as never);
      expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
    }
  );
});

describe("ImgController.role", () => {
  it("returns 400 for an unknown role slug", async () => {
    const res = makeRes();
    await makeController().role("notarole", res as never);
    expect(res._status).toBe(400);
  });

  it("proxies through fetchUpstreamChain + transcodeToWebp for a valid role", async () => {
    const res = makeRes();
    await makeController().role("middle", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
    expect(upstream.transcodeToWebp).toHaveBeenCalled();
    expect(res.send).toHaveBeenCalled();
  });

  it("returns 502 when the upstream chain throws an UpstreamError", async () => {
    fetchChainSpy.mockRejectedValueOnce(
      new upstream.UpstreamError("https://up", new Error("role upstreams dead"))
    );
    const res = makeRes();
    await makeController().role("middle", res as never);
    expect(res._status).toBe(502);
  });
});

describe("ImgController.champClass", () => {
  it("returns 400 for an unknown class slug", async () => {
    const res = makeRes();
    await makeController().champClass("notaclass", res as never);
    expect(res._status).toBe(400);
  });

  it("proxies through fetchUpstreamChain + transcodeToWebp for a valid class", async () => {
    const res = makeRes();
    await makeController().champClass("mage", res as never);
    expect(upstream.fetchUpstreamChain).toHaveBeenCalled();
    expect(upstream.transcodeToWebp).toHaveBeenCalled();
    expect(res.send).toHaveBeenCalled();
  });
});

describe("ImgController.steamDescriptionAsset", () => {
  const HASH = "b2d503549e33e6603c86b6bd7babdb38";

  const makeBody = () => Readable.from(["clip"]);

  it("returns 400 for a non-numeric appid", async () => {
    const res = makeRes();
    await makeController().steamDescriptionAsset(
      "abc",
      `${HASH}.webm`,
      undefined,
      res as never
    );
    expect(res._status).toBe(400);
    expect(streamSpy).not.toHaveBeenCalled();
  });

  it("returns 400 for a zero appid", async () => {
    const res = makeRes();
    await makeController().steamDescriptionAsset(
      "0",
      `${HASH}.webm`,
      undefined,
      res as never
    );
    expect(res._status).toBe(400);
  });

  it("returns 400 when the asset name doesn't match the hash pattern", async () => {
    const res = makeRes();
    await makeController().steamDescriptionAsset(
      "1245620",
      "../../../../etc/passwd",
      undefined,
      res as never
    );
    expect(res._status).toBe(400);
    expect(streamSpy).not.toHaveBeenCalled();
  });

  it("returns 400 when the extension isn't on the allowlist", async () => {
    const res = makeRes();
    await makeController().steamDescriptionAsset(
      "1245620",
      `${HASH}.gif`,
      undefined,
      res as never
    );
    expect(res._status).toBe(400);
  });

  it("streams a .webm with 200 + Accept-Ranges and pipes to res", async () => {
    const body = makeBody();
    streamSpy.mockResolvedValueOnce({
      status: 200,
      contentType: "video/webm",
      contentLength: "12345",
      contentRange: null,
      acceptRanges: "bytes",
      body,
    });
    const res = makeRes();
    await makeController().steamDescriptionAsset(
      "1245620",
      `${HASH}.webm`,
      undefined,
      res as never
    );
    expect(streamSpy).toHaveBeenCalledWith(
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1245620/extras/${HASH}.webm`,
      undefined
    );
    expect(res._status).toBe(200);
    expect(res._headers["Content-Type"]).toBe("video/webm");
    expect(res._headers["Accept-Ranges"]).toBe("bytes");
    expect(res._headers["Content-Length"]).toBe("12345");
    expect(res._headers["Content-Range"]).toBeUndefined();
    expect(relaySpy).toHaveBeenCalledWith(expect.any(String), body, res);
  });

  it("forwards the Range header and relays a 206 with Content-Range", async () => {
    const body = makeBody();
    streamSpy.mockResolvedValueOnce({
      status: 206,
      contentType: "video/webm",
      contentLength: "1024",
      contentRange: "bytes 0-1023/12345",
      acceptRanges: "bytes",
      body,
    });
    const res = makeRes();
    await makeController().steamDescriptionAsset(
      "1245620",
      `${HASH}.webm`,
      "bytes=0-1023",
      res as never
    );
    expect(streamSpy).toHaveBeenCalledWith(expect.any(String), "bytes=0-1023");
    expect(res._status).toBe(206);
    expect(res._headers["Content-Range"]).toBe("bytes 0-1023/12345");
  });

  it("streams a .poster.avif under the same route", async () => {
    const body = makeBody();
    streamSpy.mockResolvedValueOnce({
      status: 200,
      contentType: "image/avif",
      contentLength: "5000",
      contentRange: null,
      acceptRanges: "bytes",
      body,
    });
    const res = makeRes();
    await makeController().steamDescriptionAsset(
      "1245620",
      `${HASH}.poster.avif`,
      undefined,
      res as never
    );
    expect(res._status).toBe(200);
    expect(res._headers["Content-Type"]).toBe("image/avif");
  });

  it("returns 502 when upstream throws an UpstreamError", async () => {
    streamSpy.mockRejectedValueOnce(
      new upstream.UpstreamError("https://up", new Error("dead"))
    );
    const res = makeRes();
    await makeController().steamDescriptionAsset(
      "1245620",
      `${HASH}.webm`,
      undefined,
      res as never
    );
    expect(res._status).toBe(502);
  });

  it("does not report a missing asset when the visitor has left", async () => {
    streamSpy.mockRejectedValueOnce(
      new upstream.UpstreamError("https://up", "HTTP 404", 404)
    );
    const res = Object.assign(makeRes(), { destroyed: true });
    await makeController().steamDescriptionAsset(
      "1245620",
      `${HASH}.webm`,
      undefined,
      res as never
    );
    expect(res.send).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it("only reports an upstream that breaks off after the headers are out", async () => {
    streamSpy.mockResolvedValueOnce({
      status: 200,
      contentType: "video/webm",
      contentLength: "12345",
      contentRange: null,
      acceptRanges: "bytes",
      body: makeBody(),
    });
    relaySpy.mockRejectedValueOnce(
      new upstream.UpstreamError("https://up", new TypeError("terminated"))
    );
    const res = Object.assign(makeRes(), { headersSent: true });
    await makeController().steamDescriptionAsset(
      "1245620",
      `${HASH}.webm`,
      undefined,
      res as never
    );
    expect(res.send).not.toHaveBeenCalled();
    expect(res._headers["Cache-Control"]).toBeUndefined();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });
});

describe("ImgController.steamMicrotrailer", () => {
  const makeBody = () => Readable.from(["clip"]);

  it("returns 400 for a non-numeric appid", async () => {
    const res = makeRes();
    await makeController().steamMicrotrailer(
      "abc",
      "657549",
      "hash",
      "1750745214",
      "microtrailer.webm",
      undefined,
      res as never
    );
    expect(res._status).toBe(400);
    expect(streamSpy).not.toHaveBeenCalled();
  });

  it("returns 400 when a path segment contains traversal characters", async () => {
    const res = makeRes();
    await makeController().steamMicrotrailer(
      "2050650",
      "..",
      "hash",
      "1750745214",
      "microtrailer.webm",
      undefined,
      res as never
    );
    expect(res._status).toBe(400);
    expect(streamSpy).not.toHaveBeenCalled();
  });

  it("returns 400 when the asset segment isn't on the codec allowlist", async () => {
    const res = makeRes();
    await makeController().steamMicrotrailer(
      "2050650",
      "657549",
      "hash",
      "1750745214",
      "microtrailer.mov",
      undefined,
      res as never
    );
    expect(res._status).toBe(400);
  });

  it("returns 400 when the asset isn't literal microtrailer.{ext}", async () => {
    const res = makeRes();
    await makeController().steamMicrotrailer(
      "2050650",
      "657549",
      "hash",
      "1750745214",
      "trailer.webm",
      undefined,
      res as never
    );
    expect(res._status).toBe(400);
  });

  it("streams a .webm with 200, video/webm, and pipes the body to res", async () => {
    const body = makeBody();
    streamSpy.mockResolvedValueOnce({
      status: 200,
      contentType: "video/webm",
      contentLength: "98765",
      contentRange: null,
      acceptRanges: "bytes",
      body,
    });
    const res = makeRes();
    await makeController().steamMicrotrailer(
      "2050650",
      "657549",
      "cb3c3f74c8ef584d34401e5786b1858845df8fbe",
      "1750745214",
      "microtrailer.webm",
      undefined,
      res as never
    );
    expect(streamSpy).toHaveBeenCalledWith(
      "https://video.akamai.steamstatic.com/store_trailers/2050650/657549/cb3c3f74c8ef584d34401e5786b1858845df8fbe/1750745214/microtrailer.webm",
      undefined
    );
    expect(res._status).toBe(200);
    expect(res._headers["Content-Type"]).toBe("video/webm");
    expect(res._headers["Accept-Ranges"]).toBe("bytes");
    expect(relaySpy).toHaveBeenCalledWith(expect.any(String), body, res);
  });

  it("streams an .mp4 with video/mp4 and forwards Range / 206", async () => {
    const body = makeBody();
    streamSpy.mockResolvedValueOnce({
      status: 206,
      contentType: "video/mp4",
      contentLength: "1024",
      contentRange: "bytes 0-1023/98765",
      acceptRanges: "bytes",
      body,
    });
    const res = makeRes();
    await makeController().steamMicrotrailer(
      "2050650",
      "657549",
      "hash",
      "1750745214",
      "microtrailer.mp4",
      "bytes=0-1023",
      res as never
    );
    expect(streamSpy).toHaveBeenCalledWith(expect.any(String), "bytes=0-1023");
    expect(res._status).toBe(206);
    expect(res._headers["Content-Type"]).toBe("video/mp4");
    expect(res._headers["Content-Range"]).toBe("bytes 0-1023/98765");
  });

  it("returns 502 when upstream throws an UpstreamError", async () => {
    streamSpy.mockRejectedValueOnce(
      new upstream.UpstreamError("https://up", new Error("dead"))
    );
    const res = makeRes();
    await makeController().steamMicrotrailer(
      "2050650",
      "657549",
      "hash",
      "1750745214",
      "microtrailer.webm",
      undefined,
      res as never
    );
    expect(res._status).toBe(502);
  });
});

describe("ImgController.steamMicrotrailerPoster", () => {
  const makeBody = () => Readable.from(["clip"]);

  it("returns 400 when the movieid contains traversal characters", async () => {
    const res = makeRes();
    await makeController().steamMicrotrailerPoster(
      "..",
      "movie.293x165.jpg",
      res as never
    );
    expect(res._status).toBe(400);
    expect(streamSpy).not.toHaveBeenCalled();
  });

  it("returns 400 when the poster name doesn't match the movie.NxN.{ext} shape", async () => {
    const res = makeRes();
    await makeController().steamMicrotrailerPoster(
      "256998128",
      "launch_trailer_medium.jpg",
      res as never
    );
    expect(res._status).toBe(400);
    expect(streamSpy).not.toHaveBeenCalled();
  });

  it("returns 400 for unsupported poster extensions (gif, webp, etc.)", async () => {
    const res = makeRes();
    await makeController().steamMicrotrailerPoster(
      "256998128",
      "movie.293x165.gif",
      res as never
    );
    expect(res._status).toBe(400);
  });

  it("streams a .jpg poster with image/jpeg and pipes to res", async () => {
    const body = makeBody();
    streamSpy.mockResolvedValueOnce({
      status: 200,
      contentType: "image/jpeg",
      contentLength: "5000",
      contentRange: null,
      acceptRanges: null,
      body,
    });
    const res = makeRes();
    await makeController().steamMicrotrailerPoster(
      "256998128",
      "movie.293x165.jpg",
      res as never
    );
    expect(streamSpy).toHaveBeenCalledWith(
      "https://video.akamai.steamstatic.com/store_trailers/256998128/movie.293x165.jpg"
    );
    expect(res._status).toBe(200);
    expect(res._headers["Content-Type"]).toBe("image/jpeg");
    expect(res._headers["Content-Length"]).toBe("5000");
    expect(relaySpy).toHaveBeenCalledWith(expect.any(String), body, res);
  });

  it("returns 502 when upstream throws an UpstreamError", async () => {
    streamSpy.mockRejectedValueOnce(
      new upstream.UpstreamError("https://up", new Error("dead"))
    );
    const res = makeRes();
    await makeController().steamMicrotrailerPoster(
      "256998128",
      "movie.293x165.jpg",
      res as never
    );
    expect(res._status).toBe(502);
  });
});
