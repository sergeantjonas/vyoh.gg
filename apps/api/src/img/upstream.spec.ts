import { Readable, Writable } from "node:stream";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IMAGE_WORK_SLOTS, runImageWork } from "./image-work";
import {
  UpstreamError,
  fetchUpstream,
  fetchUpstreamChain,
  isMissingAsset,
  relayBody,
  streamUpstream,
  transcodeToWebp,
} from "./upstream";

function mockFetchOnce(impl: (url: string) => Response | Promise<Response>): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL) => impl(url.toString()))
  );
}

function okResponse(body: ArrayBuffer): Response {
  return new Response(body, { status: 200 });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchUpstream", () => {
  it("returns the response body as a Buffer on a 2xx response", async () => {
    const payload = new TextEncoder().encode("hello").buffer;
    mockFetchOnce(() => okResponse(payload as ArrayBuffer));

    const buf = await fetchUpstream("https://cdn.example/asset.webp");
    expect(buf).toBeInstanceOf(Buffer);
    expect(buf.toString()).toBe("hello");
  });

  it("throws UpstreamError with the HTTP status in the message on a non-2xx response", async () => {
    mockFetchOnce(() => new Response(null, { status: 404 }));

    await expect(fetchUpstream("https://cdn.example/missing.webp")).rejects.toMatchObject(
      {
        url: "https://cdn.example/missing.webp",
        message: expect.stringContaining("HTTP 404"),
        status: 404,
      }
    );
  });

  it("wraps a fetch rejection in UpstreamError, preserving the cause", async () => {
    const networkErr = new Error("ECONNREFUSED");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw networkErr;
      })
    );

    const promise = fetchUpstream("https://cdn.example/asset.webp");
    await expect(promise).rejects.toBeInstanceOf(UpstreamError);
    await expect(promise).rejects.toMatchObject({
      url: "https://cdn.example/asset.webp",
      cause: networkErr,
    });
  });
});

describe("fetchUpstreamChain", () => {
  it("returns bytes from the first URL that succeeds", async () => {
    const payload = new TextEncoder().encode("first").buffer;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => okResponse(payload as ArrayBuffer))
    );

    const buf = await fetchUpstreamChain([
      "https://cdn.example/a.webp",
      "https://cdn.example/b.webp",
    ]);
    expect(buf.toString()).toBe("first");
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it("falls through to later URLs when earlier ones fail", async () => {
    const payload = new TextEncoder().encode("legacy").buffer;
    let call = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        call++;
        if (call === 1) return new Response(null, { status: 404 });
        return okResponse(payload as ArrayBuffer);
      })
    );

    const buf = await fetchUpstreamChain([
      "https://cdn.example/hashed.webp",
      "https://cdn.example/legacy.jpg",
    ]);
    expect(buf.toString()).toBe("legacy");
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it("throws the last error when every URL in the chain fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        return new Response(`missing ${url.toString()}`, { status: 404 });
      })
    );

    await expect(
      fetchUpstreamChain(["https://cdn.example/a.webp", "https://cdn.example/b.webp"])
    ).rejects.toMatchObject({
      url: "https://cdn.example/b.webp",
      message: expect.stringContaining("HTTP 404"),
    });
  });

  it("throws an UpstreamError on an empty chain (last URL fallback)", async () => {
    await expect(fetchUpstreamChain([])).rejects.toBeInstanceOf(UpstreamError);
  });

  it("reports an outage rather than a missing asset when only some candidates 404", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) =>
        url.toString().endsWith("a.webp")
          ? new Response(null, { status: 503 })
          : new Response(null, { status: 404 })
      )
    );

    await expect(
      fetchUpstreamChain(["https://cdn.example/a.webp", "https://cdn.example/b.webp"])
    ).rejects.toMatchObject({ url: "https://cdn.example/a.webp", status: 503 });
  });
});

describe("isMissingAsset", () => {
  it.each([404, 410])("treats a %i as a missing asset", (status) => {
    expect(
      isMissingAsset(
        new UpstreamError("https://cdn.example/a.png", `HTTP ${status}`, status)
      )
    ).toBe(true);
  });

  it("treats DDragon's 403 as a missing asset", () => {
    const url = "https://ddragon.leagueoflegends.com/cdn/img/champion/splash/X_0.jpg";
    expect(isMissingAsset(new UpstreamError(url, "HTTP 403", 403))).toBe(true);
  });

  it("treats a 403 from any other host as a failure, since a WAF block says 403 too", () => {
    const url =
      "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1/header.jpg";
    expect(isMissingAsset(new UpstreamError(url, "HTTP 403", 403))).toBe(false);
  });

  it("treats an upstream 5xx as a failure", () => {
    expect(isMissingAsset(new UpstreamError("https://up", "HTTP 500", 500))).toBe(false);
  });

  it("treats a failure with no response as a failure", () => {
    expect(isMissingAsset(new UpstreamError("https://up", new Error("timeout")))).toBe(
      false
    );
  });
});

describe("transcodeToWebp", () => {
  // sharp's own default depends on the allocator and the platform, so start from
  // another value to see the module set it.
  it("converts each image on a single thread", async () => {
    sharp.concurrency(4);
    vi.resetModules();
    await import("./upstream.js");
    expect(sharp.concurrency()).toBe(1);
  });

  // A tiny 4×4 red PNG buffer is enough for sharp to round-trip.
  async function makeRedPng(): Promise<Buffer> {
    return sharp({
      create: { width: 4, height: 4, channels: 3, background: { r: 255, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
  }

  it("waits for an image work slot", async () => {
    const release: Array<() => void> = [];
    const held = Array.from({ length: IMAGE_WORK_SLOTS }, () =>
      runImageWork(() => new Promise<void>((resolve) => release.push(resolve)))
    );
    let converted = false;
    const conversion = transcodeToWebp(await makeRedPng()).then(() => {
      converted = true;
    });
    // Converting a 4×4 image takes about a millisecond.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const convertedWithoutSlot = converted;

    for (const free of release) free();
    await Promise.all([...held, conversion]);
    expect(convertedWithoutSlot).toBe(false);
    expect(converted).toBe(true);
  });

  it("returns a WebP buffer for the default params (no resize, default quality)", async () => {
    const input = await makeRedPng();
    const out = await transcodeToWebp(input);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("webp");
  });

  it("resizes when width or height is specified", async () => {
    const input = await makeRedPng();
    const out = await transcodeToWebp(input, { width: 2, height: 2, fit: "cover" });
    const meta = await sharp(out).metadata();
    expect(meta.width).toBe(2);
    expect(meta.height).toBe(2);
  });

  it("applies a blur when blur radius is specified", async () => {
    const input = await makeRedPng();
    // A successful round-trip with blur is the assertion — sharp returns a
    // buffer regardless, but the blur pipeline path must execute without error.
    const out = await transcodeToWebp(input, { blur: 1 });
    expect(out.length).toBeGreaterThan(0);
  });

  it("crops the upper half when extractTopHalf is set on a clearly vertical sprite", async () => {
    // 8×16 sprite (height > 1.5x width) — extractTopHalf should clip to 8×8
    // before resize is applied. Mirrors CDragon's 52×112 `icon_minions.png`.
    const sprite = await sharp({
      create: { width: 8, height: 16, channels: 3, background: { r: 0, g: 200, b: 0 } },
    })
      .png()
      .toBuffer();
    const out = await transcodeToWebp(sprite, { extractTopHalf: true });
    const meta = await sharp(out).metadata();
    expect(meta.width).toBe(8);
    expect(meta.height).toBe(8);
  });

  it("leaves a square source untouched even with extractTopHalf set", async () => {
    // Wiki's `Minion_icon.png` is 72×72; the chain shares one `params`
    // for wiki primary + CDragon sprite fallback. Square sources must
    // pass through, else the wiki icon gets sliced to its top half.
    const square = await sharp({
      create: { width: 12, height: 12, channels: 3, background: { r: 200, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
    const out = await transcodeToWebp(square, { extractTopHalf: true });
    const meta = await sharp(out).metadata();
    expect(meta.width).toBe(12);
    expect(meta.height).toBe(12);
  });

  it("clamps at native dimensions by default (no enlarge)", async () => {
    // 4×4 source, request 16×16 — without enlarge the output must stay at 4×4.
    const input = await makeRedPng();
    const out = await transcodeToWebp(input, { width: 16, height: 16 });
    const meta = await sharp(out).metadata();
    expect(meta.width).toBe(4);
    expect(meta.height).toBe(4);
  });

  it("upscales when enlarge: true is set", async () => {
    // Same 4×4 source, request 16×16 with enlarge — output should reach 16×16.
    const input = await makeRedPng();
    const out = await transcodeToWebp(input, { width: 16, height: 16, enlarge: true });
    const meta = await sharp(out).metadata();
    expect(meta.width).toBe(16);
    expect(meta.height).toBe(16);
  });

  it("applies sharpen when sharpen.sigma is set (round-trip)", async () => {
    // Successful round-trip with sharpen is the assertion — Sharp returns a
    // buffer regardless, but the sharpen step must execute without error.
    const input = await makeRedPng();
    const out = await transcodeToWebp(input, {
      width: 16,
      height: 16,
      enlarge: true,
      sharpen: { sigma: 0.6 },
    });
    expect(out.length).toBeGreaterThan(0);
  });
});

describe("streamUpstream", () => {
  it("returns the upstream body as a Readable with response headers surfaced", async () => {
    const payload = new TextEncoder().encode("clip-bytes").buffer as ArrayBuffer;
    mockFetchOnce(
      () =>
        new Response(payload, {
          status: 200,
          headers: {
            "content-type": "video/webm",
            "content-length": "10",
            "accept-ranges": "bytes",
          },
        })
    );
    const result = await streamUpstream("https://cdn.example/clip.webm");
    expect(result.status).toBe(200);
    expect(result.contentType).toBe("video/webm");
    expect(result.contentLength).toBe("10");
    expect(result.acceptRanges).toBe("bytes");
    expect(result.contentRange).toBeNull();
    const chunks: Buffer[] = [];
    for await (const chunk of result.body) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe("clip-bytes");
  });

  it("forwards Range to upstream and treats 206 as success", async () => {
    let receivedRange: string | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string | URL, init?: RequestInit) => {
        const headers = init?.headers as Record<string, string> | undefined;
        receivedRange = headers?.Range;
        return new Response(new ArrayBuffer(1), {
          status: 206,
          headers: { "content-range": "bytes 0-0/100" },
        });
      })
    );
    const result = await streamUpstream("https://cdn/clip.webm", "bytes=0-0");
    expect(receivedRange).toBe("bytes=0-0");
    expect(result.status).toBe(206);
    expect(result.contentRange).toBe("bytes 0-0/100");
  });

  it("throws UpstreamError on a non-2xx, non-206 response", async () => {
    mockFetchOnce(() => new Response(null, { status: 404 }));
    await expect(streamUpstream("https://cdn/missing.webm")).rejects.toBeInstanceOf(
      UpstreamError
    );
  });

  it("throws UpstreamError when the upstream response has no body", async () => {
    // 204 No Content has res.ok=true but body=null — treat as upstream failure
    // since we have nothing to pipe.
    mockFetchOnce(() => new Response(null, { status: 204 }));
    await expect(streamUpstream("https://cdn/empty.webm")).rejects.toBeInstanceOf(
      UpstreamError
    );
  });
});

describe("relayBody", () => {
  const visitor = () => {
    const got: string[] = [];
    const res = new Writable({
      write: (chunk, _encoding, done) => {
        got.push(String(chunk));
        done();
      },
    });
    return { got, res };
  };

  it("passes the whole body on", async () => {
    const { got, res } = visitor();
    await relayBody("https://cdn/clip.webm", Readable.from(["one", "two"]), res);
    expect(got).toEqual(["one", "two"]);
    expect(res.writableFinished).toBe(true);
  });

  it("throws an UpstreamError when the upstream breaks off halfway", async () => {
    const { got, res } = visitor();
    const body = Readable.from(
      (async function* () {
        yield "one";
        throw new TypeError("terminated");
      })()
    );
    await expect(relayBody("https://cdn/clip.webm", body, res)).rejects.toBeInstanceOf(
      UpstreamError
    );
    expect(got).toEqual(["one"]);
    expect(res.destroyed).toBe(true);
  });

  it("lets go of the download when the visitor leaves", async () => {
    const { res } = visitor();
    const body = new Readable({ read() {} });
    const relayed = relayBody("https://cdn/clip.webm", body, res);
    body.push("one");
    res.destroy();
    await expect(relayed).resolves.toBeUndefined();
    expect(body.destroyed).toBe(true);
  });
});

// Following a redirect would hand whoever controls the hop the address we
// fetch — including loopback and link-local. Both helpers must refuse.
describe("redirect refusal", () => {
  const REDIRECTS = [301, 302, 303, 307, 308];

  it.each(REDIRECTS)("fetchUpstream refuses a %i", async (status) => {
    mockFetchOnce(
      () =>
        new Response(null, { status, headers: { location: "http://169.254.169.254/" } })
    );
    await expect(fetchUpstream("https://cdn.example/a.png")).rejects.toBeInstanceOf(
      UpstreamError
    );
  });

  it.each(REDIRECTS)("streamUpstream refuses a %i", async (status) => {
    mockFetchOnce(
      () =>
        new Response(null, { status, headers: { location: "http://127.0.0.1:5432/" } })
    );
    await expect(streamUpstream("https://cdn.example/a.webm")).rejects.toBeInstanceOf(
      UpstreamError
    );
  });

  it("asks fetch not to follow redirects in the first place", async () => {
    const payload = new TextEncoder().encode("ok").buffer;
    mockFetchOnce(() => okResponse(payload as ArrayBuffer));

    await fetchUpstream("https://cdn.example/a.png");

    expect(fetch).toHaveBeenCalledWith(
      "https://cdn.example/a.png",
      expect.objectContaining({ redirect: "manual" })
    );
  });

  it("refuses a zero-status error response", async () => {
    mockFetchOnce(() => Response.error());
    await expect(fetchUpstream("https://cdn.example/a.png")).rejects.toBeInstanceOf(
      UpstreamError
    );
  });
});

// The timeout bounds how long an upstream may take, not how much it may send,
// and the whole body is buffered before sharp sees it.
describe("response size cap", () => {
  const OVER = 24 * 1024 * 1024 + 1;

  it("refuses on the declared content-length without downloading the body", async () => {
    const arrayBuffer = vi.fn();
    mockFetchOnce(
      () =>
        ({
          ok: true,
          status: 200,
          type: "basic",
          headers: new Headers({ "content-length": String(OVER) }),
          arrayBuffer,
        }) as unknown as Response
    );

    await expect(fetchUpstream("https://cdn.example/huge.png")).rejects.toMatchObject({
      message: expect.stringContaining("body too large"),
    });
    // The point of checking the header first: the body is never read.
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  // content-length is optional and a chunked response omits it, so the header
  // check is the cheap path rather than the guarantee.
  it("still refuses an oversized body that declared no length", async () => {
    mockFetchOnce(
      () =>
        ({
          ok: true,
          status: 200,
          type: "basic",
          headers: new Headers(),
          arrayBuffer: async () => new ArrayBuffer(OVER),
        }) as unknown as Response
    );

    await expect(fetchUpstream("https://cdn.example/chunked.png")).rejects.toMatchObject({
      message: expect.stringContaining("body too large"),
    });
  });

  it("passes a normal asset through untouched", async () => {
    const payload = new TextEncoder().encode("small").buffer;
    mockFetchOnce(() => okResponse(payload as ArrayBuffer));
    await expect(fetchUpstream("https://cdn.example/ok.png")).resolves.toBeInstanceOf(
      Buffer
    );
  });
});
