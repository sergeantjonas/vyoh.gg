# Command palette (⌘K) — expansion plan

**Status:** Shipped. Phases A (nav chip), B (match search), C1–C3 (parser + chips), D1 (champion mode), E (recents persistence) landed 2026-05-18. Phase F (`/patches` navigation grammar) shipped 2026-05-23. Phase G (Steam `dev:` / `pub:` / `franchise:` grammar) shipped 2026-05-25. Phase H (Steam `wishlist` navigation + name-search grammar) shipped 2026-06-12. Phase I (`/share` action verb for the flagship recap cards) shipped 2026-08-10. D2 (cross-account scope) shipped 2026-05-18 as a companion-row pattern but was **superseded 2026-05-28 by the chord + hint pattern** in [command-palette-reorg.md](../archive/command-palette-reorg.md) F1–F4; D2's original implementation is no longer in the tree. One open design question (first-visit nudge) remains under "Open questions" below — no other queued chunks. Promoted from [vnext-ideas.md](./vnext-ideas.md) stub on 2026-05-17. `/hunt` (Steam games nearest 100% achievements, fetch-on-verb rather than cache-read) shipped 2026-09-05 — see [achievement-completion-planner.md](../steam/achievement-completion-planner.md).

## Current state (Phases A+B shipped 2026-05-18)

[apps/web/src/components/command-palette-context.tsx](../../../apps/web/src/components/command-palette-context.tsx) — `CommandPaletteProvider` + `useCommandPalette()` hook, exposing `{ open, setOpen }`. Wrapped around the app in [\_\_root.tsx](../../../apps/web/src/routes/__root.tsx) (A1).

[apps/web/src/components/command-palette.tsx](../../../apps/web/src/components/command-palette.tsx) — slim eager shell; reads context via `useCommandPalette()`, owns the `⌘K` / `Ctrl+K` keyboard listener, gates render on `hasOpened`, lazy-imports the dialog body (A1).

[apps/web/src/components/command-palette-dialog.tsx](../../../apps/web/src/components/command-palette-dialog.tsx) — dialog body with four groups:

- **Pages** — Home, LoL, Steam.
- **Accounts** — every `me.data.lol` Riot ID (gameName#tagLine).
- **Current account** — Profile / Matches / Trends / Champions, only when path matches `/lol/<slug>`.
- **Matches** — champion + win/loss filter over the cached matches query when an account is active; cache-miss state renders a "Load matches" affordance (B).

[apps/web/src/components/nav.tsx](../../../apps/web/src/components/nav.tsx) — `⌘K` / `Ctrl K` chip (`sm:` and up) and mobile search-glyph icon button, both calling `useCommandPalette().setOpen(true)` (A2).

## Goals (in priority order)

1. **Make the shortcut discoverable from the chrome**, not from the dialog itself.
2. **Make it the primary surface for filtering long match/champion lists** — the explicit handoff recorded in [project-history.md:93](../project-history.md#L93) and [vnext-ideas.md:235](./vnext-ideas.md#L235) when the sticky-controls bar was reverted.
3. **Find-anything inside the loaded match cache** — by champion, win/loss, queue, role, KDA threshold, patch, date range, duo.
4. **Keep the eager shell slim.** The 7.75 kB lazy split documented in [docs/case-studies/frontend-perf.md:94-125](../../case-studies/frontend-perf.md#L94-L125) is a feature; new scope must not migrate code into the eager shell.

## Phased plan

Each chunk below is independently committable and fits one context window. Phases group related chunks; the chunk is the unit of work.

**Commit-boundary chunks:**

1. ~~**A1 — Provider lift.**~~ ✅ shipped 2026-05-18
2. ~~**A2 — Nav chip.**~~ ✅ shipped 2026-05-18
3. ~~**B — Match search mode.**~~ ✅ shipped 2026-05-18
4. ~~**C1 — Parser foundation.**~~ ✅ shipped 2026-05-18 — `parseMatchQuery` in [packages/shared/src/lol/match-query.ts](../../../packages/shared/src/lol/match-query.ts) with `with:`, `vs:`, `wins`, `losses` + 20 unit tests. No UI changes.
5. ~~**C2 — Full verb set.**~~ ✅ shipped 2026-05-18 — parser extended with `queue:`, `role:`, `patch:`, `since:`/`until:`, `kda>`/`kda<`, `duo:` (multi-occurrence verbs union as arrays; `since`/`until`/`kda` are last-wins); `since`/`until` accept `Nh`/`Nd`/`Nw` relative offsets or ISO dates. `matchesQuery(match, parsed)` in [apps/web/src/components/command-palette-matcher.ts](../../../apps/web/src/components/command-palette-matcher.ts) wires structured filtering into the dialog; cmdk's auto-filter switched off via `shouldFilter={false}` and groups filter manually. `duo:` parses for grammar completeness but the matcher no-ops it until duo data is plumbed into the palette.
6. ~~**C3 — Parsed chips UI.**~~ ✅ shipped 2026-05-18 — chip row renders between input and results when any verb is parsed. Pure chip-builder + token-remover in [apps/web/src/components/command-palette-chips.ts](../../../apps/web/src/components/command-palette-chips.ts) (16 unit tests). Click-to-remove drops the exact token for union verbs (`with:`/`vs:`/`queue:`/…); for last-wins verbs (`since:`/`until:`/`kda><`) it drops all occurrences of the prefix so shadowed values don't silently re-activate.
7. ~~**D1 — Champion mode.**~~ ✅ shipped 2026-05-18 — `useChampions()` data filtered by freeText against name + alias, sorted by display name, top 6 results rendered as a "Champions" group between Current account and Matches. Gated on active `currentSlug`, non-empty freeText, and no structured verbs in play. Navigates to `/lol/<slug>/champions/<alias>` (matches the route param shape used by [champion-table.tsx](../../../apps/web/src/lol/champions/champion-table.tsx)).
8. ~~**D2 — Cross-account scope.**~~ ✅ shipped 2026-05-18 — each matched account in the Accounts group renders a "Search matches in <gameName>#<tagLine>" companion item that navigates to `/lol/<slug>/matches` via a new `goAndKeepOpen(path)` helper. The palette stays open across the navigation, the input is cleared, and the next render picks up the new `currentSlug` so the Matches group loads the scoped account's cache. Works from any pathname, not just `/` or `/steam` — useful for switching scope from another account too.
9. ~~**E — Recents.**~~ ✅ shipped 2026-05-18 — last 5 selections persisted in `localStorage` under `vyoh:palette-recents:<scope>`; scope derived from pathname: `lol:<slug>` per LoL account, plain `lol` / `steam` per top-level stream, `global` otherwise. Recent group renders at the top when input is empty. Dedup by path keeps the most-recent entry on top. Pure module: [command-palette-recents.ts](../../../apps/web/src/components/command-palette-recents.ts) + 11 unit tests + 3 dialog integration tests.
10. ~~**F — Navigation verb grammar (`/patches`).**~~ ✅ shipped 2026-05-23 — new `parsePaletteVerb` parser in [packages/shared/src/command-palette/parse-palette-verb.ts](../../../packages/shared/src/command-palette/parse-palette-verb.ts) is a separate grammar from `parseMatchQuery` (navigation, not match-filtering). Recognises `/patches`, `/patches <version>` (MAJOR.MINOR[.PATCH]), and `@<slug>`. Returns a discriminated `PaletteVerb` so future global LoL surfaces (champion DB, item meta) add a `kind` instead of forking the parser. New "Global LoL" `CommandGroup` in the dialog with a Patches entry; `?as=` falls back to the first `useMe().data.lol` account when omitted (mirrors the nav-dropdown default from the Chunk 2 LoL split). Verb destinations collapse all other groups so the palette reads as a single routed result. Originated in [docs/working-notes/lol/patches-as-global-surface.md](../lol/patches-as-global-surface.md) — Chunk 4 there.
11. ~~**H — Steam wishlist navigation + name-search grammar.**~~ ✅ shipped 2026-06-12 — new `parseWishlistQuery` parser in [packages/shared/src/steam/wishlist-query.ts](../../../packages/shared/src/steam/wishlist-query.ts), a separate grammar (head keyword `wishlist`) parallel to `parsePaletteVerb` / `parseSteamLibraryQuery`. `wishlist upcoming` / `wishlist all` route to `/steam/wishlist?tab=…` (pure navigation, works from any scope, like `/patches`); bare `wishlist` offers both tab destinations; `wishlist <name>` finds a wishlisted game by substring and deep-links to `?tab=all&appid=<id>` (the All view owns the row scroll+highlight). Name search reads the viewer-scoped wishlist query cache directly per the cache-hit-before-fetch invariant — cold cache degrades to no results, no Load affordance. The verb folds into `showVerbDestinationsOnly` (collapses the other groups); `showGlobalLol` was re-scoped to `paletteVerb` so the Patches entry doesn't leak into wishlist mode. 6 parser unit tests + 6 dialog integration tests. Closes the chunk-2/chunk-6 deferral in [steam/wishlist-upcoming.md](../steam/wishlist-upcoming.md). **Amended 2026-08-11** when the tabs became routes — `target` replaces `tab`, `upcoming` gained its own head keyword, both pre-split phrasings still resolve; see the Phase H section.
12. ~~**I — Action verb grammar (`/share`).**~~ ✅ shipped 2026-08-10 — the palette's first non-navigation verb: `parsePaletteVerb` gains a `share` kind (`/share`, `/share champion|conclusion`; last-wins, unknown tokens ignored), and a new "Share" `CommandGroup` hands the selected flagship recap chapter's OG card to the share ladder in [apps/web/src/home/recap/share-chapter-card.ts](../../../apps/web/src/home/recap/share-chapter-card.ts) (Web Share with file → clipboard image → download — extracted from `ChapterShareButton` so the palette and the chapter mastheads run one implementation). Selection closes the palette and skips recents (a share isn't a destination); the outcome surfaces in OS chrome. `showGlobalLol` re-scoped from `paletteVerb !== null` to `paletteVerb?.kind === "patches"` — the second `PaletteVerb` kind would otherwise leak the Patches entry into `/share` mode. 5 parser unit tests + 5 dialog integration tests. Closes chunk 5 in [season-artwork-share.md](season-artwork-share.md).

### Phase A — Discoverability affordance (small) ✅ shipped 2026-05-18

Add a visible trigger so users learn the shortcut exists. Two commits: **A1** (provider refactor) before **A2** (chip consumer).

- Render a `⌘K` / `Ctrl K` chip in [components/nav.tsx](../../../apps/web/src/components/nav.tsx), right-aligned (after the page links, before the right edge). Clicking opens the palette.
- Style the chip to match the existing `<CommandShortcut>` rendering in [command-palette-dialog.tsx:99-103](../../../apps/web/src/components/command-palette-dialog.tsx#L99-L103) — `rounded border bg-muted/50 px-1.5 py-0.5` — so the chrome teaches the dialog's own visual language.
- Platform-aware label: `⌘K` on macOS (`/Mac/i.test(navigator.platform)`), `Ctrl K` elsewhere. Read after hydration, in [shortcut-label.tsx](../../../apps/web/src/components/shortcut-label.tsx): the server render does not know the platform and serves `Ctrl K`.
- Wrap in a Radix `TooltipPrimitive` ("Open command palette") per the project's tooltip convention — never native `title=`.
- `aria-label="Open command palette"` on the button; visible label is the keys themselves, which doubles as both affordance and instruction.
- **Architecture (A1):** the chip needs to dispatch `setOpen(true)` into state that currently lives inside `<CommandPalette />`. Lift it into a `CommandPaletteProvider` context exposed via `useCommandPalette()`. The shell still owns the keyboard listener and the lazy boundary; the provider just exposes `{ open, setOpen }` so the nav chip — and any future surface ("Filter from here", deep-link buttons) — can open it without import cycles. Land A1 with no new consumers so the refactor is reviewable on its own.
- **Mobile fallback** (no keyboard, no hover): the chip is the only entry point. Render the keys label on `sm:` and up; below `sm`, render a search-glyph icon button (`Search` from lucide) with the same aria-label and tooltip. The dialog itself already works on touch — `CommandInput` autofocuses, virtual keyboard slides over the modal.

Files: `nav.tsx`, `command-palette.tsx` (extract provider), `__root.tsx` (wrap with provider). Roughly 3-4 files across A1+A2.

### Phase B — Match search mode (medium) ✅ shipped 2026-05-18

Make "find a match by what happened in it" a real palette mode. Single chunk **B**.

- Trigger: when the user types into the palette and there's a current account slug, surface a **Matches** group below Pages/Accounts/Current account.
- **Data source:** read from the existing TanStack Query cache — the matches list query is already populated on Profile/Matches/Trends visits. Do not fire a new fetch on palette open.
- **Cache-miss behavior — decided 2026-05-18:** render a "Match history not loaded yet" empty state in the Matches group with a "Load matches" `CommandItem` that fires the same prefetch the Matches route uses. User stays in the palette; the group populates once data arrives. Auto-prefetch on open is ruled out — it blurs data ownership and violates the "cache hit before fetch" architecture note.
- **Per-match item:** champion icon + win/loss pip + KDA + queue + role + relative time. Selecting navigates to `/lol/<slug>/matches/<matchId>`.
- **Default ranking:** most recent first, but boost matches whose champion name fuzzy-matches the input.
- **Filterable axes (Phase B baseline = champion + win/loss):** champion name (substring + Riot's lowercase-no-spaces variants), `wins` / `losses` keyword.
- The remaining axes (queue / role / KDA threshold / patch / date / duo) ship in Phase C as typed grammar to avoid an exploding flat result set in B.

### Phase C — Typed verb grammar (medium)

Promote freeform input to a small structured grammar. Three chunks: **C1** (parser + minimal verbs), **C2** (remaining verbs + wiring), **C3** (chips UI).

| Verb | Example | Meaning |
|---|---|---|
| `with:` | `with:nidalee` | Matches I played as Nidalee |
| `vs:` | `vs:khazix` | Matches where the lane opponent was Kha'Zix (uses `MatchSummary.laneOpponent.championName`) |
| `queue:` | `queue:soloq` / `queue:flex` / `queue:aram` | Filter by queue |
| `role:` | `role:jungle` | Filter by `MatchSummary.teamPosition` |
| `patch:` | `patch:14.20` | Reuses [lol/_shared/patch-version.ts](../../../apps/web/src/lol/_shared/patch-version.ts) `truncatePatch` |
| `since:` / `until:` | `since:7d` | Relative or ISO date bounds |
| `kda>` / `kda<` | `kda>4` | Threshold filter |
| `duo:` | `duo:tagline#EUW` | Matches played with this duo (Phase 4 duo data already exists) |
| `wins` / `losses` | bare keyword | Shorthand (no colon) |

Verbs compose: `with:nidalee wins kda>3 since:14d`. Show parsed chips in the input row so the user sees how the query was interpreted (and can click-remove individual chips).

**Chunk split:**
- ~~**C1**~~ ✅ shipped 2026-05-18. `parseMatchQuery(input)` in `@vyoh/shared` returns `{ withChampions, vsChampions, outcome, freeText }`; outcome resolves last-keyword-wins on conflict; empty verb values are ignored; freeText is lowercased and whitespace-normalised. No UI consumer yet — B's Matches group keeps its current free-text behavior until C2 lands.
- ~~**C2**~~ ✅ shipped 2026-05-18 — see commit-boundary chunk above.
- ~~**C3**~~ ✅ shipped 2026-05-18 — see commit-boundary chunk above.

**Implementation note:** parse incrementally on each keystroke; keep the parser pure and unit-tested in `packages/shared` so the same grammar can later power a URL-state encoding (`/matches?q=with:nidalee+wins`).

### Phase D — Global account + champion search (small-medium)

Two independent chunks; ship in either order:

- ~~**D1 — Champion mode**~~ ✅ shipped 2026-05-18 — typed champion name surfaces a Champions group above Matches, navigates to `/lol/<slug>/champions/<alias>`. Source: `useChampions()` (already query-cached `Infinity` for the Champions page). Gated on active `currentSlug` and non-empty freeText so the palette doesn't dump 160+ champions when first opened.
- ~~**D2 — Cross-account scope**~~ ✅ shipped 2026-05-18 — companion "Search matches in <account>" item per matched account, navigates to `/lol/<slug>/matches` and keeps the palette open with the input cleared. The pathname change re-derives `currentSlug` via `useRouterState`, so the Matches group rebinds to the scoped account on the next render without any explicit scope state in the palette.

### Phase G — Steam developer / publisher / franchise grammar ✅ shipped 2026-05-25

Surfaced from the 2026-05-24 `IStoreBrowseService/GetItems` field-harvest session ([steam/library-card-enrichment.md Chunk 6](../steam/library-card-enrichment.md)). Answers the existing Open question above ("Steam search. Worth a `with:` / `played:` parallel grammar?") with a first concrete Steam-scoped grammar.

| Verb | Example | Meaning |
|---|---|---|
| `dev:` | `dev:from-software` | Games developed by FromSoftware |
| `pub:` | `pub:playstation` | Games published by PlayStation Publishing |
| `franchise:` | `franchise:resident-evil` | Games in the Resident Evil franchise |

Multi-occurrence union semantics, matching the LoL `with:` / `vs:` pattern. Slug-match against name with `kebabCase(name).includes(kebabCase(query))` so users don't have to type the canonical capitalisation.

**Chunk shape (shipped as a single commit because G1+G2+G3 each net <100 LOC; smaller than the LoL Phase C split warranted):**

- ~~**G1 — Parser foundation.**~~ ✅ shipped 2026-05-25. `parseSteamLibraryQuery` lives in [packages/shared/src/steam/library-query.ts](../../../packages/shared/src/steam/library-query.ts) with 12 unit tests covering tokenisation, multi-occurrence union, empty-value drop, and case-normalisation. Returns `{ devs, pubs, franchises, freeText }`. Sibling `nameMatchesQuery` does **alphanumerics-only substring matching** (not just `kebabCase(name).includes(kebabCase(needle))`) so `dev:from-software` matches `FromSoftware Inc.` — the kebab form keeps the hyphen, the flatten form does not, and users type both shapes interchangeably.
- ~~**G2 — Wire into Steam library palette mode.**~~ ✅ shipped 2026-05-25. Dialog dispatches by route scope (`pathname.startsWith("/steam")`). Reads from the owned-games `["steam", "owned-games"]` query cache directly per the cache-hit-before-fetch invariant; cache-miss state renders nothing rather than a Load affordance (the library lands on first `/steam` mount and the stale-time keeps it warm — no equivalent of LoL's match-history-load gate is needed). Filter composes `dev:` AND `pub:` AND `franchise:` AND `freeText`, top 8 results.
  **Amended 2026-09-05.** Every Steam query key has carried `viewerScope(isOwner)` as its last segment since the hidden-games arc, and `getQueryData` matches exactly, so the bare `["steam", "owned-games"]`, `["steam", "wishlist"]` and `["steam", "achievements", "library-completion"]` reads in the dialog and the Steam-game preview hit entries nothing ever filled — the library group, the `dev:`/`pub:`/`franchise:` grammar, `wishlist <name>` and the preview's unlocked-percent line were all empty in production while the tests, which seeded the bare keys, stayed green. The reads now resolve the scope with `useIsOwner()` and take `.queryKey` from the hook's `queryOptions` factory; the fixtures seed the scoped key and one test seeds only the bare key to prove it is no longer read. Still `getQueryData`, never a fetch — the cache-hit-before-fetch invariant is unchanged.
- ~~**G3 — Chips UI.**~~ ✅ shipped 2026-05-25. `buildSteamChips` parallel to `buildChips`. Same chip-row container in the dialog — both arrays concatenate so a stray Steam verb under `/lol` won't render Steam chips and vice versa (Steam chips gated on `isSteamScope`).

**Architectural notes:**

- Steam grammar is a **separate parser** from `parseMatchQuery`. Two grammars sharing one parser entangles two grammars unrelated to each other; per the existing F-chunk pattern (`parsePaletteVerb` is also separate), keep them isolated and let the dialog dispatch by route scope.
- Data source: the Steam owned-games query already populates `SteamOwnedGame` + enrichment join. Once [library-card-enrichment.md Chunk 6](../steam/library-card-enrichment.md) lands the `publisherNames` / `developerNames` / `franchiseNames` columns, the matcher reads them directly off the cached query.
- Cache-hit-before-fetch invariant still holds — same architecture rule as Phases B-D.

**Acceptance criteria:**

- ~~**G1:**~~ ✅ parser unit tests pass; no UI behavior change.
- ~~**G2:**~~ ✅ from `/steam/library`, typing `dev:from` surfaces an Elden Ring / Sekiro / Dark Souls group filtered against the cached owned-games query.
- ~~**G3:**~~ ✅ parsed chips render and click-remove like the LoL chips do.

**Bonus surface this unlocks:** "by SHIFT UP Corporation, published by PlayStation Publishing LLC" line on `/steam/game/$appid` — pure render off the same captured data, separate from the palette grammar.

### Phase H — Steam wishlist navigation + name-search grammar ✅ shipped 2026-06-12

The dedicated palette chunk of the [wishlist upcoming-releases reframe](../steam/wishlist-upcoming.md) (chunk 6). Makes the new tabbed `/steam/wishlist` surface reachable from ⌘K and adds a name-search into the wishlist, per the [extend-the-palette convention](../../repo-conventions.md#extend-the-command-palette-when-adding-filterable-surfaces) — the tab affordances were deferred here from wishlist chunk 2.

Grammar as it stands, after the 2026-08-11 amendment below:

| Verb | Example | Meaning |
|---|---|---|
| `wishlist` | `wishlist` | Offers both destinations (Upcoming releases, Wishlist) |
| `upcoming` | `upcoming` | Navigate to `/steam/upcoming` |
| `wishlist upcoming` | `wishlist upcoming` | Navigate to `/steam/upcoming` (pre-split phrasing, still resolves) |
| `wishlist all` | `wishlist all` | Navigate to `/steam/wishlist` (pre-split phrasing, still resolves) |
| `wishlist <name>` | `wishlist wukong` | Find a wishlisted game by name → `/steam/wishlist?appid=<id>` |

**Amended 2026-08-11 by the [upcoming-releases route split](../steam/wishlist-upcoming.md) (chunk 3).** The two tabs became two routes, so the parser resolves a `target: "wishlist" | "upcoming" | null` instead of a `tab`, and `upcoming` is a head keyword of its own. Both pre-split phrasings are kept deliberately: the palette is what taught `wishlist upcoming` for the two months the calendar lived behind `?tab=upcoming`, and muscle memory outlives a route. `upcoming` takes no arguments — the calendar has no per-item anchor to search toward — and `upcoming <anything>` returns null rather than navigating, so the input falls through to whichever parser does own it. The name search dropped `tab=all` from its deep-link; `?appid` alone already selects the row.

**Chunk shape (single commit, parser + UI + tests — net <200 LOC, smaller than the LoL Phase C split warranted):**

- **Parser.** `parseWishlistQuery` in [packages/shared/src/steam/wishlist-query.ts](../../../packages/shared/src/steam/wishlist-query.ts) returns `WishlistPaletteQuery | null` — `{ kind: "wishlist", target: "wishlist" | "upcoming" | null, query: string }`. Head keyword must be `wishlist` or `upcoming`; a lone `upcoming` / `all` after `wishlist` resolves a destination, anything else (including a keyword + more tokens) is a name query (there is no combined destination+name target). 9 unit tests covering the null cases, bare/keyword/name modes, case + whitespace, the keyword-plus-tokens edge, and the argument-refusing `upcoming`.
- **Wiring.** Dialog parses on each keystroke, folds the verb into `showVerbDestinationsOnly` so it collapses Pages/Accounts/Matches/Steam-library, and renders a "Steam wishlist" group. Tab nav entries work from any scope (no cache); name search reads the viewer-scoped wishlist query from the cache directly (cache-hit-before-fetch — warm under `/steam` via the profile chip, degrades to no results when cold). `showGlobalLol` re-scoped from `showVerbDestinationsOnly` to `paletteVerb` so the Patches entry no longer leaks into wishlist mode.

**Architectural notes (consistent with the F/G-chunk pattern):**

- Separate parser per stream/intent. `parseWishlistQuery` does not entangle with `parseMatchQuery`, `parsePaletteVerb`, or `parseSteamLibraryQuery`; the dialog dispatches.
- Navigation verbs are global (like `/patches`); the cache-backed name search degrades gracefully off-scope. No new fetch on palette open.

**Acceptance criteria (all met):**

- `upcoming` / `wishlist upcoming` / `wishlist all` surface a single routed destination and navigate to it.
- bare `wishlist` surfaces both destinations.
- `wishlist <name>` surfaces matching wishlisted games from the cache and deep-links to the row; a cold cache surfaces nothing.
- the wishlist verb collapses Pages/Accounts and does not surface the Patches entry.

### Phase E — Recent commands + result persistence ✅ shipped 2026-05-18

- Last 5 selected items persisted in `localStorage` under `vyoh:palette-recents:<scope>` — scope from pathname: `lol:<slug>` per account, plain `lol` / `steam` per top-level stream, `global` for `/` and unknown paths.
- Recent group rendered at the top when input is empty; suppressed once the user types.
- Honors the per-stream routing rule ([repo-conventions.md § Per-stream routes](../../repo-conventions.md)) by construction — scope keys are derived from pathname, so steam recents are physically partitioned from LoL recents and vice versa.
- Recorded on every navigation via `recordRecent` inside `go()` / `goAndKeepOpen()`. Dedup by `path`. Items shape: `{path, label, kind}` with `kind ∈ {page, account, tab, champion, match}` driving the icon. Generic icons per kind (Home/User/History/Crown/Swords) — store-and-replay is enough for navigation memory; the path keeps each entry uniquely identifiable.

## Non-goals

- **Server-side search.** v1 of all phases reads from the loaded cache only — no new Riot calls or DB queries from palette input. If we discover the match cache window isn't deep enough, expand the cache, not the palette.
- **Replacing the Matches page filters.** The page-level controls and the palette serve different moods (browse vs. find). Keep both; the palette is the answer to "I'm at scroll depth 30 and want to refilter," not a wholesale replacement.
- **Custom shortcut binding by the user.** Single hardcoded `⌘K` / `Ctrl K` stays the contract through at least Phase D.

## Architecture notes

- **Keep the eager shell at ≤2 kB gzip.** Anything that grows it — date parsers, fuzzy-match libs, the champion roster — belongs in `command-palette-dialog.tsx` or behind further lazy splits inside the dialog (e.g. dynamic-import the parser on first non-empty input).
- **Cache hit before fetch.** The palette must never trigger a network request on open. Phase B/C should only see cached data, or render an "open Matches to enable search" empty state. A *typed* verb may fetch: `/hunt` runs two queries that stay disabled until its head is parsed, because its ranking lives on a page most visits never open and a cache-only read would answer with nothing exactly when the verb is typed cold.
- **Context provider, not event bus.** Lifting palette state into context (Phase A) is the load-bearing refactor — Phases B/C/D all need other surfaces to be able to "open with this query pre-filled" (think: "Filter from here" buttons on a champion-detail page).
- **Parser in `@vyoh/shared`.** Keeps the grammar consistent if a URL-state encoding ever lands; cross-package import is fine via the workspace alias.
- **Match highlighting via the CSS Custom Highlight API** *(shipped 2026-06-13, CSS-platform-2026 C2).* Matched substrings in result rows are tinted with `CSS.highlights` + `::highlight(palette-match)` — no `<mark>`/`<span>` wrapping, so type-ahead pays zero DOM churn. Logic in [lib/highlight-matches.ts](../../../apps/web/src/lib/highlight-matches.ts); driven from a `useEffect([open, parsed.freeText])` in the dialog with a `MutationObserver` on the list for async row arrival. Needle = the free-text residual, so structured verbs don't paint stray hits. Feature-detected (`supportsHighlightApi()`); degrades to plain rows where the API or `prefers-*` strips it. Full shape in [css-platform-2026.md § C2](./css-platform-2026.md).

## Open questions

- **Fuzzy match library or hand-rolled?** `cmdk` ships its own scoring; consider whether it's enough for "nida" → "Nidalee" / "kha" → "Kha'Zix" before pulling in `fuse.js` or similar. Default: try `cmdk`'s built-in first, escalate only if recall is bad.
- **First-visit nudge — should there be one at all?** Open discussion, no lean yet.
  - *For:* the chip alone is passive — a one-shot `sonner` toast on first session ("Press ⌘K to jump anywhere") is the cheapest way to actively teach the shortcut, and it's a self-dismissing surface.
  - *Against:* the site is a portfolio; uninvited UI on first paint can read as pushy or "tutorial-y." The chip may be enough on its own, and a toast competes with the splash backdrop / first-impression chrome for the visitor's attention.
  - *Alternate shapes if we do want one:* in-chip pulse animation on first session, a one-time tooltip auto-opened on the chip, a subtle keycap-press animation triggered after N seconds of inactivity. Each is a different point on the active↔passive axis.
  - *If we ship any variant:* gate behind a `localStorage` key, namespace per visitor (not per account), and ensure it never re-fires after dismissal.
- **Result count cap.** Show top N per group with "+M more" footer, or scroll the whole list? Lean: cap at 8 per group, total scroll length stays bounded.
- **Steam search.** Steam has games + playtime; the palette extension here is LoL-shaped. Worth a `with:` / `played:` parallel grammar for Steam? Track in [steam-integration.md](../steam/steam-integration.md), not here.

## Acceptance criteria

- **A1:** provider is in place; ⌘K still opens the palette via the keyboard listener exactly as before; no visible UX change; no new bytes in the eager shell beyond the context object itself.
- **A2:** a new user lands on the site, sees the ⌘K chip in the nav within first paint, clicking it opens the palette, the lazy chunk loads on click (not on first paint), `size-limit` budget unchanged.
- **B:** from `/lol/<slug>/matches` scrolled past row 30, ⌘K → typing "nida" surfaces all Nidalee games in the cached window within one frame of typing. Cache-miss path renders the agreed empty state.
- ~~**C1:**~~ ✅ shipped — `with:nidalee`, `vs:khazix`, bare `wins`/`losses` parse correctly in `@vyoh/shared` tests; no behavior change in the palette.
- ~~**C2:**~~ ✅ shipped — `with:nidalee wins kda>3 since:14d` returns the correct intersection inside the Matches group via `matchesQuery`.
- ~~**C3:**~~ ✅ shipped — parsed chips render in the input row; clicking a chip rewrites the query string and widens the result set.
- ~~**D1:**~~ ✅ shipped — typing a champion fragment surfaces a Champions group that navigates to `/lol/<slug>/champions/<champion>`.
- ~~**D2:**~~ ✅ shipped — from `/steam` or `/`, typing a Riot ID fragment surfaces "Search matches in <account>" that switches scope.
- ~~**E:**~~ ✅ shipped — closing and reopening the palette without typing shows the last 5 selections, namespaced per account.
- ~~**F:**~~ ✅ shipped — typing `/patches`, `/patches 25.10`, or `/patches @<slug>` surfaces a single "Global LoL" Patches result that navigates to the corresponding `/lol/patches[/<version>][?as=<slug>]` URL; without a verb, the same entry appears as a default-discoverable item with `?as=` pre-filled from the viewer's default account.

## Extending the palette is part of new feature work

Once A2 lands and the palette has a discoverable entry point, it becomes the default surface for new filter, find-by-X, and deep-link affordances. Don't ship a leaf-page dropdown, sticky controls bar, or one-off filter chip when the same intent could route through the palette's existing grammar.

Concrete cases:

- New filterable match attribute (objective participation, ping count, vision score) → extend the C2 verb grammar in the same PR. Don't add a parallel sort dropdown to Matches.
- Champion-detail "filter to my games on this champion" button → dispatch `useCommandPalette().setOpen(true)` with `with:<champ>` pre-filled, not a new dropdown.
- Cross-stream "find" intent (Steam, future verticals) → either add a stream-specific palette group or a parallel grammar in the same parser (see Open questions on Steam).

**Why:** The palette is the explicit handoff from the reverted sticky-controls bar — scattering filter UI across leaf pages re-invents the problem that handoff was meant to solve, and dilutes the discoverability story the chip in A2 buys us. The parser in `@vyoh/shared` (C1) exists precisely so the grammar has one home; bypassing it for a leaf-page filter forks the vocabulary.

**How to apply:** When scoping any task that touches a filterable surface or adds a "find by X" intent, include an "extend palette" sub-chunk in the plan. If the new affordance genuinely doesn't fit the palette (spatial selection, live-preview range slider, drag-to-reorder), call that out in the working-note before adding parallel UI. Cross-link from the working-note back to this file's chunk list so the addition slots into the right phase.

## Lessons

**Secondary actions on a row should be a chord + hint chip, not a sibling row.** Doubling rows pollutes the group they live in and reads as visual rhyme — the first hit of this was D2 (Accounts companion rows: `Search matches in <gameName>#<tagLine>` as a sibling to the account row). Each pair produces two near-identical rows at idle, so 4 accounts → 8 rows of visual noise. The fix (F1, 2026-05-28): one row per account, `⌘↵ matches` hint chip on the right, companion row visible only on non-empty input. The pattern generalises: whenever a row has a secondary navigation target, encode it as a modifier-key chord on the row, not a sibling item. → [command-palette-reorg.md](../archive/command-palette-reorg.md) F1–F4.

**Suppress secondary affordances at idle; surface them only on intent signal.** The `Match history not loaded yet` + `Load matches` CTA pair (B) appeared on every fresh palette open even with no input, adding two rows of clutter for an action the user hadn't asked for. F2 (2026-05-28) gates the entire Matches group on `parsed.freeText || hasStructuredVerbs || cachedMatches.length > 0` — the affordance is still reachable the moment the user types, but doesn't monopolise idle space.

## References

- [docs/working-notes/vnext-ideas.md:116](./vnext-ideas.md#L116) — the original one-paragraph stub, now marked ✅ and pointing to this file.
- [docs/working-notes/project-history.md:93,277-279](../project-history.md#L93) — original ship + the explicit handoff from sticky-controls revert.
- [docs/working-notes/archive/views-roadmap.md:192,219](../archive/views-roadmap.md#L192) — current routing into Profile.
- [docs/case-studies/frontend-perf.md:94-125](../../case-studies/frontend-perf.md#L94-L125) — lazy-load architecture; the perf budget the expansion must respect.
- [docs/working-notes/perf-baseline.md:16-18,30](./perf-baseline.md#L16-L18) — bundle ceilings.
- Tooltip convention: project `CLAUDE.md` + `feedback_radix_tooltip` auto-memory.
