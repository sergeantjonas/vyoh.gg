// Response of `GET /lol/patches/ranked-emblem-year`: the latest year for which
// the wiki hosts a ranked emblem set.
export interface RankedEmblemYear {
  year: number;
}

// Response of `GET /lol/patches/ddragon-version`: the full DDragon version
// ("16.24.1") that image URLs carry. Null while the api has never reached
// DDragon.
export interface DDragonVersion {
  version: string | null;
}

// Best-effort classification derived from the wiki prose direction; see
// `apps/api/src/lol/patch-parser.ts`. Null when the line had no direction
// word the parser could read (mostly bug-fix prose).
export type ChampionPatchChangeKind =
  | "buff"
  | "nerf"
  | "adjustment"
  | "new_effect"
  | "removed";

export interface ChampionPatchChangeLine {
  // Wiki ability name verbatim (e.g. "Cunning Sweep", "Passive"), "Base" for
  // base-stat blocks, or null when the parser saw a change line before any
  // ability anchor (shouldn't happen in well-formed pages but stays nullable
  // to mirror the schema).
  ability: string | null;
  // Ability slot derived from CDragon at sync time: "Q" | "W" | "E" | "R" |
  // "Passive". Null for base-stat rows, items, runes, or when the CDragon
  // lookup failed (ability name falls back to verbatim wiki name).
  slot: string | null;
  // Index inside (championId, slot) — matches the lazy `LolChampionAbility`
  // composite key. Resolved at read time by joining (subject, slot, ability)
  // against the ability table. Null for base-stat rows or when the lookup
  // missed (no ability table coverage yet, ability name drift). Web composes
  // the proxy URL via `abilityIconUrl(championId, slot, abilityIndex, patch)`.
  abilityIndex: number | null;
  changeText: string;
  changeType: ChampionPatchChangeKind | null;
}

export interface ChampionPatchChangeGroup {
  // Wiki champion name (e.g. "Ahri", "Lee Sin", "Wukong"). Web callers must
  // resolve their Riot-internal aliases (e.g. "MonkeyKing") to wiki display
  // names before querying — see `useChampionName` on the web side.
  champion: string;
  // Riot `championKey` (LolChampion.id), resolved by joining `champion` to
  // `LolChampion.name` at read time. Null when the champion isn't in our
  // static sync yet (newly-released champion before the next nightly cron).
  // Required to compose the ability-icon proxy URL.
  championId: number | null;
  // Riot alias (`LolChampion.alias`, e.g. "MonkeyKing"), resolved in the same
  // join. The image proxy keys on it, and carrying it here lets the first
  // render — the server one included — name the right icon rather than wait
  // for the web's champion map to reverse the display name. Null on the same
  // terms as `championId`.
  championAlias: string | null;
  changes: ChampionPatchChangeLine[];
}

// PN4: items and runes share an identical shape — no ability layer, just a
// flat list of changes per subject. Splitting them by name (rather than
// reusing `ChampionPatchChangeGroup`) keeps the API surface explicit and
// makes it harder to feed item rows into the champion-keyed personalization
// path by mistake.
export interface PatchEntryChangeLine {
  changeText: string;
  changeType: ChampionPatchChangeKind | null;
}

export interface PatchEntryChangeGroup {
  // Wiki item or rune name verbatim (e.g. "Lich Bane", "Deathfire Touch").
  name: string;
  // `LolItem.id` / `LolPerk.id` resolved at read time. Null when the
  // entity isn't in our static sync (removed item, new perk pre-DDragon
  // refresh). Web composes the proxy URL via
  // `itemIconUrl(entityId, patch)` / `runeIconUrl(entityId, patch)`.
  entityId: number | null;
  changes: PatchEntryChangeLine[];
}

// Response shape for the PN2 profile heads-up endpoint
// (`/lol/patches/current/changes?champion=…`). Champion-only by design —
// the heads-up surface only personalizes against the user's played champions.
export interface CurrentPatchChangesResponse {
  // null when the DB has no patches synced yet (fresh install pre-cron).
  patchVersion: string | null;
  changes: ChampionPatchChangeGroup[];
}

// PN4 response shape for the patches-tab endpoint
// (`/lol/patches/:version/changes`). Returns the full slate for the
// requested patch, partitioned by section. `patchVersion` is null when the
// requested version isn't in the DB (treat as "unknown patch" on the client).
export interface PatchChangesResponse {
  patchVersion: string | null;
  champions: ChampionPatchChangeGroup[];
  items: PatchEntryChangeGroup[];
  runes: PatchEntryChangeGroup[];
}

// One row per synced patch; powers the PN3 patch-selector dropdown.
// Dates arrive as ISO strings over the wire (Prisma `DateTime` → JSON).
export interface PatchListEntry {
  version: string;
  patchDate: string | null;
  fetchedAt: string;
}
