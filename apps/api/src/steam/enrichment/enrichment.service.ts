import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  SteamGameRating,
  SteamGameTrailer,
  SteamReviewSummary,
  SteamScreenshotEntry,
} from '@vyoh/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { SteamClientService } from '../client/steam-client.service';
import type {
  SteamStoreItemFullRaw,
  SteamStoreItemGameRatingRaw,
  SteamStoreItemReviewSummaryRaw,
  SteamStoreItemTrailerHighlightRaw,
} from '../client/types';
import { SteamGridDbService } from './griddb.service';
import { SteamPicsService } from './pics.service';
import { SteamSubjectAnchorService } from './subject-anchor.service';

// Steam's IStoreBrowseService accepts many ids per call. Empirical batch size
// of 50 keeps the input_json payload well under any documented URL ceiling
// while still cutting per-app overhead for a ~200-game library down to a
// handful of calls.
const ENRICHMENT_BATCH_SIZE = 50;

// Cap on community tag ids stored per app. Steam exposes 20+; the top weights
// carry the genre-equivalent signal and keep the Int[] column queryable.
const MAX_TAG_IDS = 20;

export interface EnrichmentUpsert {
  appid: number;
  assetUrlFormat: string | null;
  assetTimestamp: bigint | null;
  libraryCapsulePath: string | null;
  libraryCapsule2xPath: string | null;
  libraryHeroPath: string | null;
  libraryHero2xPath: string | null;
  headerPath: string | null;
  heroCapsulePath: string | null;
  // PICS-sourced wordmark hash; IStoreBrowseService doesn't expose this.
  // Merged in by the enricher via SteamPicsService. Null when PICS returns no
  // logo entry for the app (older titles where unhashed legacy is the only
  // path); frontend falls back to that.
  logoPath: string | null;
  appType: number | null;
  releaseDate: Date | null;
  // `release.is_coming_soon` — Steam's own unreleased verdict, persisted rather
  // than derived from `releaseDate`. A pre-purchased title can be coming-soon
  // with no date at all (TBA pre-order), and Steam keeps the flag raised for a
  // window past the target date until its launch sweep flips it, so
  // `releaseDate > today` is wrong in both directions.
  comingSoon: boolean | null;
  isFree: boolean | null;
  tagIds: number[];
  featureCategoryIds: number[];
  shortDescription: string | null;
  steamDeckCompat: number | null;
  platformWindows: boolean | null;
  platformMac: boolean | null;
  platformLinux: boolean | null;
  platformVr: boolean | null;
  reviewSummary: SteamReviewSummary | null;
  gameRating: SteamGameRating | null;
  publisherNames: string[];
  developerNames: string[];
  franchiseNames: string[];
  fullDescriptionBbcode: string | null;
  screenshotsAllAges: SteamScreenshotEntry[];
  screenshotsMature: SteamScreenshotEntry[];
  microtrailerWebm: string | null;
  microtrailerMp4: string | null;
  microtrailerPoster: string | null;
  microtrailerName: string | null;
  // Full projected trailer payload covering every highlight (not just [0]).
  // Null when the upstream returned no trailers block at all; an empty
  // array means the block was present but every highlight filtered out
  // (no microtrailer + no adaptive variants — rare).
  trailers: SteamGameTrailer[] | null;
}

// Pure-function projection of the raw Steam shape into a row-shaped upsert.
// Split out for testability and to keep the I/O wrapper a thin shell over
// fetch + upsert. Returns null when the upstream item didn't resolve
// (`success !== 1`) — caller should skip rather than persist garbage.
// `logoPath` is merged in separately (PICS), not derived from `raw`.
export function projectEnrichment(
  raw: SteamStoreItemFullRaw,
  logoPath: string | null = null,
): EnrichmentUpsert | null {
  if (raw.success !== 1) return null;

  const assets = raw.assets;
  const release = raw.release;
  const categories = raw.categories;

  // `asset_url_format` is shaped like `"steam/apps/{appid}/${FILENAME}?t=1776125684"`.
  // The `?t=` epoch is Steam's cache-buster — when publishers refresh art,
  // this moves and per-asset path hashes change in lockstep. Storing it
  // lets the refresh poller pick "art updated" vs "metadata unchanged"
  // without diffing every per-asset field.
  let assetTimestamp: bigint | null = null;
  if (assets?.asset_url_format) {
    const match = assets.asset_url_format.match(/\?t=(\d+)/);
    if (match?.[1]) {
      const parsed = BigInt(match[1]);
      assetTimestamp = parsed;
    }
  }

  const releaseDate =
    release?.steam_release_date && release.steam_release_date > 0
      ? new Date(release.steam_release_date * 1000)
      : null;

  return {
    appid: raw.appid,
    assetUrlFormat: assets?.asset_url_format ?? null,
    assetTimestamp,
    libraryCapsulePath: assets?.library_capsule ?? null,
    libraryCapsule2xPath: assets?.library_capsule_2x ?? null,
    libraryHeroPath: assets?.library_hero ?? null,
    libraryHero2xPath: assets?.library_hero_2x ?? null,
    headerPath: assets?.header ?? null,
    heroCapsulePath: assets?.hero_capsule ?? null,
    logoPath,
    appType: raw.type ?? null,
    releaseDate,
    comingSoon: release?.is_coming_soon ?? null,
    isFree: raw.is_free ?? null,
    tagIds: (raw.tagids ?? []).slice(0, MAX_TAG_IDS),
    featureCategoryIds: categories?.feature_categoryids ?? [],
    shortDescription: raw.basic_info?.short_description ?? null,
    steamDeckCompat: raw.platforms?.steam_deck_compat_category ?? null,
    platformWindows: raw.platforms?.windows ?? null,
    platformMac: raw.platforms?.mac ?? null,
    platformLinux: raw.platforms?.linux ?? null,
    // `vr_support` is an object whose keys are mode flags (vr_native,
    // controller_grip_motion, etc.). Any key = some VR support; an empty
    // object = explicitly no VR; missing = unknown (null).
    platformVr:
      raw.platforms?.vr_support !== undefined
        ? Object.keys(raw.platforms.vr_support).length > 0
        : null,
    reviewSummary: mapReviewSummary(raw.reviews?.summary_filtered),
    gameRating: mapGameRating(raw.game_rating),
    publisherNames: mapEntityNames(raw.basic_info?.publishers),
    developerNames: mapEntityNames(raw.basic_info?.developers),
    franchiseNames: mapEntityNames(raw.basic_info?.franchises),
    fullDescriptionBbcode: raw.full_description_bbcode ?? null,
    screenshotsAllAges: mapScreenshots(raw.screenshots?.all_ages_screenshots),
    screenshotsMature: mapScreenshots(raw.screenshots?.mature_content_screenshots),
    ...mapMicrotrailer(raw.trailers?.highlights?.[0]),
    trailers: mapTrailers(raw.trailers?.highlights),
  };
}

// Pick the first highlight's webm + mp4 sources plus poster and name. Steam's
// `highlights[]` is ordered with the launch trailer at `[0]` in the bulk
// response; lower-priority trailers stay unused per the arc note. Returns
// four nulls when the block is absent so the row shape stays consistent.
function mapMicrotrailer(
  highlight:
    | {
        microtrailer?: { filename?: string; type?: string }[];
        screenshot_medium?: string;
        trailer_name?: string;
      }
    | undefined,
): {
  microtrailerWebm: string | null;
  microtrailerMp4: string | null;
  microtrailerPoster: string | null;
  microtrailerName: string | null;
} {
  const sources = highlight?.microtrailer ?? [];
  let webm: string | null = null;
  let mp4: string | null = null;
  for (const source of sources) {
    const filename = source.filename?.trim();
    if (!filename) continue;
    if (webm === null && source.type === 'video/webm') webm = filename;
    else if (mp4 === null && source.type === 'video/mp4') mp4 = filename;
  }
  const poster = highlight?.screenshot_medium?.trim();
  const name = highlight?.trailer_name?.trim();
  return {
    microtrailerWebm: webm,
    microtrailerMp4: mp4,
    microtrailerPoster: poster ? poster : null,
    microtrailerName: name ? name : null,
  };
}

// Project every `trailers.highlights[]` entry into the flat
// `SteamGameTrailer` shape. Returns null when the upstream omitted the
// whole `trailers` block (vs `[]` which means the block was present but
// every highlight was skip-worthy — currently no skip rule fires, but
// keeping the distinction means a future "no playable variants" filter can
// add one without changing the column nullability).
//
// One highlight per output entry — no further normalisation. Microtrailer
// codecs are picked the same way as `mapMicrotrailer` so the per-row flat
// columns and the per-entry trailers array stay byte-identical at index 0.
function mapTrailers(
  highlights: SteamStoreItemTrailerHighlightRaw[] | undefined,
): SteamGameTrailer[] | null {
  if (!highlights) return null;
  return highlights.map((h) => {
    const sources = h.microtrailer ?? [];
    let webm: string | null = null;
    let mp4: string | null = null;
    for (const source of sources) {
      const filename = source.filename?.trim();
      if (!filename) continue;
      if (webm === null && source.type === 'video/webm') webm = filename;
      else if (mp4 === null && source.type === 'video/mp4') mp4 = filename;
    }
    const adaptive: SteamGameTrailer['adaptiveTrailers'] = [];
    for (const a of h.adaptive_trailers ?? []) {
      const cdnPath = a.cdn_path?.trim();
      const encoding = a.encoding?.trim();
      if (!cdnPath || !encoding) continue;
      adaptive.push({ cdnPath, encoding });
    }
    const trailerName = h.trailer_name?.trim();
    const screenshotMedium = h.screenshot_medium?.trim();
    const screenshotFull = h.screenshot_full?.trim();
    return {
      trailerName: trailerName ? trailerName : null,
      trailerCategory: h.trailer_category ?? null,
      allAges: h.all_ages ?? null,
      microtrailerWebm: webm,
      microtrailerMp4: mp4,
      screenshotMedium: screenshotMedium ? screenshotMedium : null,
      screenshotFull: screenshotFull ? screenshotFull : null,
      adaptiveTrailers: adaptive,
    };
  });
}

// Drop entries that don't carry both `filename` and `ordinal` — the URL
// helpers assume non-empty filename and the renderer keys on ordinal, so a
// half-populated entry would surface as a broken thumbnail. Persisting only
// well-formed entries keeps the read path branchless.
function mapScreenshots(
  raw: { filename?: string; ordinal?: number }[] | undefined,
): SteamScreenshotEntry[] {
  if (!raw) return [];
  const out: SteamScreenshotEntry[] = [];
  for (const entry of raw) {
    const filename = entry.filename?.trim();
    const ordinal = entry.ordinal;
    if (!filename || ordinal === undefined) continue;
    out.push({ filename, ordinal });
  }
  return out;
}

// Flatten `[{name, creator_clan_account_id}]` to `["Name", …]` and drop
// entries with missing / empty / whitespace-only names. Steam occasionally
// returns an entity object with no `name` (creator-id-only); persisting it
// would add empty strings to the filterable column.
function mapEntityNames(raw: { name?: string }[] | undefined): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const entry of raw) {
    const name = entry.name?.trim();
    if (name) out.push(name);
  }
  return out;
}

function mapGameRating(
  raw: SteamStoreItemGameRatingRaw | null | undefined,
): SteamGameRating | null {
  // Upstream returns explicit `null` for AO-rated games that skip ESRB
  // submission, or `undefined` when the include flag wasn't honoured. Both
  // map to "no badge" — null is editorial, not a maturity signal.
  //
  // Empty-string `type` / `rating` also count as missing: some titles come
  // back with the body name set but no actual rating value (or vice versa),
  // which would render as just "ESRB" with nothing next to it. Treat the
  // whole block as missing rather than persisting a half-filled badge.
  if (!raw) return null;
  if (!raw.type || !raw.rating) return null;
  return {
    type: raw.type,
    rating: raw.rating,
    descriptors: raw.descriptors ?? [],
    requiredAge: raw.required_age ?? 0,
    useAgeGate: raw.use_age_gate ?? false,
    imageUrl: raw.image_url ?? null,
  };
}

function mapReviewSummary(
  raw: SteamStoreItemReviewSummaryRaw | undefined,
): SteamReviewSummary | null {
  if (
    !raw ||
    raw.review_count === undefined ||
    raw.percent_positive === undefined ||
    raw.review_score === undefined ||
    raw.review_score_label === undefined
  ) {
    // Steam returns a partial block for titles with too few reviews to score
    // (new releases below the threshold). Skip the row rather than persisting
    // a half-filled summary that the chip would have to special-case.
    return null;
  }
  return {
    reviewCount: raw.review_count,
    percentPositive: raw.percent_positive,
    reviewScore: raw.review_score,
    reviewScoreLabel: raw.review_score_label,
  };
}

@Injectable()
export class SteamEnrichmentService {
  private readonly logger = new Logger(SteamEnrichmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: SteamClientService,
    private readonly pics: SteamPicsService,
    private readonly anchors: SteamSubjectAnchorService,
    private readonly sgdb: SteamGridDbService,
  ) {}

  // Fetches IStoreBrowseService/GetItems for the supplied appids in batches
  // and upserts each into SteamGameEnrichment. Silently skips ids that the
  // upstream doesn't resolve (delisted / region-blocked / hidden) so a single
  // bad id doesn't abort the rest of the batch. Returns the count of rows
  // actually persisted, for the caller's log line.
  //
  // PICS is queried once per call (single anonymous logon, all appids in one
  // getProductInfo) and merged in by appid. A PICS failure is non-fatal:
  // logged and the GetItems-derived enrichment still lands with logoPath null.
  async enrichApps(appids: number[]): Promise<number> {
    if (appids.length === 0) return 0;
    const start = Date.now();
    let written = 0;
    let skipped = 0;

    const logoByAppid = await this.fetchLogoMap(appids);

    for (let i = 0; i < appids.length; i += ENRICHMENT_BATCH_SIZE) {
      const batch = appids.slice(i, i + ENRICHMENT_BATCH_SIZE);
      const items = await this.client.getStoreItemsFull(batch);

      for (const raw of items) {
        const row = projectEnrichment(raw, logoByAppid.get(raw.appid) ?? null);
        if (row === null) {
          skipped += 1;
          continue;
        }
        // Prisma's Json column input rejects bare `null` — it needs the
        // sentinel `Prisma.JsonNull` to disambiguate "DB NULL" from
        // "JSON literal null" on the wire. The typed `SteamReviewSummary`
        // shape has to be widened to `InputJsonValue` for the same reason
        // (Prisma's InputJsonObject requires an index signature; lifting
        // that contract upstream would let any string flow into a typed field).
        const data = {
          ...row,
          enrichedAt: new Date(),
          reviewSummary: (row.reviewSummary ?? Prisma.JsonNull) as unknown as
            | Prisma.InputJsonValue
            | typeof Prisma.JsonNull,
          gameRating: (row.gameRating ?? Prisma.JsonNull) as unknown as
            | Prisma.InputJsonValue
            | typeof Prisma.JsonNull,
          // Screenshot columns are NOT NULL with default `[]`, so the
          // sentinel isn't strictly required; the cast widens the typed
          // array shape to InputJsonValue without the index-signature
          // contract InputJsonObject demands.
          screenshotsAllAges: row.screenshotsAllAges as unknown as Prisma.InputJsonValue,
          screenshotsMature: row.screenshotsMature as unknown as Prisma.InputJsonValue,
          // `trailers` IS nullable (no DB-side default), so the JsonNull
          // sentinel disambiguates "missing trailers block on upstream"
          // (DB NULL) from a literal JSON `null` value. The array shape
          // gets the same widening cast as the screenshots above.
          trailers: (row.trailers ?? Prisma.JsonNull) as unknown as
            | Prisma.InputJsonValue
            | typeof Prisma.JsonNull,
        };
        await this.prisma.steamGameEnrichment.upsert({
          where: { appid: row.appid },
          create: data,
          update: data,
        });
        written += 1;
      }
    }

    const duration = Date.now() - start;
    this.logger.log(
      `enriched ${written}/${appids.length} apps (skipped=${skipped}) in ${duration}ms`,
    );

    // Saliency anchors run after the upserts so new rows can be picked up
    // by the anchor service's `subjectXPercent IS NULL` filter without
    // needing a second cycle. Failure is non-fatal — anchors fall back to
    // 50/50 at render time, which renders as a centered crop.
    try {
      await this.anchors.computeMissingAnchors(appids);
    } catch (err) {
      this.logger.warn(`subject-anchor pass failed: ${describeError(err)}`);
    }

    // SteamGridDb fallback for publishers that didn't ship a 2x hero asset.
    // Same shape as the anchor pass: post-upsert, non-fatal, only touches
    // rows the main enrichment couldn't resolve (`libraryHero2xPath IS NULL`).
    // Bounded cooldown inside the service prevents a mid-cycle re-run from
    // re-spamming SGDB for the same null-hero set.
    try {
      await this.sgdb.backfillMissingHeroes(appids);
    } catch (err) {
      this.logger.warn(`SteamGridDb backfill pass failed: ${describeError(err)}`);
    }

    return written;
  }

  private async fetchLogoMap(appids: number[]): Promise<Map<number, string>> {
    const map = new Map<number, string>();
    try {
      const assets = await this.pics.getLogoAssets(appids);
      for (const asset of assets) {
        if (asset.logoPath) map.set(asset.appid, asset.logoPath);
      }
      this.logger.log(`PICS resolved ${map.size}/${appids.length} logo hashes`);
    } catch (err) {
      this.logger.warn(
        `PICS logo fetch failed, continuing with logoPath=null: ${describeError(err)}`,
      );
    }
    return map;
  }
}

function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
