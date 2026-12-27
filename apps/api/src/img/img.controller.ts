import {
  Controller,
  Get,
  Header,
  Headers,
  HttpStatus,
  NotFoundException,
  Param,
  Res,
} from "@nestjs/common";
import * as Sentry from "@sentry/nestjs";
import type { Response } from "express";
import {
  CHAMPION_CLASS_SLUGS,
  type ChampionClassSlug,
  type ChampionVariant,
  LolImageService,
  RANK_TIER_SLUGS,
  ROLE_POSITION_SLUGS,
  type RankTierSlug,
  type RolePositionSlug,
  UI_ICON_NAMES,
  type UiIconName,
} from "./lol-image.service";
import { SteamImageService } from "./steam-image.service";
import {
  type TranscodeParams,
  UpstreamError,
  fetchUpstreamChain,
  isMissingAsset,
  relayBody,
  streamUpstream,
  transcodeToWebp,
  upstreamHost,
} from "./upstream";

const IMMUTABLE_YEAR = "public, max-age=31536000, immutable";

// Matches nginx's own `proxy_cache_valid 404 1h`: long enough to absorb a
// page's worth of repeats, short enough that an asset published after the
// first request turns up within the hour.
const MISSING_ASSET_CACHE = "public, max-age=3600";

// A CDN outage fails every image on every page at once, and one page asks for
// dozens, so reporting each failure would spend the month's error quota on a
// single incident. One report per upstream host per window still says it.
const UPSTREAM_REPORT_WINDOW_MS = 10 * 60_000;

// Description-block extras: content-hashed `<hash>.poster.avif` posters and
// `<hash>.webm` clips Steam emits inline in `about_the_game` HTML. The hash
// IS the cache key (Steam regenerates the hash on republish), so a 7-day
// cache is conservative — most assets are immutable for the life of the
// game's marketing page.
const DESCRIPTION_ASSET_CACHE = "public, max-age=604800";
// `<32-hex-hash>` for both webm + avif, with an optional `.poster` subext
// before `.avif`. Anchored to keep the path-traversal surface zero — no
// directory separators, no `..`, no querystring sneaking in via `:asset`.
const DESCRIPTION_ASSET_RE = /^[a-f0-9]{32}(?:\.poster)?\.(webm|avif|png|jpg|jpeg)$/;
const DESCRIPTION_CONTENT_TYPES: Record<string, string> = {
  webm: "video/webm",
  avif: "image/avif",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};
const STEAM_STORE_ASSETS_BASE =
  "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps";
// Microtrailers + their poster derivatives live on a completely separate
// Steam CDN — NOT under `store_item_assets/steam/apps/`. Verified live
// against RE4's microtrailer (appid 2050650) and its `movie.293x165.jpg`
// poster (movieid 256998128) on 2026-05-29. The store_item_assets host
// 404s for both. Hot-linked from the storefront the same way the page
// player consumes them.
const STEAM_TRAILER_BASE = "https://video.akamai.steamstatic.com/store_trailers";

// Microtrailer (6-second silent loop) lives at
// `store_item_assets/steam/apps/{appid}/{movieid}/{hash}/{ts}/microtrailer.{webm|mp4}`.
// The movieid + hash + ts segments embed cache-buster identity (Steam
// regenerates them on republish), so a long Cache-Control is safe. 7-day
// window matches description-asset.
const MICROTRAILER_CACHE = "public, max-age=604800";
const MICROTRAILER_SEGMENT_RE = /^[A-Za-z0-9_-]+$/;
const MICROTRAILER_ASSET_RE = /^microtrailer\.(webm|mp4)$/;
const MICROTRAILER_CONTENT_TYPES: Record<string, string> = {
  webm: "video/webm",
  mp4: "video/mp4",
};
// Trailer poster — `trailers.highlights[0].screenshot_medium`. Observed
// shape: `{movieid}/movie.{WIDTHxHEIGHT}.{jpg|jpeg|png}` (e.g.
// `256998128/movie.293x165.jpg`). Lives under the same store_item_assets
// CDN root. movieid is the trailer's own publisher id (NOT the parent
// appid), so the route doesn't take an appid segment.
const MICROTRAILER_POSTER_ASSET_RE = /^movie\.\d+x\d+\.(jpg|jpeg|png)$/;
const MICROTRAILER_POSTER_CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

const CHAMPION_VARIANTS = new Set<ChampionVariant>([
  "square",
  "card",
  "backdrop",
  "splash",
  "hd",
]);
const ROLE_POSITIONS = new Set<RolePositionSlug>(ROLE_POSITION_SLUGS);
const UI_ICONS = new Set<UiIconName>(UI_ICON_NAMES);
const CHAMPION_CLASSES = new Set<ChampionClassSlug>(CHAMPION_CLASS_SLUGS);
const RANK_TIERS = new Set<RankTierSlug>(RANK_TIER_SLUGS);

@Controller("img")
export class ImgController {
  private readonly lastReportedAt = new Map<string, number>();

  constructor(
    private readonly lol: LolImageService,
    private readonly steam: SteamImageService
  ) {}

  // LoL champion icon/splash variants. `:patch` is a browser cache key only —
  // the proxy ignores its value because CDragon serves "latest" under a single
  // stable URL. Future Riot CDN swaps shift the cached file under the same key.
  @Get("lol/champion/:alias/:variant/:patch.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async champion(
    @Param("alias") alias: string,
    @Param("variant") variant: string,
    @Res() res: Response
  ): Promise<void> {
    if (!CHAMPION_VARIANTS.has(variant as ChampionVariant)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.lol.champion(alias, variant as ChampionVariant);
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  @Get("lol/item/:itemId/:patch.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async item(
    @Param("itemId") itemId: string,
    @Param("patch") patch: string,
    @Res() res: Response
  ): Promise<void> {
    const id = Number.parseInt(itemId, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.lol.item(id, patch);
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  @Get("lol/profile-icon/:iconId/:patch.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async profileIcon(
    @Param("iconId") iconId: string,
    @Param("patch") patch: string,
    @Res() res: Response
  ): Promise<void> {
    const id = Number.parseInt(iconId, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.lol.profileIcon(id, patch);
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // Wiki-sourced ability icon proxy. Identity comes from the bundle
  // (`championId`, `slot`, `abilityIndex`); the resolver reads the matching
  // Prisma row and builds the wiki URL from champion + ability name.
  // `:patch` is a browser cache key only.
  @Get("lol/ability/:championId/:slot/:abilityIndex/:patch.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async ability(
    @Param("championId") championId: string,
    @Param("slot") slot: string,
    @Param("abilityIndex") abilityIndex: string,
    @Param("patch") patch: string,
    @Res() res: Response
  ): Promise<void> {
    const cid = Number.parseInt(championId, 10);
    const idx = Number.parseInt(abilityIndex, 10);
    if (!Number.isFinite(cid) || !Number.isFinite(idx)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.resolveOrAnswer(res, () =>
      this.lol.ability(cid, slot, idx, patch)
    );
    if (!resolved) return;
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // Generic wiki-file proxy — the inline-icon path for rich tooltip
  // descriptions. The route segment carries the bare filename
  // (e.g. `Magic_damage.png.webp`); the resolver re-derives the MediaWiki
  // MD5 bucket dirs. 400 on filenames outside the wiki-safe slug set.
  @Get("lol/wiki-file/:filename.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async wikiFile(
    @Param("filename") filename: string,
    @Res() res: Response
  ): Promise<void> {
    let resolved: ReturnType<LolImageService["wikiFile"]>;
    try {
      resolved = this.lol.wikiFile(filename);
    } catch {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // Wiki-served skin splash proxy — full-bleed transcode for recap chapter
  // backgrounds. Same upstream as `wikiFile` but Sharp targets 1920px wide
  // at quality 90 (vs 32px / 85 for the tooltip-icon route). Separate route
  // segment keeps the cache key distinct so an icon and a splash for the
  // same filename don't collide.
  @Get("lol/wiki-splash/:filename.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async wikiSplash(
    @Param("filename") filename: string,
    @Res() res: Response
  ): Promise<void> {
    let resolved: ReturnType<LolImageService["wikiSplash"]>;
    try {
      resolved = this.lol.wikiSplash(filename);
    } catch {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  @Get("lol/rune/:keystoneId/:patch.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async rune(
    @Param("keystoneId") keystoneId: string,
    @Res() res: Response
  ): Promise<void> {
    const id = Number.parseInt(keystoneId, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.resolveOrAnswer(res, () => this.lol.rune(id));
    if (!resolved) return;
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  @Get("lol/spell/:spellKey/:patch.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async spell(@Param("spellKey") spellKey: string, @Res() res: Response): Promise<void> {
    const key = Number.parseInt(spellKey, 10);
    if (!Number.isFinite(key)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.resolveOrAnswer(res, () => this.lol.spell(key));
    if (!resolved) return;
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // Minimap art. Wiki-sourced, no fallback chain (wiki is the only host for
  // these). `:mapId` segment is also the cache key.
  @Get("lol/map/:mapId.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async map(@Param("mapId") mapId: string, @Res() res: Response): Promise<void> {
    const id = Number.parseInt(mapId, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.resolveOrAnswer(res, () => this.lol.map(id));
    if (!resolved) return;
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // Ranked tier emblem. `:year` is the cache key — bump it to invalidate
  // when a future emblem redesign lands on the wiki.
  @Get("lol/rank/:tier/:year.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async rankEmblem(
    @Param("tier") tier: string,
    @Param("year") year: string,
    @Res() res: Response
  ): Promise<void> {
    const yearNum = Number.parseInt(year, 10);
    if (!Number.isFinite(yearNum)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    // Riot sends the tier uppercase; normalise before the membership test so
    // the closed set stays the single spelling of what a tier may be.
    const normalized = tier.toUpperCase() as RankTierSlug;
    if (!RANK_TIERS.has(normalized)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = this.lol.rankEmblem(normalized, yearNum);
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // UI singleton icons (gold, cs, vision, kills). Closed set on `:name`.
  @Get("lol/ui/:name.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async uiIcon(@Param("name") name: string, @Res() res: Response): Promise<void> {
    if (!UI_ICONS.has(name as UiIconName)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = this.lol.uiIcon(name as UiIconName);
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // Role-position icon. Versionless — the underlying art changes too rarely
  // to warrant a cache-key segment. Wiki PNG primary with CDragon SVG fallback;
  // Sharp transcodes both into WebP so the format matches the other LoL assets.
  @Get("lol/role/:position.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", "public, max-age=86400")
  async role(@Param("position") position: string, @Res() res: Response): Promise<void> {
    if (!ROLE_POSITIONS.has(position as RolePositionSlug)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = this.lol.role(position as RolePositionSlug);
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // Champion-class archetype icon (fighter/mage/tank/etc.). Closed slug set
  // matches DDragon's legacy 6 tags; versionless cache key — Riot's modern
  // class taxonomy changes too rarely to encode in the URL.
  @Get("lol/class/:slug.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", "public, max-age=86400")
  async champClass(@Param("slug") slug: string, @Res() res: Response): Promise<void> {
    if (!CHAMPION_CLASSES.has(slug as ChampionClassSlug)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = this.lol.champClass(slug as ChampionClassSlug);
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  @Get("steam/capsule/:appid/:assetTimestamp.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async steamCapsule(@Param("appid") appid: string, @Res() res: Response): Promise<void> {
    const id = Number.parseInt(appid, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.steam.capsule(id);
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // Native-resolution sibling of `steam/capsule/...` — the 460-wide header for
  // hero-sized tiles (the wishlist profile chip) where the 231-wide capsule
  // upscales. See `steamCapsuleLargeUrl` in steam-image.ts.
  @Get("steam/capsule-large/:appid/:assetTimestamp.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async steamCapsuleLarge(
    @Param("appid") appid: string,
    @Res() res: Response
  ): Promise<void> {
    const id = Number.parseInt(appid, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.steam.capsuleLarge(id);
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  @Get("steam/library-capsule/:appid/:assetTimestamp.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async steamLibraryCapsule(
    @Param("appid") appid: string,
    @Res() res: Response
  ): Promise<void> {
    const id = Number.parseInt(appid, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.steam.libraryCapsule(id);
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // `flip` segment ("flip" | "noflip") bakes a horizontal mirror into the
  // hero bytes when set, so Chrome's view-transition snapshot of the
  // morphing img is already flipped at the pixel level. CSS-only
  // `transform: scaleX(-1)` works for the static DOM but is stripped from
  // VT snapshots — see SteamSubjectAnchorService and the row shell for
  // the rationale, and the consumer at steam-image.ts (`steamLibraryHeroUrl`).
  @Get("steam/hero/:flip/:appid/:assetTimestamp.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async steamHero(
    @Param("appid") appid: string,
    @Param("flip") flip: string,
    @Res() res: Response
  ): Promise<void> {
    const id = Number.parseInt(appid, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.steam.hero(id);
    if (flip === "flip") resolved.params = { ...resolved.params, flop: true };
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // High-resolution sibling of `/steam/hero/...`. Prefers `library_hero_2x.jpg`
  // (Steam's 2x asset) and serves at width 2560 — for full-bleed surfaces
  // like the landing page's Steam subject chapter where the 1280-wide hero
  // visibly upscales at typical viewport widths.
  @Get("steam/hero-large/:flip/:appid/:assetTimestamp.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async steamHeroLarge(
    @Param("appid") appid: string,
    @Param("flip") flip: string,
    @Res() res: Response
  ): Promise<void> {
    const id = Number.parseInt(appid, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.steam.heroLarge(id);
    if (flip === "flip") resolved.params = { ...resolved.params, flop: true };
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // `:schemaVersion` segment exists purely as a browser cache key — the
  // proxy ignores it. Bumping it on the web side (steam-image.ts) forces
  // a re-fetch past any year-cached immutable bytes when the logo pipeline
  // changes (resize params, trim, etc.). See `LOGO_SCHEMA_VERSION` there.
  @Get("steam/logo/:schemaVersion/:appid/:assetTimestamp.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async steamLogo(@Param("appid") appid: string, @Res() res: Response): Promise<void> {
    const id = Number.parseInt(appid, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.steam.logo(id);
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // `:schemaVersion` is a static cache-bust segment — bump it client-side
  // (via `BACKDROP_SCHEMA_VERSION` in steam-image.ts) when the proxy's
  // upstream chain changes preference (e.g. v1 → v2 was the swap from the
  // dim/blue v6b variant to the warmer `page_bg_generated.jpg`). Without
  // this, existing browsers keep serving year-cached v1 bytes from the
  // immutable Cache-Control header.
  // `:flip` ("flip" | "noflip") same as the hero route — bakes a
  // horizontal mirror into the bytes so the route VT crossfade matches
  // the flipped hero (see `steamLibraryHeroUrl` for the rationale).
  @Get("steam/backdrop/:schemaVersion/:flip/:appid/:assetTimestamp.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async steamBackdrop(
    @Param("appid") appid: string,
    @Param("flip") flip: string,
    @Res() res: Response
  ): Promise<void> {
    const id = Number.parseInt(appid, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.steam.backdrop(id);
    if (flip === "flip") resolved.params = { ...resolved.params, flop: true };
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  @Get("steam/achievement/:appid/:apiName/:schemaVersion.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async steamAchievement(
    @Param("appid") appid: string,
    @Param("apiName") apiName: string,
    @Res() res: Response
  ): Promise<void> {
    const id = Number.parseInt(appid, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.resolveOrAnswer(res, () =>
      this.steam.achievement(id, apiName)
    );
    if (!resolved) return;
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  @Get("steam/achievement-gray/:appid/:apiName/:schemaVersion.webp")
  @Header("Content-Type", "image/webp")
  @Header("Cache-Control", IMMUTABLE_YEAR)
  async steamAchievementGray(
    @Param("appid") appid: string,
    @Param("apiName") apiName: string,
    @Res() res: Response
  ): Promise<void> {
    const id = Number.parseInt(appid, 10);
    if (!Number.isFinite(id)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const resolved = await this.resolveOrAnswer(res, () =>
      this.steam.achievementGray(id, apiName)
    );
    if (!resolved) return;
    await this.proxyWebp(resolved.urls, resolved.params, res);
  }

  // Streaming proxy for description-block inline assets: WebM clips and AVIF
  // posters Steam emits in the rendered `about_the_game` HTML. Range-aware
  // because `<video>` scrubbing depends on 206 Partial Content; the route
  // pipes the upstream body straight to the response without buffering, and
  // forwards the upstream `Content-Range` / `Content-Length` headers so the
  // client sees a faithful HTTP response. Cache-Control is set per-route at
  // 7 days because the hash IS the cache key — content-hashed asset paths
  // change when Steam regenerates them, so the upstream `?t=` cache-buster
  // adds nothing here.
  @Get("steam/desc/:appid/extras/:asset")
  @Header("Cache-Control", DESCRIPTION_ASSET_CACHE)
  async steamDescriptionAsset(
    @Param("appid") appid: string,
    @Param("asset") asset: string,
    @Headers("range") range: string | undefined,
    @Res() res: Response
  ): Promise<void> {
    const id = Number.parseInt(appid, 10);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const match = DESCRIPTION_ASSET_RE.exec(asset);
    if (!match) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const ext = match[1];
    if (!ext) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const contentType = DESCRIPTION_CONTENT_TYPES[ext];
    if (!contentType) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const url = `${STEAM_STORE_ASSETS_BASE}/${id}/extras/${asset}`;
    try {
      const result = await streamUpstream(url, range);
      res.status(result.status);
      res.setHeader("Content-Type", contentType);
      res.setHeader("Accept-Ranges", result.acceptRanges ?? "bytes");
      if (result.contentLength) res.setHeader("Content-Length", result.contentLength);
      if (result.contentRange) res.setHeader("Content-Range", result.contentRange);
      await relayBody(url, result.body, res);
    } catch (err) {
      if (err instanceof UpstreamError) {
        this.answerUpstreamFailure(res, err);
        return;
      }
      throw err;
    }
  }

  // Streaming proxy for storefront microtrailer clips. Observed filename
  // shape: `{appid}/{movieid}/{hash}/{ts}/microtrailer.{webm|mp4}` — the ts
  // segment is the publisher's cache-bump epoch. Each path component is
  // alphanumeric (+`_`/`-`) only; the trailing `:asset` segment is held to
  // the literal `microtrailer.{webm|mp4}` form so the route can't be coaxed
  // into proxying arbitrary store assets through this prefix.
  @Get("steam/microtrailer/:appid/:movieid/:hash/:ts/:asset")
  @Header("Cache-Control", MICROTRAILER_CACHE)
  async steamMicrotrailer(
    @Param("appid") appid: string,
    @Param("movieid") movieid: string,
    @Param("hash") hash: string,
    @Param("ts") ts: string,
    @Param("asset") asset: string,
    @Headers("range") range: string | undefined,
    @Res() res: Response
  ): Promise<void> {
    const id = Number.parseInt(appid, 10);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    if (
      !MICROTRAILER_SEGMENT_RE.test(movieid) ||
      !MICROTRAILER_SEGMENT_RE.test(hash) ||
      !MICROTRAILER_SEGMENT_RE.test(ts)
    ) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const assetMatch = MICROTRAILER_ASSET_RE.exec(asset);
    if (!assetMatch) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const ext = assetMatch[1];
    const contentType = ext ? MICROTRAILER_CONTENT_TYPES[ext] : undefined;
    if (!contentType) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const url = `${STEAM_TRAILER_BASE}/${id}/${movieid}/${hash}/${ts}/${asset}`;
    try {
      const result = await streamUpstream(url, range);
      res.status(result.status);
      res.setHeader("Content-Type", contentType);
      res.setHeader("Accept-Ranges", result.acceptRanges ?? "bytes");
      if (result.contentLength) res.setHeader("Content-Length", result.contentLength);
      if (result.contentRange) res.setHeader("Content-Range", result.contentRange);
      await relayBody(url, result.body, res);
    } catch (err) {
      if (err instanceof UpstreamError) {
        this.answerUpstreamFailure(res, err);
        return;
      }
      throw err;
    }
  }

  // Poster frame for the microtrailer — Steam returns it as
  // `{movieid}/movie.{WIDTHxHEIGHT}.{jpg|jpeg|png}`. The leading segment is
  // the trailer's own publisher id (NOT the parent appid), and the filename
  // carries Steam's standard `movie.NxN.jpg` size-derivative naming.
  @Get("steam/microtrailer-poster/:movieid/:asset")
  @Header("Cache-Control", MICROTRAILER_CACHE)
  async steamMicrotrailerPoster(
    @Param("movieid") movieid: string,
    @Param("asset") asset: string,
    @Res() res: Response
  ): Promise<void> {
    if (!MICROTRAILER_SEGMENT_RE.test(movieid)) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const match = MICROTRAILER_POSTER_ASSET_RE.exec(asset);
    if (!match) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const ext = match[1];
    const contentType = ext ? MICROTRAILER_POSTER_CONTENT_TYPES[ext] : undefined;
    if (!contentType) {
      res.status(HttpStatus.BAD_REQUEST).send();
      return;
    }
    const url = `${STEAM_TRAILER_BASE}/${movieid}/${asset}`;
    try {
      const result = await streamUpstream(url);
      res.status(result.status);
      res.setHeader("Content-Type", contentType);
      if (result.contentLength) res.setHeader("Content-Length", result.contentLength);
      await relayBody(url, result.body, res);
    } catch (err) {
      if (err instanceof UpstreamError) {
        this.answerUpstreamFailure(res, err);
        return;
      }
      throw err;
    }
  }

  private async proxyWebp(
    urls: string[],
    params: TranscodeParams,
    res: Response
  ): Promise<void> {
    try {
      const bytes = await fetchUpstreamChain(urls);
      const webp = await transcodeToWebp(bytes, params);
      res.send(webp);
    } catch (err) {
      if (err instanceof UpstreamError) {
        this.answerUpstreamFailure(res, err);
        return;
      }
      throw err;
    }
  }

  // A resolver says "no such row" with `NotFoundException` and a failed
  // manifest fetch with `UpstreamError`, and each gets the answer a failed
  // asset fetch would. Anything else is ours and reaches the exception filter.
  private async resolveOrAnswer<T extends object>(
    res: Response,
    resolve: () => T | Promise<T>
  ): Promise<T | null> {
    try {
      return await resolve();
    } catch (err) {
      if (err instanceof NotFoundException) {
        answerMissing(res);
        return null;
      }
      if (err instanceof UpstreamError) {
        this.answerUpstreamFailure(res, err);
        return null;
      }
      throw err;
    }
  }

  // Nest applies `@Header` before the handler runs, so a failure answered here
  // goes out under the success response's Cache-Control unless it is replaced
  // — `immutable` for a year on the transcoded routes, which nginx honours
  // ahead of its own `proxy_cache_valid` list. One transient blip would then
  // poison the URL in the shared cache and every browser that saw it.
  private answerUpstreamFailure(res: Response, err: UpstreamError): void {
    // Nobody left to answer: it broke off halfway, or the visitor was gone first.
    if (res.headersSent || res.destroyed) {
      if (!isMissingAsset(err)) this.reportUpstreamFailure(err);
      return;
    }
    if (isMissingAsset(err)) {
      answerMissing(res);
      return;
    }
    this.reportUpstreamFailure(err);
    res.setHeader("Cache-Control", "no-store");
    res.status(HttpStatus.BAD_GATEWAY).send();
  }

  // The failure is answered here rather than thrown, so the fallback filter —
  // the api's usual reporting point — never sees it.
  private reportUpstreamFailure(err: UpstreamError): void {
    const host = upstreamHost(err.url);
    const now = Date.now();
    const last = this.lastReportedAt.get(host);
    if (last !== undefined && now - last < UPSTREAM_REPORT_WINDOW_MS) return;
    this.lastReportedAt.set(host, now);
    Sentry.captureException(err, { tags: { upstreamHost: host } });
  }
}

function answerMissing(res: Response): void {
  res.setHeader("Cache-Control", MISSING_ASSET_CACHE);
  res.status(HttpStatus.NOT_FOUND).send();
}
