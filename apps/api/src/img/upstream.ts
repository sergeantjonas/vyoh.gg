import { Readable, type Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import sharp from "sharp";
import { runImageWork } from "./image-work";

// sharp picks 1 by itself on glibc's allocator, but one thread per core once it
// sees the jemalloc the container preloads (see the Dockerfile). Conversions
// already run in parallel on the libuv threadpool, and extra threads per image
// measured no faster, only more of them.
sharp.concurrency(1);

// Bounded budget so a hung upstream can't tie up a Node worker. The proxy is
// the only thing in the request path between the browser and the CDN, so a
// fast 502 lets the caller (and any future Nginx layer with `proxy_cache_use_
// stale`) react instead of waiting.
export const FETCH_TIMEOUT_MS = 5_000;

// The timeout bounds how long an upstream may take, not how much it may send,
// and the whole body is buffered into memory before sharp ever sees it. The
// largest asset we legitimately proxy is a 1920-wide splash in the low
// hundreds of kilobytes, so 24 MB is far above real use while still refusing
// to buffer something pathological.
const MAX_UPSTREAM_BYTES = 24 * 1024 * 1024;

// A byte cap is not a pixel cap: image formats compress, so a small file can
// still decode to something enormous. sharp's default ceiling is ~268
// megapixels, which is roughly a gigabyte of decoded RGBA and far past
// anything this proxy serves — the widest output it produces is 2560px. 40 MP
// leaves generous headroom over any real source asset (a 4K splash is ~8 MP)
// while refusing a decompression bomb outright.
const SHARP_INPUT_LIMITS = { limitInputPixels: 40_000_000 } as const;

export class UpstreamError extends Error {
  constructor(
    public readonly url: string,
    public override readonly cause: unknown,
    // Set only when the upstream answered with an error status. A timeout, a
    // refused redirect or a network failure leaves it unset.
    public readonly status?: number
  ) {
    super(`upstream fetch failed for ${url}: ${String(cause)}`);
  }
}

// DDragon is S3-backed and answers a missing key with 403, where every other
// upstream says 404 — probed 2026-09-25. Only there, though: Akamai answers a
// WAF or IP block with 403 as well, and reading that as "missing" would blank
// every Steam image behind cached 404s with nothing reported.
const DDRAGON_HOST = "ddragon.leagueoflegends.com";

// A missing asset is an answer to relay, not an outage to report.
export function isMissingAsset(err: UpstreamError): boolean {
  if (err.status === 404 || err.status === 410) return true;
  return err.status === 403 && upstreamHost(err.url) === DDRAGON_HOST;
}

export function upstreamHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "unknown";
  }
}

// Every upstream in this module is a known asset host serving a known path, so
// a redirect is never part of a healthy response — and following one would let
// whoever controls that hop choose the address we fetch, including loopback and
// link-local. `redirect: "manual"` makes undici hand back the 3xx itself. The
// `opaqueredirect` arm is the browser/spec shape for the same case; undici does
// not produce it today, but it costs nothing and the alternative is a silently
// followed redirect if that ever changes.
function isRedirect(res: Response): boolean {
  return res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400);
}

export async function fetchUpstream(url: string): Promise<Buffer> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ac.signal, redirect: "manual" });
    if (isRedirect(res)) throw new UpstreamError(url, `refused redirect ${res.status}`);
    if (!res.ok) throw new UpstreamError(url, `HTTP ${res.status}`, res.status);

    // Refuse on the declared length when there is one, so an oversized asset
    // costs a header round-trip rather than a full download.
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_UPSTREAM_BYTES) {
      throw new UpstreamError(url, `body too large (${declared} bytes)`);
    }

    const body = Buffer.from(await res.arrayBuffer());
    // Checked again after the fact because `content-length` is optional and a
    // chunked response simply omits it — the header check is the cheap path,
    // not the guarantee.
    if (body.byteLength > MAX_UPSTREAM_BYTES) {
      throw new UpstreamError(url, `body too large (${body.byteLength} bytes)`);
    }
    return body;
  } catch (err) {
    if (err instanceof UpstreamError) throw err;
    throw new UpstreamError(url, err);
  } finally {
    clearTimeout(timer);
  }
}

export interface TranscodeParams {
  width?: number;
  height?: number;
  fit?: "cover" | "contain" | "fill" | "inside" | "outside";
  quality?: number;
  blur?: number;
  // Crops the upper 50% of the source before resizing. Used for CDragon's
  // `icon_minions.png` — a 1:2 vertical sprite that needs the bottom half
  // clipped to render as a single CS icon. Resolved from `.metadata()` at
  // transcode time so callers don't need to know sprite dimensions.
  extractTopHalf?: boolean;
  // Trims uniform-alpha borders before resize. Used for Steam wordmark
  // `logo.png` assets — publishers ship them with wildly different
  // transparent-padding conventions (some tightly cropped, some with ~30%
  // padding per side). Trimming normalises the visible bbox so frontend
  // `max-h`/`max-w` constraints produce consistent rendered sizes across
  // the library. Sharp's `.trim()` defaults handle alpha-bordered PNGs
  // cleanly; threshold of 1 catches edge anti-alias halos that the
  // default threshold (10) preserves and that read as extra padding.
  trim?: boolean;
  // Horizontally mirrors the source (Sharp `.flop()`). Used by the hero
  // and page-backdrop routes when the enrichment row has `flipHero=true`
  // (face detected at the left of source — see SteamSubjectAnchorService).
  // Baking the flip into the bytes — rather than applying CSS
  // `transform: scaleX(-1)` on the consumer — keeps Chrome's
  // view-transition snapshots flipped through the morph animation.
  // Otherwise the snapshot captures the un-transformed pixels and the
  // morph animates between two un-flipped frames, snapping to the
  // flipped DOM only after the animation ends.
  flop?: boolean;
  // Permits Sharp to scale the source up to `width`/`height` when the
  // source is smaller. Default behaviour (when `fit !== "cover"`) is to
  // clamp at native dimensions so we never produce upscaled bytes. For
  // hero-large-shaped routes — where the publisher may not have shipped
  // a 2x asset (RE3-shaped: only 1920w available) and the chapter mounts
  // full-bleed at 2560+ — owning the upscale here lets us pair it with a
  // sharpening pass and keeps the browser doing 1:1 sampling.
  enlarge?: boolean;
  // Post-resize sharpening pass via Sharp `.sharpen({ sigma })`. Pairs with
  // `enlarge` for asset shapes where the upscale is unavoidable. Sigma 0.5–0.8
  // is the conservative range — recovers apparent crispness without the
  // halo'd look of an over-sharpened web image. Apply only on `enlarge`
  // routes — sharpening a downscale tends to crunch edges into noise.
  sharpen?: { sigma: number };
}

export function transcodeToWebp(
  input: Buffer,
  params: TranscodeParams = {}
): Promise<Buffer> {
  return runImageWork(() => convertToWebp(input, params));
}

async function convertToWebp(input: Buffer, params: TranscodeParams): Promise<Buffer> {
  const {
    width,
    height,
    fit,
    quality = 85,
    blur,
    extractTopHalf,
    trim,
    flop,
    enlarge,
    sharpen,
  } = params;
  let pipeline = sharp(input, SHARP_INPUT_LIMITS);
  if (extractTopHalf) {
    // Crop only when the source is clearly a vertical sprite (height
    // notably larger than width — e.g. CDragon's 52×112 `icon_minions.png`).
    // The same `Resolved.params` shape covers the wiki primary (square
    // `Minion_icon.png`, 72×72) and the CDragon fallback; cropping the
    // wiki one mangles the icon to a horizontal slice, so gate on shape.
    const meta = await pipeline.metadata();
    if (meta.width && meta.height && meta.height > meta.width * 1.5) {
      pipeline = sharp(input, SHARP_INPUT_LIMITS).extract({
        left: 0,
        top: 0,
        width: meta.width,
        height: Math.floor(meta.height / 2),
      });
    }
  }
  if (trim) pipeline = pipeline.trim({ threshold: 1 });
  if (flop) pipeline = pipeline.flop();
  if (width || height) {
    pipeline = pipeline.resize({
      width,
      height,
      fit,
      withoutEnlargement: !enlarge && fit !== "cover",
    });
  }
  if (sharpen) pipeline = pipeline.sharpen({ sigma: sharpen.sigma });
  if (blur !== undefined) pipeline = pipeline.blur(blur);
  return pipeline.webp({ quality }).toBuffer();
}

// Streaming variant for assets the proxy must pipe untouched — Steam
// description-block `<video>` WebM clips are 1–10 MB each × up to ~5 per
// page; buffering them into RAM before res.send would waste memory and
// break HTTP `Range` requests (the `<video>` element relies on 206 for
// scrubbing + bandwidth probing). Forwards an optional `Range` header to
// the upstream and surfaces its status/headers so the controller can
// faithfully relay them. The caller hands the body to `relayBody`.
export interface StreamUpstreamResult {
  status: number;
  contentType: string | null;
  contentLength: string | null;
  contentRange: string | null;
  acceptRanges: string | null;
  body: Readable;
}

export async function streamUpstream(
  url: string,
  range?: string
): Promise<StreamUpstreamResult> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {};
    if (range) headers.Range = range;
    const res = await fetch(url, { signal: ac.signal, headers, redirect: "manual" });
    if (isRedirect(res)) throw new UpstreamError(url, `refused redirect ${res.status}`);
    // 206 Partial Content is a success for `Range` requests; treat it like 200.
    if (!res.ok && res.status !== 206) {
      throw new UpstreamError(url, `HTTP ${res.status}`, res.status);
    }
    if (!res.body) {
      throw new UpstreamError(url, "no body");
    }
    return {
      status: res.status,
      contentType: res.headers.get("content-type"),
      contentLength: res.headers.get("content-length"),
      contentRange: res.headers.get("content-range"),
      acceptRanges: res.headers.get("accept-ranges"),
      body: Readable.fromWeb(res.body as WebReadableStream),
    };
  } catch (err) {
    if (err instanceof UpstreamError) throw err;
    throw new UpstreamError(url, err);
  } finally {
    clearTimeout(timer);
  }
}

// Passes a streamed body on to the visitor. `pipeline` and not `.pipe()`, for
// what happens when one of the two sides goes away:
// - An upstream that breaks off emits an error, and one that nobody listens for
//   ends the whole process.
// - A visitor who leaves would keep the download, and its connection, open.
export async function relayBody(
  url: string,
  body: Readable,
  res: Writable
): Promise<void> {
  try {
    await pipeline(body, res);
  } catch (err) {
    // The visitor left, which is no failure of the upstream. One that stalls ends
    // here too, once nginx gives up after a minute, and is not reported.
    if ((err as NodeJS.ErrnoException).code === "ERR_STREAM_PREMATURE_CLOSE") return;
    throw new UpstreamError(url, err);
  }
}

// Attempt each candidate URL in order; return bytes from the first 2xx. Used
// for Steam's hashed → legacy filename fallback chain — keeps the fallback
// logic inside the proxy instead of distributing it across N URL helpers in
// the web app or across two requests with a client-side onError handler.
//
// The chain is only missing when every candidate said so. One that failed any
// other way wins, because a 404 is cached and an outage must not be — a hashed
// URL that timed out ahead of a legacy URL that 404'd may well exist.
export async function fetchUpstreamChain(urls: string[]): Promise<Buffer> {
  let missing: unknown;
  let failure: unknown;
  for (const url of urls) {
    try {
      return await fetchUpstream(url);
    } catch (err) {
      if (err instanceof UpstreamError && isMissingAsset(err)) missing = err;
      else failure = err;
    }
  }
  const lastErr = failure ?? missing;
  throw lastErr instanceof Error
    ? lastErr
    : new UpstreamError(urls[urls.length - 1] ?? "", lastErr);
}
