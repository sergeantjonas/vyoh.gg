# vyoh.gg — project history and status

**Status:** Reference — append-only history log of shipped arcs and structural decisions. Read this when looking for "why is this here" or "when did X land"; don't add planning here — planning lives in the relevant active note.

This file preserves historical context.

## Repo layout

```text
vyoh.gg/
├── apps/
│   ├── web/      # React 19 + Vite + Tailwind + Motion + TanStack Router
│   └── api/      # NestJS 11 + Prisma + Bottleneck + Vitest
└── packages/
    └── shared/   # cross-cutting types/DTOs imported by both apps
```

## Last captured status — 2026-09-17

**vyoh.gg is live.** The launch runbook in [hosting.md](ops/hosting.md#launch-runbook--added-2026-08-20) ran end to end on a netcup VPS 1000 G12 provisioned the same day: box bootstrap, netcup panel firewall, DNS and TLS for all three names on one ECDSA certificate, the first deploy pulling `sha-9f02168` from GHCR, prod seeded from the dev dump, backup timer installed and drilled, SSE verified through nginx. Twelve of thirteen pre-launch gates closed; only error tracking's E3 (sourcemaps and releases) remains. The bootstrap that step 0 had never written down is now [§ 9](ops/hosting.md#9-box-bootstrap--added-2026-09-17).

**Three things only first contact could have found**, all now recorded where the next reader will hit them. GitHub's callback carries an RFC 9207 `iss` parameter the DTO never declared, so `forbidNonWhitelisted` answered 400 to *every* login against the new prod OAuth app — the dev registration predates the rollout, so no amount of local testing would have surfaced it ([owner-auth.md](ops/owner-auth.md)). The A records first pointed at netcup's gateway rather than the server, and because the AAAA records were right, Let's Encrypt validated over IPv6 and issued a working certificate for a site unreachable over v4 — a valid certificate is not evidence that DNS is correct. And `deploy/nginx/README.md` assumed a checkout on the box that the registry pipeline had already removed, while never mentioning that `/var/cache/nginx` has to exist before `nginx -t` will pass.

**Branch protection is on**, closing the trigger set 2026-07-26: PR required, three checks, no force-push, with the agent-facing workflow in the root `CLAUDE.md` scoped to this repo. It was never what protected the deploy — `images` has `needs: [check]` and `deploy.sh` refuses a tag GHCR does not hold — so what it buys is an irreversible-mistake floor and a public history that reads as deliberate.

## Last captured status — 2026-09-05

**Steam depth week closes.** Four arcs shipped between 2026-09-03 and 2026-09-05: the achievement completion planner ([achievement-completion-planner.md](steam/achievement-completion-planner.md)), the owner-only per-game refresh ([per-game-refresh.md](steam/per-game-refresh.md)), Steam-private stamping in the unlock sweep ([ingestion-cron-reliability.md](ops/ingestion-cron-reliability.md)), and server-rendered content on all three detail routes ([tanstack-start-migration.md § What still does not render server-side](cross-cutting/tanstack-start-migration.md)). The shared-response-type residual closed the same day, so every JSON-returning handler now declares a `@vyoh/shared` type. [open-work.md](open-work.md) was then pruned of eighteen entries that read "complete, nothing open" — their decision logs live in the owning notes, and the three that had grown detail only the index carried (route-loader failure policy, `PatchesPage` skeleton fix, the sync-job registry behind the status page) moved into [tanstack-start-migration.md](cross-cutting/tanstack-start-migration.md) and [owner-auth.md](ops/owner-auth.md).

**Prisma scripts are typechecked** — ~~`apps/api/prisma/*.ts` is a typecheck blind spot~~ → SHIPPED 2026-09-05. `apps/api/tsconfig.scripts.json` extends the api tsconfig over `prisma/**/*.ts` and `prisma.config.ts` with `rootDir` widened to the package root (`tsc` still enforces it under `noEmit`), and the api `typecheck` script chains it, so `typecheck:cc` and CI cover the twelve scripts (seed, three backfills, `run-static-sync.ts`, seven `inspect-*` probes). All twelve scripts were already clean — the stale `LolStaticSyncService` arity the pre-commit reviewer caught on 2026-09-02 had been fixed in that commit — so nothing was deleted; the one error surfaced was `prisma.config.ts` passing `url: undefined` under `exactOptionalPropertyTypes`, now omitted when unset.

## Last captured status — 2026-09-02

**State-of-the-app review, architecture-scoped** ([state-review-2026-09-02.md](cross-cutting/state-review-2026-09-02.md)) — Phases 3/4/5 on `main` @ `2516c6b8`, the ones the 09-01 pass skipped, plus a delta of 0–2 and 6. Verdict: the structural claims hold (acyclic module graph, no cross-stream imports at any layer, one rate-limited Riot call site, every cron guarded, every interactive component tested). One blocking item — four `fast-uri` advisories that post-date the morning's green CI run — and a short list of convention drift concentrated in the champion detail route, two NUL bytes that make `patch.service.ts` a binary file to git, and six inline re-typings of the lean match-detail projection. Three chunks recommended.

## Last captured status — 2026-09-01

**State-of-the-app review, docs-scoped** ([state-review-2026-09-01.md](cross-cutting/state-review-2026-09-01.md)) — Phases 0/1/2/6 on `main` @ `045217d6`. Verdict: the code is healthy (every validation command green, zero markers or skipped tests, coverage above every threshold), launch is blocked on buying the VPS and nothing else, and the evidence layer had fallen a month behind — this file stopped at 08-01 while 142 commits landed. The review's first chunk shipped as the commit that adds the note: the ship log below is backfilled, the two June audit notes are reconciled (W5 shipped under Start, A2 under owner-auth), V7 is marked unblocked, six stale Active labels became Reference/Shipped, and three orphan notes were archived, parked or indexed. Same day, `045217d6` fixed the Steam achievement-schema poller throwing on rows without `localized_desc`.

**Match-depth Phase D complete — LP-overlay per duo shipped** ([match-depth-roadmap.md](lol/match-depth-roadmap.md)), the last D item, blocked on owner-auth since 2026-06-22 and picked up from the review's recommendations, in two commits. **API + shared + duo rows:** owner-only `GET …/duos/lp` (`@UseGuards(OwnerGuard)`, in the conventions lint's guarded-route table) returns each recurring duo's `DuoLpOverlay` — the owner's ranked LP delta in the games with that duo vs the rest of the same detection window, plus the per-match points — via `computeDuoLpOverlays()` in `@vyoh/shared` (ranked queues only, remakes out, only games carrying both LP snapshots count on either side). The per-match LP formula moved out of the web's `use-lp-delta.ts` into shared `matchLpDelta()` so api and web agree. `ProfileDuos` adds a "+142 LP together over 30 ranked · −18 LP in the 40 without" line under each collapsed row through the owner-gated `useDuoLp`. **Chart marks:** `ProfileLpHistory` gains an owner-only duo picker (queue-tab chrome, toggle, top three duos with a measurable game on the active ladder) that rings the snapshot following each of that duo's games — `findSnapshotIndices` maps a game to the first chart point at or after it, which holds under day bucketing because a bucket closes on its last snapshot. Tests at every layer: shared helpers, api service + controller delegation, web hooks (visitor idle / owner sends the cookie), duo rows, chart rings, snapshot mapping. Same-day housekeeping: `open-work.md` drops the Phase D line (Phase E keeps its own), `CLAUDE.md` and the roadmap read "Phase D complete".

## Last captured status — 2026-08-03 → 2026-08-25 (backfilled 2026-09-01)

One line per arc, newest first; detail lives in the owning notes.

- **08-25 — Dormant chapter ranking** ([dormant-chapter-ranking.md](cross-cutting/dormant-chapter-ranking.md)) — 25 % completion gate (D1) so benchmark hours can't pass as play; the brief-launch guard extended over the unlock half of `freshest` (D2); review prompt ordered by recent playtime.
- **08-23 — Curation affordances** ([hidden-games.md](steam/hidden-games.md)) — hide a wishlisted game from its row; the new-purchase prompt asks the owner instead of only flagging.
- **08-20 → 08-21 — Hidden games / two-axis curation** ([hidden-games.md](steam/hidden-games.md)) — curation moved off hardcoded lists onto an overlay table; newly-purchased games quarantined until the owner rules; every Steam read scoped to the viewer (`@WithViewer()`, `viewerScope()` key segment, `credentials: "include"`); curation table and quarantine nav dot on `/status`; the invariants pinned as lints. Dev CSS nesting flattened with lightningcss the same day.
- **08-20 — Launch runbook + api image** ([hosting.md](ops/hosting.md)) — ordered launch sequence and incident-restore procedure written; api image 1.77 GB → 1.14 GB; `compose.prod.yaml` fixed to pass the owner-auth env vars it had never received.
- **08-14 → 08-16 — Accounts admin** ([accounts-admin.md](ops/accounts-admin.md)) — roster moved from `accounts.json` to Prisma tables; hide / pause / remove / purge from `/status`, purge behind a confirmation the api checks. `scripts/backup.sh` + `scripts/restore.sh` landed 08-15 and cleared the destructive-arc gate first.
- **08-13 — Owner auth** ([owner-auth.md](ops/owner-auth.md)) — chunks 1 + 2: GitHub OAuth owner session, `OwnerGuard` on every mutating route, the frontend renders them locked. ValidationPipe V3 and the timeZone sweep verified closed the same day.
- **08-11 → 08-12 — Upcoming releases** ([wishlist-upcoming.md](steam/wishlist-upcoming.md)) — the Upcoming view reframed around owned-but-unreleased titles, chunks 0–5.
- **08-09 → 08-10 — Season artwork + shareable chapters** ([season-artwork-share.md](cross-cutting/season-artwork-share.md)) — ridge generator seeded from owner data, used as the recap hero layer and the OG share-card background; per-chapter share affordance.
- **08-07 / 08-12 — Achievement rarity drift** ([achievement-rarity-drift.md](steam/achievement-rarity-drift.md)) — R1 history table (append-on-change, seeded from 9,085 rows); R2 drift probe with the launch/mature cohort split.
- **08-05 → 08-06 — Ingestion cron reliability** ([ingestion-cron-reliability.md](ops/ingestion-cron-reliability.md)) — three self-sealing gates fixed; four long-interval pollers converted from schedule-driven to staleness-driven.
- **08-03 → 08-05 — API exposure audit** ([api-exposure-audit.md](ops/api-exposure-audit.md)) — owner allowlist moved into `resolveSummoner`, match miss-path clamped to owner data, nginx edge rate limiting, `/img` cache keyed, Steam key redacted from logs, generic error text on `/status`.
- **08-01 → 08-06 — Steam player portrait** ([player-portrait.md](steam/player-portrait.md)) — every planned chunk (0, 1, 2, 3, L, P, 4, 5); cards 4 and 8 wait on sustained api uptime.
- **08-01 — Queue identity** ([queue-id-migration.md](lol/queue-id-migration.md)) — `Match.queueType` replaced by numeric `queueId`; every live queue labelled.

## Last captured status — 2026-08-01

**Live-state ambience** ([visual-differentiation-pool.md](cross-cutting/visual-differentiation-pool.md) idea 2) — `/` now takes on the colour of whatever the owner is playing. `useLiveAmbience()` reduces live presence to a single oklch hue (the owner's champion via `championTheme()`, or the live Steam game's `dominantHex`), and `applyLiveAmbience()` rotates every gradient layer of the dominant atmosphere claim 45% toward it while lifting intensity by 0.15; the orb halo follows without wiring because it already reads `--atmosphere-tint-h`.

The design decision worth keeping is that this is a **global modulation, not a fourth claim**. The substrate weights claims by viewport intersection, and live state has no band to be weighted against — a page-spanning claim would have displaced the Ahri and Steam chapters' palettes rather than colouring them. The route owns the wiring so the substrate stays a pure function of its inputs. Two details that would otherwise have been bugs: layers rotate by a fraction of *their own* arc so a palette keeps its warm/cool split instead of collapsing onto one hue, and `oklchHueFromHex()` returns null below 0.01 chroma, because `championTheme`'s `#888888` fallback would otherwise have tilted the whole page toward a rounding-noise hue on any unrecognised champion. Cost was zero new requests — both presence polls already run at the root, owned-games is already mounted on `/`, and the LoL static bundle is already fetched by the Ahri chapter.

## Last captured status — 2026-07-27

**TanStack Start + SSR migration, all six chunks** ([tanstack-start-migration.md](cross-cutting/tanstack-start-migration.md)) — the app went from a pure Vite SPA to server-rendering behind a Node process, and gained its first deploy machinery. Chunks 1–3 + 4a on 07-26 (`b720676d`, `ea8931f1`, `467e29f9`, `2b4bd725`), 4b/5/6 on 07-27 (`a2d1bd5e`, `84861ca5`, `16cb4e02`). `index.html` and `main.tsx` are gone; `__root.tsx` owns the document through a `shellComponent`, and `src/router.tsx`'s `getRouter()` is the entry.

**The through-line is that every chunk was scoped against a prediction the previous one had made, and every chunk overturned it.** 4a: the blocker was not render shape, it was that no route had a loader and `@tanstack/react-router-ssr-query` was not installed at all, so a correct server response hydrated into a pending branch. 4b: measuring in a browser rather than reading HTML showed **every route was failing hydration** — React was discarding the server tree, so the markup was real and worth nothing to users. Three server/client render branches fixed (`BackdropPortal`, `useMediaQuery`, `SeriousQueuesProvider`). 5: the root's `head()` carried a hardcoded `<link rel="canonical" href="https://vyoh.gg/">`, so **every page in the app told crawlers it was a duplicate of the homepage** — including the patch-notes routes the migration exists to index. It cannot be overridden per-route, because router merges `links` by exact JSON equality; it is emitted from the shell now. 5 also found two mismatches no sweep could see (a root-mounted presence poll resolving before a code-split route hydrates, reproducing only while the owner is actually playing) and that 4b's own production check had been **vacuous** — the harness served no `dist/client`, so no JS had run and "clean console" meant nothing.

6 built the deploy tier — [`apps/api/Dockerfile`](../../apps/api/Dockerfile), [`apps/web/Dockerfile`](../../apps/web/Dockerfile), [`compose.prod.yaml`](../../compose.prod.yaml), [`deploy/nginx/`](../../deploy/nginx/), [`scripts/deploy.sh`](../../scripts/deploy.sh), and a `node:http` adapter at [`apps/web/server/`](../../apps/web/server/) because the Start bundle exports a `fetch` handler, does not listen, and does not serve `dist/client`. Building in a container ran the app somewhere that was not the dev box for the first time, and three defects fell out of that difference alone: Tailwind scanned `dist/` because an image has no `.gitignore` to exclude it (the two build passes emitted different CSS and **the site 404'd its own stylesheet**), an unpassed Docker `ARG` arrived as `""` and slipped past `??` (**every canonical relative again**, one week after chunk 5 fixed it by an unrelated route), and a UTC container against a non-UTC browser produced a date one day off and another discarded tree. Convention written up in [repo-conventions.md § "The production image is a different environment"](../repo-conventions-web.md#the-production-image-is-a-different-environment-and-three-things-diverge-there).

Also shipped across the arc: 65 re-declared API-URL literals consolidated into `api-url.ts` with a structural lint, `/lol` as a server 307, a generated `/sitemap.xml` (63 URLs, was a hand-maintained 4), route-tier error/pending components, and per-route priming decided against measured payload+latency rather than by default. Four render-shape items closed as deliberate no-ops with measurements attached.

## Earlier status — 2026-07-26

**State-of-the-app review and the hygiene arc it produced** ([state-review-2026-07-25.md](cross-cutting/state-review-2026-07-25.md) · [action plan](cross-cutting/state-review-2026-07-25-action-plan.md)) — a full Phase 0–6 sweep run on `main` @ `eb5ac211`, then executed as 23 commits. The review's verdict was that **the code was healthy and the evidence layer was not**: lint, typecheck and all 4,241 tests passed, package boundaries were clean, there were zero TODO markers, zero skipped tests, zero non-null assertions and exactly one `as any` — but two of the three quality gates the repo advertises were not gating.

**F-1, the headline.** `pnpm -r test --coverage 2>&1 | tee coverage-output.log` in `ci.yml` ran under GitHub's default shell, which is `bash -e` **without** `pipefail`. A pipeline's exit status is its last command's, so `tee` exited 0 and masked vitest's 1. The step had been unable to fail since `aa134f02` (2026-05-19) — the commit whose own subject says "threshold gate". Behind that green badge, **all three packages were failing their own coverage thresholds** (F-2). Fixed with `shell: bash` plus `--no-bail` (`bbddf098`).

**It was worse than the review found, and the fix proved it within one push.** Without `--no-bail`, `pnpm -r` stopped at the first non-zero exit, which was `packages/shared` failing its thresholds. So the step ran **one package of three and stopped**: run `30162384792` is marked success and its log contains shared's output and nothing else, no api, no web. Roughly 3,900 of 4,384 tests had not executed in CI for weeks. The first honest run went red immediately on a real `apps/api` failure that had simply never been reached (F-18): the smartcrop suites decode real 1920×620 PNGs, which costs 1.5s locally on aarch64 and 31s on an x86_64 runner, so two tests crossed vitest's default 5000ms while a third passed with 51ms to spare. Given a scoped 30s timeout. That sequence is the arc's best evidence for its own thesis: the gate was not merely unable to fail, it was hiding that two thirds of the suite never ran. Reading those same logs turned up F-17 and closed it: ten web test files were rendering components that fetched `localhost:2010` and ddragon for real, so they were green partly because the owner's dev server happened to be running. `test-setup.ts` now installs a `fetch` that refuses the network and fails the test naming the URL, which makes that class of green-for-the-wrong-reason impossible to reintroduce rather than merely absent today.

**F-15, found while fixing F-1: the same defect locally.** `typecheck:cc` and `test:cc` piped to `head`, so they always exited 0 too, which meant `verify:cc` only ever gated on lint. Proven in an isolated package and then end-to-end with a deliberately failing test. Both now run under `bash -o pipefail -c`. Two instances of one defect class in one repo is why the arc kept looking for more.

**F-2 cleared by writing tests, not by lowering bars** (owner's call). api functions 93.15 → 94.58%, shared green on all four metrics (lines 97.63 → 99.79%), web functions 83.57 → 86.12% / lines 88.73 → 90.95%. Test count 4,241 → 4,384 across 451 files. `pnpm -r --no-bail test --coverage` now exits 0 for real.

**F-3, the bundle budget measured 1 chunk out of 21.** `size-limit` globbed a single file and reported 133.78 kB against a 210 kB limit; true initial JS (entry + 20 `modulepreload`s) was **229.5 kB**. The config now derives the file list from `dist/index.html` at runtime and **throws if the parse is partial**, so a Vite output change fails loudly instead of silently under-measuring. Limit set to 240 kB (~4.4% headroom) rather than 235, since this same arc bumps size-limit itself. A unit error of my own surfaced here and is recorded in the review: `size-limit` reports **decimal** kB, not binary.

**F-5 and a live bug.** The structural remake lint tested one line at a time, so any call Biome had wrapped was invisible to it — which is how `pregame-signals.ts` kept an inline filter through several sweeps while the check sat green. Now a whole-file scan across ten array methods, with a second test that guards the guard (four shapes that must flag, six that must not). While routing the remaining sites through `excludeRemakes()`, `buildOutcomeSignal` turned out to walk an **unfiltered** history, so a remake could pad a streak or supply the "broke a run" match. Verified red-then-green. The lint could never have caught it: the function never spells `remake` at all.

**F-4, the god-class watch fired silently.** `lol-analytics.service.ts` had reached 1443L against the ~1250L trigger in [parked.md](parked.md). Split along the **query shape**, not the feature area: the five methods filtering `Match.champion` moved to `LolChampionAnalyticsService` (1443L → 1059L + 423L; the 2121-line spec split 1390 / 773). `getChampionPairs` reads champion-scoped but is not — it takes no `championKey` — so it stayed. Both moved blocks were cut with `sed` and diffed against the originals to prove the move byte-identical; the only added line in the old service is a trailing comma. `LolService` fell out of the remainder entirely.

**F-16, found by a bump that had to be reverted.** `typescript` → 7 passed **every** CI job — five packages `tsc --noEmit` clean, full suite green, web build green, bundle within budget — and broke only `nest build`, because TS 7.0 ships the `tsc` executable without the programmatic compiler API that `@nestjs/cli` loads (expected back in 7.1). That exposed the real finding: **CI never builds `apps/api`**. The only build step anywhere in `ci.yml` is `@vyoh/web`, so the api's production build path is gated by nothing. Same shape as F-1 one layer out — F-1 was a gate that could not fail, this is a gate that does not exist. Closed in the same arc: `pnpm --filter @vyoh/api build` now runs in the `check` job, scoped to the deployables.

**Documentation repair.** Commit `1a2a3d87` had moved Steam game-detail from `/steam/game/$appid` to `/steam/library/$appid` touching zero docs, leaving 67 stale references, two of them cited as canonical in the auto-loaded `repo-conventions.md` (so following them 404'd). Corrected on live surfaces only; historical and archive notes deliberately left, since rewriting them would make the record wrong rather than right. The trap: `/steam/game/:appid` is **still a live API path**, so the replacement was verified to match no colon-form occurrence.

**A third measurement trap, recorded as convention.** The perf probe's first run after a dev-server restart measures a skeleton and reports falsely excellent numbers (`lol-overview` 3 layers / 31 ms cold vs 21–26 / 49–60 warm) while still emitting a plausible FCP. The tell is byte-identical load and scroll screenshots. The documented 3-run bracket, followed immediately after a restart, moves the median ~40% in the flattering direction. Warm numbers were recorded as an observation and explicitly **not** re-baselined — they came from a different chromium and architecture than the June baselines.

**The through-line.** Four separate instances of one failure mode landed in this arc: a CI gate that could not fail, local scripts that could not fail, a budget measuring the wrong thing, and a probe measuring a skeleton. For a repo whose purpose is to demonstrate engineering practice, a green signal over an unexercised check is the worst available failure — it costs more credibility than having no check at all. Every gate the arc touched is now either genuinely enforcing or documented as not enforcing.

## Last captured status — 2026-07-25

**Dependency refresh + security-audit sweep** ([security.md](ops/security.md)) — first maintenance pass after a ~1 month pause, taken as the re-entry task because the tree was green (a clean baseline to diff against) and dependency drift was the one thing that had decayed. `pnpm audit` had reached **41 advisories (2 critical, 17 high, 19 moderate)** and the CI audit job was **failing** (`pnpm audit --prod --audit-level=high` exiting 1 on `adm-zip` + `find-my-way`). Ended at **1 advisory**, CI gate green, 4241 tests green throughout. Five commits: **caret refresh** (`26590e8b`) — `pnpm update -r`, no source edits, ~40 packages (React 19.2.8, TanStack Router 1.170.18, Nest 11.1.28, Prisma 7.9.0, Tailwind 4.3.3, Vite 8.1.5, Vitest 4.1.10); this alone cleared 34 of 41 including *both* criticals transitively, which re-scoped everything downstream. **Dev-tooling majors** (`abcbcc1b`) then **partially reverted** — `@swc/cli` 0.5→0.8 kept, `concurrently` 9→10 backed out after measuring that 10.0.3 pins `shell-quote` to an exact `1.8.4` (vulnerable) where 9.2.4 floats to `1.9.0` (patched): the "security" major *regressed* the posture. **sharp 0.35 + satori 0.29** (`5cbcea48`) — sharp cleared the one high on a real runtime path; audited the 0.35 breaking changes (`failOnError`, `paletteBitDepth`, `jp2k`, `sharpen` opts) against our call sites, only `.sharpen({ sigma })` is used and survives. satori was verified with a **real render** because `og-card.spec.ts` mocks satori and resvg, so the suite would not have caught a break. **Web majors** (`7a582a26`) — visx 3→4 (its new `exports` map with only a `"."` entry broke the two `@visx/brush/lib/*` deep type imports in `profile-lp-history`; both types re-export from the package root), web-vitals 5→6 (no changes needed), `@oddbird/css-anchor-positioning` 0.9→**0.10.1** (0.10.0 ships a broken types pointer, exports map points at `dist/index-fn.d.ts` while the file is at `dist/src/`). **Override re-derivation** (this commit). **The load-bearing lesson:** the existing overrides had not failed, they were all in effect — the *advisories had widened past the floors they pinned*. Overrides are now written to mirror the advisory's own vulnerable range and carry a re-derivation date, so upstream widening surfaces as a fresh finding instead of being silently masked. One accepted moderate remains (`file-type@16` via `@jimp/core`, ESM-only above 21 so it can't move until `node-vibrant` does).

## Last captured status — 2026-06-22

**Match-depth Phase D completed (except the blocked LP-overlay) — D.6 + D.7 shipped** ([match-depth-roadmap.md](lol/match-depth-roadmap.md)), each its own commit, same cached-data slice-endpoint + client-surface + same-commit tests (api + web incl. axe) + roadmap/open-work housekeeping pattern as the 2026-06-19 batch. **D.6 objective participation** (`e37ad427`) — `GET …/objective-participation` + `ProfileObjectiveParticipation` (frosted 3-stat strip: Dragons/Barons/Heralds, participation % + "{takedowns} of {teamKills}", em-dash when never contested). **Metric decision:** the roadmap specced "how often you're *alive* for drake/baron contests" (timeline + respawn), but the **takedown framing** was chosen — owner `challenges.{dragon,baron,riftHerald}Takedowns` ÷ team `objectives.{…}.kills`, both from `MatchDetailCache`. Feasible because the lean projection leans only *non-owner* participants — the owner participant is stored full, so its `challenges` block survives ([[project_lean_match_detail_cache]]). Picked over aliveness because it's the op.gg "objective participation" metric, needs no timeline walk, and avoids hardcoding the BRW/TIF respawn table (no repo prior art for aliveness/respawn existed; pinning it would soft-violate [[feedback_no_hardcoded_riot_data]]). SR-only (in-loop `teamPosition` gate), honest per-type denominator (only games the team took it), takedowns clamped to team kills. **D.7 ARAM dashboard** (`8307900c`) — the last unblocked Phase D deliverable: `GET …/aram-profile` + `ProfileAramDashboard`, a queue-isolated Profile section (`SectionTitle "ARAM"` → games/WR/KDA strip → per-game heal+shield / damage-taken / self-mitigated strip → top-5 ARAM-champ list). **Scope decision (owner): additive only** — the all-queue headline `ProfileStatsBar` keeps blending ARAM; the serious-queues system (`DEFAULT_SERIOUS_QUEUE_IDS = [420, 440]`) already excludes ARAM from the role/post-game/pregame surfaces, so "pull ARAM out of habits" was largely pre-solved. **Surface decision (owner):** Profile section, not a `/aram` sub-route. Filters `queueType === queueTypeName(450)` (= `"ARAM"`, confirmed against the live DB — 218 non-remake ARAM rows; 129 on Vyoh#Ahri, 88 on Twix1232), reads the owner-full sustain/tank fields (`challenges.effectiveHealAndShielding`, `totalDamageTaken`, `damageSelfMitigated`, `totalDamageDealtToChampions`) from `MatchDetailCache`, returns integer **sums** (the web derives means/rates). **Data gap:** the spec's "healing taken" (healing *received* from allies) isn't a Match-V5 field — sustain expressed via heal+shield-delivered + damage-taken/self-mitigated instead. `MIN_GAMES=10`, CV-gated `minHeight=280`, mounted below `ProfileQueueDistribution`. New shared types `ObjectiveParticipation`/`ObjectiveParticipationTally` (D.6) + `AramProfile`/`AramChampionTally` (D.7). Tests: D.6 api 4 + web 5; D.7 api 4 + web 5. **Phase D is now complete except LP-overlay-per-duo (blocked on owner-auth — LP is owner-private).** Note: the new `/aram-profile` + `/objective-participation` routes need an api dev-server restart to serve (Nest doesn't hot-add controller routes).

## Last captured status — 2026-06-19

**Match-depth Phase D — five learning-surface items shipped in one session (D.9, D.2, D.4, D.5, D.3)** ([match-depth-roadmap.md](lol/match-depth-roadmap.md)), each its own commit, each a backend slice endpoint over cached data (no Riot calls, no migrations) + a client surface + same-commit tests (api + web incl. axe) + roadmap/open-work housekeeping. **D.9 rune-page diversity** (`2decc0b4`) — `GET …/champions/:championKey/rune-diversity` tallies the owner's keystone per match from `MatchDetailCache` (`perks.styles[0].selections[0].perk`); `ChampionRuneDiversity` renders keystone WR bars (absolute-WR-tier color + lift-vs-baseline ▲/▼/· marker) on Champion detail. **D.2 lane-phase differential** (`f4cd4c24`) — `GET …/champions/:championKey/lane-phase` resolves the owner + `laneOpponent.puuid` participant ids in the stored timeline and averages owner-minus-opponent CS@10/CS@15/gold@10 (+ ahead-rate) read live from `MatchTimelineCache`; chosen over a migration because opponent per-frame stats aren't projected onto `Match` but full timelines are already cached. `ChampionLanePhase` = 3 sign-colored stat tiles. **D.4 first-blood/first-tower** (`27854f2e`) — `GET …/objective-firsts` counts personal `firstBloodKill` + team `objectives.tower.first` from `MatchDetailCache` with win-when-it-happens; `ProfileObjectiveFirsts` 2-stat frosted strip. **D.5 carry-vs-carried** (`81241c20`) — `GET …/carry-profile` ranks the owner within their team by `totalDamageDealtToChampions` (full-roster teams only) and splits WR into top-3 vs bottom-2 damage; `ProfileCarryProfile`, neutral framing per the roadmap. **D.3 damage-profile radar** (`2c587308`) — the one reusable-on-both-surfaces item: `GET …/damage-profile` (+ champion-scoped variant) computes the owner's mean *share of team total* for damage/vision/CS; `DamageProfileRadar` (Recharts radar, already in-stack) mounted on **both** Profile and Champion detail. Normalization decision: "normalized by role" read as share-of-team (role-fair without an external baseline, and meaningful at both scopes — a self-vs-role-median ratio collapses to ~1.0 at profile scope).

**D.3 follow-up debugging arc (owner-reported)** — three fixes after the radar shipped. (1) **Damage-taken axis dropped** (`9eb9ff6d`): the Tanked spoke read exactly 100% on every account because `MatchDetailCache` is a **lean projection** (`match-projection.ts`, 2026-05-17) that strips `totalDamageTaken` (and all defensive stats) from non-owner participants — so the team total was just the owner's value. Unrecoverable for historical matches; radar is now 3 spokes (Damage/Vision/CS, all share-correct). Lesson captured in auto-memory: any aggregation over a *non-owner* participant field must check `match-projection.ts` first. (2) **Radar contrast** (`fd25aa28`): the data polygon was the same faint weight as the grid; made it the hero (thick bright stroke, higher fill, vertex dots), grid + dashed even-split reference recede. (3) **Series color** (`b12f5e36`): the polygon rendered dark grey because `CHART_SERIES` is `var(--accent, …)` and `--accent` is the shadcn-reserved neutral token, which **no LoL route overrides** (the splash backdrop is a separate mechanism, so the emerald fallback is dead code on LoL). Added `CHART_SERIES_STATIC` (author-time emerald) for hero data shapes on accent-less surfaces. This surfaced that the project's real per-entity cascade is `--theme-*` (driven by `--theme-color`, already published on LoL via `championTheme().dominantHex`), not `--accent` — pointing chart series at `--theme-*` is the deferred Chunk 5 of [accent-color-system.md](cross-cutting/accent-color-system.md), now being scoped.

## Last captured status — 2026-06-16

**Squad detection shipped end-to-end (match-depth Phase D, D.10 follow-on)** ([match-depth-roadmap.md](lol/match-depth-roadmap.md)) — the 3+-stack sibling of duo detection, in two commits. **API** (`3cdd2172`): `getSquads` + `GET …/squads`. Where `getDuos` buckets single teammates by puuid, `getSquads` buckets recurring teammate *sets* — per match it enumerates every size-≥2 subset of the owner's teammates (≤11/match, a team has ≤4 teammates), buckets by sorted-puuid key, applies the **same temporal-clustering gate** as duos, then **drops a subgroup whose game count is within 1 of a larger qualifying superset** (the subgroup almost never played without the bigger stack → redundant; one that recurs notably more often is a distinct stack and survives). Output capped at top 5 by games; members carry latest gameName/tagLine + most-played champion; `size` = members + 1. Same commit refactored the duo temporal gate (`hasSameSessionPair`/`qualifiesAsRecurring`), participant extraction (`ownerTeammates`), and the cache-loading prelude (`loadOwnerMatchCache`) into shared helpers consumed by both methods — the 5 existing duo tests pin the refactor; 5 new squad tests cover trio detection, the temporal gate, subset dedup, distinct-subgroup retention, and the empty path. **Web** (`3b5a6675`): `ProfileSquads` + `useSquads` mirror the duo pair, mounted between `ProfileDuos` and `ProfileSynergy`. A separate "Squads" section with overlapped member avatars + names + stack label (Trio / 4-stack / 5-stack) + W-L/WR. Deliberately **not** `CvSection`-wrapped: squads are absent for most windows, so a reserved `minHeight` would leave a permanent empty gap — the component returns null (no empty state) when no 3+ stack exists and is light enough (≤3 rows) to mount eagerly. Same-day drive-by `0914e022`: today's duo-highlight commits had made `Duo.matchIds` required but left three older test fixtures (`profile-duos.test.tsx`, `recap-duo-of-year.test.tsx`) without it, red on `apps/web` typecheck; fixed. Remaining duo-arc items still deferred: per-duo champion pairs (now unblocked — squad detection is stable) and LP-overlay per duo (blocked on owner-auth, LP is owner-private).

**Per-duo champion pairs shipped (match-depth Phase D, D.10 follow-on)** ([match-depth-roadmap.md](lol/match-depth-roadmap.md)) — picked up immediately after squad detection landed, in two chunks. **API + shared:** `getDuos` now accumulates a per-duo `(yourChamp|teammateChamp)` pair map alongside the existing aggregate. The new plumbing was small but load-bearing — the owner's *own* champion per match wasn't captured anywhere, so `ownerTeammates` was extended to return `ownerChampion` (it previously returned only `win` + teammates). Pairs are ranked by games and capped at `DUO_PAIR_TOP_N = 6`, exposed on `Duo.championPairs` reusing the already-shipped `ChampionPair` type. Notably the pre-existing global `getChampionPairs`/Synergy endpoint **could not** be reused per-duo: it aggregates owner-champ × any-teammate-champ across all matches and discards the teammate puuid, so there's no way to slice it back to one person. **Web:** `ProfileDuos` converted from a flat list to an expandable Accordion mirroring `ProfileSynergy` — the collapsed row keeps the duo summary (gaining a combo-count hint), the expansion lists each champion combo as overlapped owner+partner champion squares with a win-rate bar. Fixed a latent bug in passing: the old duos subtitle rendered `topChampion` as a raw alias (a `JarvanIV` duo would show "JarvanIV"), now routed through `useChampionName` like every other champion label. The four-tier `wrAccent` win-rate→class helper was extracted from `profile-synergy.tsx` into `lol/_shared/wr-accent.ts` and is now shared by both surfaces. The feature is intentionally distinct from Synergy: Synergy is champion-keyed across *all* teammates (random matchmaking included); per-duo pairs are person-keyed and scoped to one *recurring* duo — it answers "what do we two actually run together, and does it work." Tests: API pairing assertions (split-by-owner-champ + games ranking) plus web keyboard-expansion + axe scan on the new interactive Accordion. LP-overlay per duo stays blocked on owner-auth.

## Last captured status — 2026-06-15

**Match-list duo highlight shipped (match-depth Phase D)** ([match-depth-roadmap.md](lol/match-depth-roadmap.md) D.10 follow-on) — match-list rows now carry a "with {duo}" badge (lucide `Users`, sky-toned, mirrors the `vs` lane-opponent label) for games played alongside a recurring duo. `getDuos` returns `matchIds[]` per duo; `MatchList` builds a `matchId → Duo[]` reverse index off the same cached `useDuos` query (no extra fetch) and threads matched duos into each `MatchRow`. Two commits: `59d5b873` (feature) + `6622bbda` (precision pass). **Duo-detection precision pass** the same day, prompted by a false-positive concern: pure same-team co-occurrence over-counts random matchmaking repeats, and a live Match-V5 probe confirmed **no premade/party id exists for Summoner's Rift** — the full response carries 133 participant fields but the only party-shaped ones (`playerSubteamId`/`subteamPlacement`) are Arena's 2v2v2v2 subteams, zeroed on CLASSIC (our cache trims to 34 fields regardless). So inference is the only route. `getDuos` now gates the ≥3-game floor on **temporal clustering** — a teammate qualifies only with a same-session shared-game pair (≤3h apart) OR high volume (≥6 games), since premades play back-to-back while random repeats scatter in time. The match-list badge adds a stricter `DUO_BADGE_MIN_GAMES = 5` volume cut because a per-row badge makes a more confident claim than the soft-ranked profile list. Knobs (3h gap, 5/6 thresholds) are easy to retune. (Supersedes the "match-list highlighting deferred" note in the 2026-05-13 duo-detection v1 entry below.)

## Last captured status — 2026-06-10

**Self-portrait recap arc R-1→R-15 fully shipped 2026-06-07** ([self-portrait-recap-arc.md](cross-cutting/self-portrait-recap-arc.md)) — `/` reframed from atmospheric-only painterly background into an always-on Spotify-Wrapped-style editorial recap. Atmosphere substrate A-1/A-2/A-2a shipped 2026-06-01 (`2e80f238` viewport-intersection weighting + claim system) under it. **R-2 Ahri subject chapter** shipped 2026-06-01 across ~12 polish iterations (`209c91d8` progressive band reveals, `12569123` IO-driven reveal trigger, `ac5d15eb` wiki-splash proxy + auto-cycling skin rotation, `1e1e8ecf` server-side `useChampionRecap` deriver, `0218abe1` editorial verdict prose + signature card, `9254b79c` hero blur-in, `92b2922b` accent contrast + 1-viewport pin, `71301169` hard inner shadow + larger eyebrow for bright-splash readability). **R-3 Steam subject chapter + multi-beat substrate** shipped 2026-06-04→06 — multi-beat primitives became first-class in [apps/web/src/home/recap/](../../apps/web/src/home/recap/) (`multi-beat.tsx`, `chapter-multi-beat.tsx`, `steam-chapter.tsx`, `steam-chapter-closer-media.tsx`, `lol-moment-beat.tsx`, `steam-moment-beat.tsx`, `editorial-chrome.tsx`), the `?layout=multi-beat` flag retired, legacy `<ChapterGroup>`/`<ChapterBeat>` deleted. **R-13 beat exit-dissolve** resolved 2026-06-04 after a thrashing-arc revert (`4d4b83cc`) and a Motion `useScroll` Lane 2 attempt; final architecture is IntersectionObserver-triggered Motion `animate()` (see [r13-exit-dissolve.md](cross-cutting/r13-exit-dissolve.md)). Standing rule: scroll-coupled effects use Motion `useScroll({ container, target, offset })` or CSS `animation-timeline: view()`, never `getBoundingClientRect` polling ([[feedback_scroll_driven_on_compositor_thread]]). **R-15 conclusion as 4-beat owner-as-subject chapter** shipped 2026-06-07 (`be4a843c`, `4d484347` warm-amber accent, `af64111b` dual-platform identity in masthead, `82404841` post-beat dwell elimination, `b48f7ea9` sticky-unpin slide fix, `77361ee6` de-chrome strips + conclusion-chapter test, `2d0d5956` beat cascades + accent slash + edge dwell). Closing day also shipped **R-7i Lane A** `FAVORITE_CHAMPION_OF_PERIOD` lol-moment detector (`eabc3320`), **R-7i Lane B** `LIFETIME_PEAK_RANK` always-on top-up reading from `RankSnapshot` (`658adcfa` + `57ad2cad` fix), **R-10** Steam beat-4 trailer slot promotion (`ad46b0bc` + `6a82299e` keep both trailer and screenshots), and **R-11** reduced-motion + Safari engine-gate verification. **Personal-record-moments helper** shipped same day (`17214182`) — shared helper + wrapper + 5 wired surfaces. R-7i secondary Lane A/B detectors parked pending real activity patterns; no open chunks. **Subject-chapter design vocabulary** crystallized at [subject-chapter-design-spec.md](cross-cutting/subject-chapter-design-spec.md) — read before scoping any future per-subject chapter.

**Detail-panel arc shipped** end-of-May into early June — LoL match-detail (`3860cef4` chunk 2.1), champion-detail (`cc7f6dc8` chunk 2.2), and Steam game-detail (`1a2a3d87` chunk 2.3) converted from full-route slides to right-aligned non-modal slide-over panels with sub-nav in panel header, frosted bg + scrim, body scroll lock, VT-aware slide-in, scroll-preserve on open, suppressed row popover while panel is open, narrow-viewport icon-only tabs, cold-arrival scroll-to-row + HD prefetch on the Steam panel (`25a429d4`), rect-flip identity morph fallback for Firefox (`12fb7d27`). Multiple chrome-polish iterations (`8a2c0018`, `c36fa240`, `14bb1396`, `b04e33a9`, `35bfa6cf` frosted variant on Steam panel-internal tiles, `71b6d9a9` Steam panel header game name, `dbc00300` preserve section-nav compact state on open). The convention these surfaced — `CardShell.frosted = true` as default for splash-backed routes — landed as the broader **frosted-tile sweep**. **Page-title helper + per-route titles** shipped alongside (`e0e2f2f3` helper, `cd80952f` per-account LoL, `41163145` dynamic detail titles via routeMeta, `5ac7983f` Steam game tab title).

**Firefox + Safari engine-gating arcs landed** (late May into early June) — a multi-session diagnosis of Firefox's frosted-card pop-in on route changes ([[feedback_research_early]]) traced through `c2f47da6` (1px backdrop-filter pre-warm element), `83494993` (SplashProvider preloads HD splash alongside backdrop variant), and ultimately `a5c48187` gating router VT off on Firefox altogether (Mozilla Bug 1657997 — revertible one-liner when upstream lands). Diagnostic probes at `/debug/frost` (cases A–G, including Radix Dialog and SlidePanel variants) shipped under `835d5092`/`94144bac`/`c908daa2`/`4930b9b0` then retired (`00fd9fc6`) once the root cause was confirmed. **Firefox orb entrance gate** ([[project_orb_firefox_entrance_gate]]) shipped 2026-06-01 — long viewport-based translates at large windows stutter on Firefox compositor; orb entrance uses shorter throw + smaller starting scale on Gecko. Standing rule [[feedback_engine_gate_perf_cliffs]] now applies in both WebKit and Gecko directions. **Tile-recipe sweep** (`d91d3cf5`) retired drift opacities and promoted in-panel tiles to `frosted`. **Frosted variant on `CardShell`** (`795f524a`) made the recipe the wrapper's default for splash-backed consumers; **prefers-reduced-transparency** honoured (`2816678f`). **`stop animating opacity on ancestors of frosted children`** (`8dde234d`, [[feedback_ancestor_opacity_suppresses_backdrop_filter]]) — opacity<1 ancestors flatten descendants into a single buffer, killing every descendant `backdrop-filter`.

**Panel-compositor diagnosis + architectural fix 2026-06-09** ([panel-compositor-load.md](cross-cutting/panel-compositor-load.md)) — multi-session arc on the LoL detail-panel open/close glitches on Chrome resolved by `eba12c7f` (decouple panel theme cascade from page-wide backdrop claim). Generalised rule: **panels do not claim the page-wide visual backdrop**; theme cascade travels through `useThemeColor` directly, backdrop ownership stays with the surface beneath the panel. Adjacent ships: `730ee2d6` content-visibility auto on champion rows + tag click VT intra-section. `dbc00300` preserve section-nav compact state when opening a detail panel.

**Progressive paint audit foundation + chunks shipped 2026-06-09→10** ([progressive-paint-audit.md](cross-cutting/progressive-paint-audit.md)) — `9cf6772e` shipped `tools/perf-probe` (Playwright + CDP `Tracing` + `Performance.getMetrics` + screenshot diff harness) and `fdc96867` recorded the 2026-06-09 baseline across `lol-overview` / `lol-champion-panel` / `steam-library` / `recap`. **Chunk 0c** (`f9d59d6d`) — `fetchpriority="high"` on above-fold hero splashes, LCP −496 ms on `/lol/$slug`. **Chunk 0a** (`794ff602`) — `React.lazy` on 6 heavy below-fold ProfilePage sections, LCP −1228 ms cumulative. **Chunk 0b** (`bc2b2e5c`) — section-level `content-visibility: auto` on profile, cold layers −52%. **Chunk 2** (`d5d5d83a` + `c4abba44`) — `CvSection` + `SectionPlaceholder` extracted to [apps/web/src/_shared/cv-section.tsx](../../apps/web/src/_shared/cv-section.tsx); applied to below-fold sections of the champion-detail / match-detail / steam game-detail panels. Panel-open layers −17%, panel-close raster −10%. **Chunk 3** attempted per-row layer-promotion sweep but hit a measurement floor; both attempted levers (drop `preserve-3d` on `CardTilt`; disable router-default VT on close-nav) regressed the metric and were reverted (`fb613c66`). Load-bearing finding: `transformStyle: "preserve-3d"` on row tilt wrappers is performance-positive, and router-default VT on panel-close is performance-positive ([[feedback_panel_close_raster_floor]]). **Chunk 4** ran as additive frosted-tile passes — `ebd89320` frosted on LoL recap (outer chapters + champion-of-year stat tiles), `789871e1` consistency pass across all splash-backed routes plus the view-entry vignette fix, `c0f711ec` recap chapters use the standard frosted recipe (atmosphere-overlay tier retired). **Chunk 6** (`dd4e477d` + `94198b0d`) — per-route paint-budget table codified as convention in [repo-conventions.md](../repo-conventions.md). Chunks 1 + 5 deprioritised.

**Image-pipeline robustness fixes 2026-06-10** ([lol-image-pipeline.md](lol/lol-image-pipeline.md)) — `90e2d26e` routed patch icons through the API image proxy (was hitting CDN directly), `246a358e` added DDragon as 3rd-stage ability icon fallback (wiki + CDragon + DDragon), `a82bb434` replaced `:` with `-` in wiki image slugs (URL-encoding edge case), `802a201d` only top-half-crops when the upstream is a vertical sprite (avoids double-cropping minion sprite that already arrived halved). **Steam non-game exclusion** (`1095001a`) — recently-played, now-playing, and hero-subject selectors all now filter on `type === "game"` so soundtracks and tools don't surface as the recap's signature game.

**Supply-chain hardening 2026-06-08** (`3d45951d`) — driven by the Hades campaign (PyPI `ensmallen 0.8.101` + npm `iceberg-javascript` / `supabase-javascript` / `auth-javascript` / `microsoft-applicationinsights-common` / `ms-graph-types` typosquats dropping a Bun binary via postinstall and planting prompt-injection / hook entries in `.cursorrules` / `.claude/settings.json` / `.windsurfrules` / `.aider.conf.yml` / `.github/copilot-instructions.md` / `.vscode/setup.mjs`). Added `pnpm.onlyBuiltDependencies` allowlist (Biome, Prisma engines, SWC core, Tailwind Oxide, esbuild) — pnpm 9+ silently skips scripts for packages not on the list. AI-config sentinel un-ignores (`!.cursorrules` etc.) added to `.gitignore` so a malicious `postinstall` writing one of those configs surfaces in `git status` instead of staying invisible. New default posture documented in `~/.claude/CLAUDE.md` § Supply-chain hardening.

## Last captured status — 2026-06-07

**OG image pipeline arc shipped end-to-end** ([`82824826`](../../) + [`fde1a62c`](../../) + [`c3daa068`](../../)) — [og-image-pipeline.md](cross-cutting/og-image-pipeline.md) closed in one session across three commits. C0 retrofitted the existing match card from 1200×400 to the OG-canonical 1200×630 + bumped right-panel padding (`56px 64px` → `88px 64px`) so the new vertical room reads as breathing. C1–C4 added champion, profile, home, and Steam-game endpoints — each one dynamic per request (no committed PNG assets), each one resolving upstream art through the canonical asset resolver (`LolImageService.champion(alias, variant)` / `SteamImageService.heroLarge(appid)`) so wiki vs CDragon fallbacks track the rest of the app. `og-card.ts` exposed shared `fetchAsDataUrl(urls[])` + `wordmark()` + `svgToPng()` helpers; `OgService` gained DI for `LolImageService`, `SteamImageService`, `PrismaService`, and `SteamGameRecapService`. Profile OG iterated twice the same day: first ship was typographic-only with a hand-tuned warm/cool gradient, owner asked for splash-backed using the page's signature-champion selector — `selectChampionOfYear` + `ChampionAggregate` lifted from `apps/web/src/lol/recap/recap-champion.tsx` into `packages/shared/src/lol/champion-of-year.ts` so the OG card and the profile hero agree on which champion the viewer sees. Profile route head() also flipped from `${slug}` to a static `"Profile · vyoh.gg"` fallback enriched client-side via `useEffect` to `${gameName}#${tagLine}` — same pattern owner had just landed on Steam game-detail. Home OG dropped its three-stacked-circles approximation for the actual orb glyph: `apps/web/public/vyoh-orb-mark.svg` copied to `apps/api/src/og/assets/`, `og-assets.ts` reads it once at module load and regex-extracts the inner base64 PNG payload, Satori embeds it as a 320px `<img>` inside a 480px radial halo (loses the web component's CSS-mask theme-color retint — Satori has no mask primitive — gains the orb's native 3D shading). `nest-cli.json` extends `assets` to ship the SVG into `dist/` alongside the compiled JS. `apps/web/index.html` gained the default `<meta property="og:image" content="…/og/home.png">` + `twitter:image`; `twitter:card` lifted from `summary` to `summary_large_image`. Per-route `head()` fan-out covered champion + profile + Steam game in the same session; `/` and `/status` head() bodies remain open. The hardcoded `const API_URL = "http://localhost:2010"` propagated into the four new `head()` sites — still hosting-gated, lands as part of the [hosting.md](ops/hosting.md) pre-deploy sweep. Frontend-2026 Gaps 1 follow-up, 16 (partial), 31 (mostly), and 32 marked accordingly. Aspect-ratio decision locked: 1200×630 OG-canonical for every endpoint, every per-route `head()` declares matching width/height.

## Last captured status — 2026-05-28

**LoL splash backdrop simplified** ([`e43dd99`](../../)) — the layout-level splash claim now uses `selectChampionOfYear` (extracted from `RecapChampion`) over the windowed match set, replacing the prior "first match's champion or random fallback" with the same selector Recap uses for its champion-of-year tile. Hover-claim on match-list and champion-list rows removed entirely: `HoverChampionProvider`, `useHoverChampion`, `onCardHover` prop plumbing across [`match-list.tsx`](../../apps/web/src/lol/matches/match-list.tsx) / [`match-row.tsx`](../../apps/web/src/lol/matches/match-row.tsx) / [`champion-table.tsx`](../../apps/web/src/lol/champions/champion-table.tsx) and the corresponding test all deleted, along with `apps/web/src/lol/_shared/ui/hover-champion-context.tsx`. Splash now changes only on route transitions — calmer when scanning long lists, predictable mental model: "as I navigate, the splash follows; as I move my mouse, nothing happens". Sub-routes (Live, Recap, Match detail, Champion detail) keep their own claims which override the layout's via the per-owner Map's deepest-id-wins.

**Reduced-motion arc shipped** ([`ffcdb95`](../../) + [`6700d30`](../../) + [`dd5ba0f`](../../) + [`fa8b692`](../../)) — Tier 2 standing audit closed in one session. Chunk 2 mounted a global `<MotionConfig reducedMotion="user">` inside `<LazyMotion>` in [`main.tsx`](../../apps/web/src/main.tsx) — single switch retrofits all 30 Motion consumers (route bodies, AnimatePresence pairs, layoutId tab indicators, variants staggers, sibling-dim transitions) with Motion's "replace, don't disable" contract: transform/layout animations drop, opacity/color animations keep firing so load-state masks (`BODY_HOLD_OPACITY` on `__root.tsx` / match-list / champion-detail / match-detail) still work. Surface-level `useReducedMotion()` calls on orb mark, splash drift, card tilt, and CountUp keep finer-grained replacements layered on top. The only CSS-driven motion that lacked a colocated rm block was the Steam tile/row/hall sheen sweep — fixed with a `[data-sheen]` attribute selector that pins `--sheen-extent: 33%` and `transition: none !important` in [`index.css`](../../apps/web/src/index.css). Chunk 3 closed as no-op after cross-checking every keyframe against its rm block (16 surfaces, all colocated, table in [reduced-motion-replacements.md](cross-cutting/reduced-motion-replacements.md)). Chunk 4 also no-op: the standing standard was rewritten to mandate **colocated** rm overrides per keyframe rather than a single consolidated block in `motion.css` — diff/review locality wins over the "one place" instinct, and the codebase had already been writing it that way. Regression test in [`main.test.tsx`](../../apps/web/src/main.test.tsx) mocks `createRoot`, captures the JSX passed to `.render()`, and walks the element tree for a `MotionConfig` with `reducedMotion="user"` so the global mount can't regress silently. Same session also fixed a pre-existing [`orb-glyph.test.tsx`](../../apps/web/src/components/orb-glyph.test.tsx) failure — the component was refactored to a CSS-mask span for theme tinting but the test still expected the old `<img>` shape. Owner verified under DevTools "Emulate prefers-reduced-motion: reduce". The working note stays live in `cross-cutting/` (not archived) because other arc notes link to it for their per-arc rm sections.

**Accent cascade reach extended** ([`0e961bd`](../../) + [`607e708`](../../)) — the second wave of [accent-color-system Chunk 5](cross-cutting/accent-color-system.md#shipped--deferred) landed across the remaining hardcoded sky/cyan/violet surfaces: active-tab indicators (LoL nav, match-detail subnav, Steam nav), section progress hairline, TanStack-query fetch progress bar, and the top-nav wordmark + orb halo + orb body. Orb body uses CSS `mask-mode: alpha` to flatten the brand PNG into a solid theme-coloured silhouette (3D shading below perceptual threshold at navbar size; cross-browser verified Chrome + Firefox). Section progress hairline z-index bumped from `z-40` to `z-[45]` so it rides above the collapsing section-header chrome instead of being painted over. Iteration arc on the tab indicator landed flat single-colour after exhausting ~7 gradient shapes (rainbow ±90°/±60°, L-only sheen, symmetric white glint, directional fade-to-white, fade-to-transparent comet, base→glint→transparent comet, ±30° tint sweep) — each had a tradeoff (clownish, imperceptible, harsh, broken-looking, or out of sync with the rest of the theme cascade which doesn't lift L). Decoration moved to a periodic white-glint `::after` sweep + the existing `lol-tab-pulse` halo.

## Last captured status — 2026-05-24

**SectionShell → View Transitions migration shipped earlier in the day**, replacing the Motion `<AnimatePresence>`-around-`<Outlet/>` wrap with `document.startViewTransition` driven by TanStack Router's `defaultViewTransition.types` callback. `<main data-vt-main>` is the named element; section headers are portaled out of `<main>` into a slot so only content slides. Per-element morphs (champion / match / steam-game tile/row) kept their hand-rolled `startViewTransition` paths, now coexisting with the router-level VT. Full write-up at [section-shell-vt-migration.md](cross-cutting/section-shell-vt-migration.md). Adjacent perf work delivered alongside: Steam library virtualized (row + tile layouts via TanStack `useVirtualizer` lanes), trends-page tiles defer-mounted behind `IntersectionObserver`, Recharts lazy-loaded off the `/recap` chunk, achievements feed virtualized, shared `<VirtualizerStats>` perf overlay reusable across the three virtualized surfaces.

**Safari follow-up arc landed same day** ([safari-vt-snapshot-cost.md](cross-cutting/safari-vt-snapshot-cost.md)): WebKit's snapshot capture on Steam-shaped DOM (high stacking-context density, virtualized rows with absolute positioning, blurred chip badges) costs hundreds of ms per nav, producing visible chop. Multi-session debugging arc ruled out six plausible-but-wrong hypotheses (animated backdrop, runtime blur, full-viewport image, perspective-at-rest, hidden hero-anchor blur layer, virtualizer teardown) before primary-source research (WebKit mailing list, TanStack Virtual changelog, React Activity API blog) confirmed the cost lives in an engine code path no CSS reaches. Fix: `isWebKit()` gate in `getNavigationType()` bypasses router VT for intra-Steam navs on Safari; a compositor-only CSS slide (`safari-slide-in-from-{left,right}` keyframes + [`useSafariSlideDirection`](../../apps/web/src/steam/use-safari-slide-direction.ts) hook) substitutes for the visual continuity. LoL section navs unaffected (Safari handles their lighter snapshot fine). New repo convention codifies the pattern: "Gate engine-specific perf cliffs instead of chasing CSS parity" in [`docs/repo-conventions.md`](../repo-conventions.md). Steam Profile surfaced as a structural outlier (~77 composite layers vs ~17 on sibling pages); resolved 2026-05-25 by dropping `backdrop-blur-sm` from `TrophyCaseStrip` rarity badges (one promoted layer per Embla slide × 44 slides → solid `bg-background/95`), bringing the page to 27 layers — within ~10 of sibling-tab parity. Candidate write-up added to [case-study-topics.md](cross-cutting/case-study-topics.md) #10.

## Last captured status — 2026-05-21

**MDN5 closed** (match-detail section nav soft re-evaluation): tab grouping confirmed stable — Recap / Your game / Timeline holds, Recap does not need scrollspy. Three perf regressions surfaced and fixed during the re-eval: (1) `useItems`/`usePerks`/`useSummonerSpells` TanStack Query selectors were inline arrow functions, causing `buildItemsMap` to run ~70× per Recap mount (fixed with WeakMap memoization + `useCallback`, eliminating a 2s INP); (2) `AnimatePresence key={pathname}` in `SectionShell` remounted the match-detail layout on every tab switch (fixed with `slideKey` coarsening in `$accountSlug.tsx`); (3) Recap entry animations fired on every revisit (fixed with a module-level `recapSeen` Set). All shipped `339f8a7`. **Owner-data arc 1.A–1.D** fully shipped 2026-05-21: Riot data path (1.A), spell-cast strip with rich tooltips (1.B), damage profile panel (1.C), owner stats strip + multikill badges (1.D). **LoL static-metadata arc** shipped 2026-05-21: CDragon-free web bundle, item/ability/rune descriptions from wiki HTML with sanitised inline `<img>` icons via image proxy. **Rich descriptions** shipped 2026-05-21: item/ability tooltips render sanitised wiki HTML. **Unified image fallback Chunk A** shipped 2026-05-21 (`58309f5`): items + runes wiki-primary with DDragon/CDragon fallback; chunks B–D remain.

## Last captured status — 2026-05-17

Cross-stream gaming dashboard (LoL + Steam). **Steam Phase S8 closing arc fully shipped** (S8.1–S8.8): all five Phase S8 exit-criteria surfaces visible, including a session-length histogram tile on `/` that reads across both streams; `SteamPlaySession` (forward-only) is canonical, achievement-anchor reconstruction parked. **LoL patch notes (PN1–PN7) shipped 2026-05-17**: wiki parser + daily cron (PN1), profile heads-up callout (PN2), patches tab with version selector and my-champions sort (PN3), items + runes sections (PN4), Q/W/E/R slot mapping via wiki `Module:ChampionData/data` (PN5), ability icons + patch date + item/rune icon display (PN6), wiki-first icon consolidation with server-side resolution (PN7). **Match-cache Tier 1A shipped** (chunks A–C): owner-only retention with `VACUUM FULL` 195 MB → 43 MB (78% reduction); Tiers 1B/2/3 deferred until DB cost or feature scope changes. **Match-detail section nav (MDN1–MDN4) shipped 2026-05-17**: breadcrumb migrated above the hero, content split into Recap / Your game / Timeline tabs, sticky tab bar past the hero, scrollspy in "Your game". MDN5 is a soft re-evaluation of the grouping after the queued owner-data additions ship — not started. **Runtime image proxy shipped 2026-05-16** (Phases 0–4): build-time bundled assets replaced by a Nest controller proxying CDragon/DDragon through Sharp, with the wsrv.nl chain preserved as long-tail safety net. Case study: [runtime-image-proxy.md](../case-studies/runtime-image-proxy.md). One open tail tracked in [open-work.md](open-work.md) — the wiki-image migration moving the remaining 12 CDragon client usages onto `wikiEntryIconUrl()`. **Personal-baselines (PB1–PB3) shipped 2026-05-14**: doc-pass establishing the you-vs-you frame, weakest-matchup tile on Champion detail, and patch-drift verdict (the missing-piece verdict layer atop the existing patch-boundary chart work). **Section-layout extraction shipped 2026-05-15** (all five chunks, now archived): `<SectionShell>` primitive at `_shared/section-layout/` composed by both LoL and Steam routes via identity / actions / nav slots. **Folder-structure cleanup Chunks 1 + 2 shipped 2026-05-14**: `lol-analytics.service.ts` extracted from the previously monolithic service; `lol/_shared/` split into six non-asset buckets. Chunks 3 + 4 conditional on Steam S4.5 re-look and TFT landing. **Security baseline shipped 2026-05-14**: `pnpm audit` in CI, Dependabot alerts + malware alerts + security updates, secret scanning with push protection. CodeQL SAST deferred as a freelance-signal layer. **Trends-rework** (T1+T2+T3+T4) and **Views-roadmap** (Phases 0–6) both shipped 2026-05-16 and archived. **ConclusionCard pattern case study shipped 2026-05-17** ([conclusion-card-pattern.md](../case-studies/conclusion-card-pattern.md)) — the verdict-shape primitive identified as the LoL section's main differentiator. **Owner-auth plan written 2026-05-14**, deferred to the pre-launch sweep alongside hosting choice and the status-page admin surface. Adjacent open arcs and reference catalogs reorganized into a five-bucket subfolder layout (`lol/`, `steam/`, `tft/`, `cross-cutting/`, `ops/`) under [working-notes/](.) on 2026-05-17 to keep the top-level folder readable as the project grew past 28 notes.

## Last captured status — 2026-05-13

Multi-account LoL dashboard. Asset pipeline arc closed: bounded LoL image universe (champions, items, runes, summoner spells, role icons) now bundled at build time from a manifest-first script, refreshed daily by a GitHub Actions cron that opens an auto-PR with conditional auto-merge for purely-additive diffs. Runtime wsrv.nl fallback chain preserved as long-tail safety net. Cold profile load makes zero external image requests for any bundled asset. Case study: [bundling-the-bounded-cdn.md](../case-studies/bundling-the-bounded-cdn.md).

## Last captured status — 2026-05-11

Multi-account LoL dashboard. Today's session shipped: empty-state primitive + illustrations across 8 surfaces; recap-champion splash stacking-context fix (added `isolate`, split chrome via complementary masks, plain `<img>` instead of CSS background); visx integration across four surfaces in one session (death matchup heatmap, champion synergy chord, LP history brush, build-order Sankey via d3-sankey). `.tanstack/` added to `.gitignore`. Champion detail page now hosts a build-flow Sankey + minute×matchup death heatmap on top of the existing per-game-average tiles, sparkline, per-patch strip, items, matchups, time heatmap, and tilt indicator. Profile now hosts a champion-synergy chord between ProfileDuos and ProfileQueueDistribution. LP history main chart gains a visx brush strip below it with a "Show all" reset.

## Last captured status — 2026-05-10

Multi-account LoL dashboard with deep-linked accounts, infinite-scroll match history, champion aggregation + detail, LP history + season history, trends as a magazine-grid briefing of conclusion cards (auto-reorder on range change), match detail with full post-game review depth. Lane opponent hover popover on match rows. Live game view with Spectator-V5 data. **Profile** identity layer covers rank tiles, recent form, LP history, season history, pre-game ritual, now-playing, role strip, queue distribution, activity calendar, stats, duos, recap CTA. **Recap** sub-route at `/lol/$accountSlug/recap` (rank arc + headline champion + auto-picked top insight). **Per-view queue scope:** performance surfaces (Trends, ritual, recap, champions, role strip) consume the user's "serious queues" preference (default Ranked Solo + Ranked Flex; configurable via header `<SeriousQueuesSettings />` popover, persisted to localStorage); identity surfaces (recent form, now playing, queue distribution, activity calendar, stats bar, duos, recap rank arc) consume all queues. Match list owns its own queue filter UI for browsing.

## Recent arcs (2026-05-13)

### LoL image pipeline — bounded-CDN bundling (Phase 0 → 2)

Three-phase fix for flaky runtime image delivery via wsrv.nl, shipped over a week. Working note: [lol-image-pipeline.md](lol/lol-image-pipeline.md). Case study: [bundling-the-bounded-cdn.md](../case-studies/bundling-the-bounded-cdn.md).

**Phase 0 — splash-resolver per-probe timeout (`fd0754e`).** `splash-resolver.ts`'s `probe()` had no deadline, so a hung wsrv.nl connection blocked the whole fallback chain. Added `DEFAULT_PROBE_TIMEOUT_MS = 2000`; worst case bounded to `candidates.length * timeoutMs`. ~15 LOC, stopped the user-visible hangs immediately, bought time for the architectural fix.

**Phase 1 — build-time prefetch + manifest-first URL helpers (`cce4e00`, `7ca3c5f`, `1d457a3`).** New [scripts/refresh-lol-assets.mts](../../scripts/refresh-lol-assets.mts) (~700 LOC) downloads from CDragon + DDragon, transforms via Sharp, hashes, and emits ~9.7 MB of WebPs to `apps/web/public/lol/**` plus a `manifest.json` (schema v1) keyed by hash. Asset cache at `.cache/lol-images/`, gitignored. Coverage: 191 champions × 3 variants (square / card / backdrop), ~250 items, ~70 runes, ~30 summoner spells, 5 role-icon SVGs. `champion-summary.json` moved from runtime fetch to bundled. Theme/blurhash regen folded into the same script in one pass — supersedes the older `tools/champion-assets/` workspace, eliminates the desync risk. URL helpers in [`apps/web/src/lol/_shared/champion-icon.ts`](../../apps/web/src/lol/_shared/champion-icon.ts), `summoner-icon.ts`, item / keystone / summoner-spell icon components all check manifest first, fall through to the wsrv.nl chain on a miss. Defense in depth: the fallback chain is deliberately preserved so newly-released champions render correctly between the time they hit CDragon and the time the next refresh PR merges.

Four build-log surprises worth keeping:
- Script extension is `.mts`, not `.ts`. Repo root `package.json` has no `"type": "module"`; tsx defaults to CJS and refuses top-level await + `import.meta.url`. `.mts` forces ESM per file without touching `package.json`.
- `sharp`, `blurhash`, `tsx` installed at the workspace root, not in `apps/web`. pnpm hoisting unreliable for `sharp`'s native binary; colocating with the script that uses it is the only stable arrangement.
- First run wrote 6 MB of WebPs to `apps/web/lol/` (no `public/`). `path.join(root, "apps/web", "/lol/x")` silently drops `public/` because the leading slash makes the second arg absolute. The in-script "every manifest URL has a file on disk" assertion missed it because the assertion re-derived the disk path using the same buggy join. Fix: extract `urlPathToDiskPath` as the single mapping helper; the assertion holds the mapping accountable instead of duplicating it.
- CDragon `/latest/` URLs have no patch key — patch-bumps invalidate every cached entry transparently. Script treats `previousManifest.patch !== latest` as an implicit `--full` to drop all skip heuristics for that run.

**Phase 2 — daily GitHub Actions cron + auto-PR (`b5f10a8`).** [.github/workflows/refresh-lol-assets.yml](../../.github/workflows/refresh-lol-assets.yml) runs daily at 06:00 UTC + workflow_dispatch. `actions/cache@v4` keyed on `hashFiles('apps/web/public/lol/manifest.json')` — unchanged manifest = cache hit = no-op run. Script extended to emit `patch`, `additive`, `no-changes`, and a multiline `summary` to `$GITHUB_OUTPUT` (diff helpers in [refresh-lol-assets.mts:emitRefreshSummary](../../scripts/refresh-lol-assets.mts)). A gate step skips PR creation entirely when `no-changes=true`. peter-evans/create-pull-request@v6 opens a rolling `automated/lol-asset-refresh` branch; labels computed dynamically — always `automated:asset-refresh`, plus `automerge` only when `additive=true`. Reworks (touch existing files = `updated` bucket) fall to human review. Workflow matches existing [ci.yml](../../.github/workflows/ci.yml) conventions (`actions/checkout@v5`, `setup-node@v5` with `.nvmrc`, `corepack enable`). Permissions limited to `contents: write` + `pull-requests: write`; relies on default `GITHUB_TOKEN`. Playwright visual smoke test scoped and deferred — `verify:cc` catches the structural class of failures, anything beyond that waits for a real regression.

Arc closes the "the runtime CDN is in the render path" architectural problem opened by Phase 0. Cold profile load: 0 external image requests for any bundled asset. Manual work per Riot patch: open the auto-PR, hit merge (or none, for additive-only diffs).

## Recent arcs (2026-05-11)

### Empty-state pass (vnext #8)

`EmptyState` primitive in [components/empty-state.tsx](apps/web/src/components/empty-state.tsx) with 5 hand-rolled inline SVGs (matches, LP history, champion portrait, duos, live game). Calm/abstract style — 1px strokes, dashed accents, all driven by `currentColor` via `text-muted-foreground/40` on the wrapper. Rolled across 8 surfaces: matches list (queue-strand vs no-cache differentiated, "Clear queue filter" action on strands), profile LP history, champion detail, live game (not-in-game + game-over), champions list, trends page, recap rank arc, profile duos. Decision log: vnext-ideas.md.

### Recap champion splash polish

Root cause: section's stacking context only existed during the `whileInView` opacity animation (<1). Once it reached 1, the context dissolved and the `-z-20` local splash escaped to the body's stacking context, falling behind the global `SplashProvider`'s Ken Burns drift + brightness-0.7 filter — visible as "stretches then dims." Fix: `isolate` class forces a permanent stacking context. Also split section chrome: dropped section `bg-card/40`; added a separate chrome layer with complementary mask so the right side renders the splash undimmed while the left retains the card chrome. Converted backdrop from CSS `background-image` to plain `<img>` (motion's `initial` doesn't apply at first paint, causing an unstyled-frame flash). Final opacity 0.6.

### visx integration (vnext #6) — four surfaces in one session

Packages installed: `@visx/scale`, `@visx/group`, `@visx/responsive`, `@visx/heatmap`, `@visx/chord`, `@visx/brush`, `@visx/axis`, `@visx/shape`, plus `d3-sankey`. Surfaces:

- **Minute × matchup death heatmap** on Champion detail. `scaleBand` for X (minute buckets) / Y (matchup champions), `scaleLinear` for color intensity. Empty state via `ConclusionCard` if <5 matches with timeline.
- **Champion synergy chord** on Profile (`profile-synergy.tsx`). New backend endpoint `GET …/champion-pairs` aggregates per-match `(yourChamp, teammateChamp)`. Bipartite layout via `you:` / `them:` prefixed nodes in a symmetric matrix (asymmetric matrix collapsed teammate-side arcs to slivers — d3-chord sizes by row-sum). `TOP_PER_SIDE=6`, `MIN_RIBBON_GAMES=2`. Ribbon color = win rate, opacity = pair frequency.
- **LP history brush** (`profile-lp-history.tsx`). Hybrid Recharts + visx — main chart stays Recharts; visx `Brush` strip below for sub-range selection. Custom `renderBrushHandle` for visible drag affordance. visx's `<Brush>` owns internal selection state, so reset requires bumping a `brushKey` to force remount (not just clearing the React `brushDomain`). Y axis recomputes for the brushed window.
- **Build-order Sankey** on Champion detail (`champion-build-sankey.tsx`). New backend endpoint `GET …/champions/:championKey/build-flow` intersects timeline `ITEM_PURCHASED` events with `Match.items` final inventory to get the completion order of items the user kept. d3-sankey lays out columns (item 1 → item 2 → item 3); subtle node rects + `colorForLift()` color encoding (neutral grey within ±5pp of champion baseline WR, green/rose only for strong deviations) to suppress sample-size noise.

Pattern established: visx for non-stock viz, Recharts stays for stock cases (line/bar/radar with reference primitives). Decision log: vnext-ideas.md, library-shortlist.md.

## Recent arcs (2026-05-10, late session)

### Phase 6 + Trends T3.5/T3.7 cluster

`teamPosition` schema prereq (`MatchSummary` + `Match` model + mapper, Prisma migration `phase_6_match_team_position`) → `TrendWorstMatchup` + `TrendRolePerformance` ConclusionCards → `ProfileRoleStrip`. Shared `RoleIcon` loads CDragon position SVGs (`plugins/rcp-fe-lol-static-assets/global/default/svg/position-{top,jungle,middle,bottom,utility}.svg`) with hand-rolled inline SVGs as `onError` fallback. Decision log: views-roadmap.md.

### Magazine-grid reflow on Trends

Tiles declared as a single data array with per-tile `designPriority` + `active` predicates; insufficient-data tiles get a 1000-point penalty so they sink. `ConclusionCard` verdict cross-fade via `AnimatePresence mode="popLayout"`. `SampleSizeBadge` migrated to Motion `pathLength`. `grid-flow-row-dense` backfills holes left when span-2 tiles push to next row. Decision log: trends-rework.md.

### Profile pre-game ritual + Yearly recap route

Pre-game ritual section on Profile (form / after-last-game tilt / current-hour slot / suggested champion) anchored to serious-queues data. Recap sub-route `/lol/$accountSlug/recap` with three hero sections (rank arc, champion-of-the-year with splash backdrop, auto-picked top insight from tilt / streak / hour). Decision log: vnext-ideas.md.

### Duo / squad detection (vnext #1) v1

`GET /lol/.../duos` reads `MatchDetailCache.detail` for the user's recent matches, finds same-team puuids, aggregates by puuid (games / wins / top champion), filters at ≥ 3 games together, returns top 10. `ProfileDuos` renders top 3 between role strip and queue distribution; "you mostly queue solo" empty state when no recurring duo. Squad detection (3+ groupings), LP-overlay graphs, shared champion-pair stats, and match-list highlighting deferred. Decision log: vnext-ideas.md, match-depth-roadmap.md (D.10).

### Queue-scope reframe — global filter → per-view scope

Global header `<QueueFilter />` removed in favor of a `<SeriousQueuesSettings />` popover that drives a localStorage-persisted "serious queues" preference. Performance views consume `useSeriousMatches()` (default ranked solo + flex; user can include normal draft or drop flex). Identity views consume `useMatchWindow()` directly. Match list grew its own inline queue filter. Memory entry: `feedback_queue_scope_per_view.md`. Decision logs: views-roadmap.md, trends-rework.md.

### Per-view controls placement consolidated

Briefly tried a sticky-below-header slot for matches queue filter + champions sort/count via portal mechanism. Reverted — three sticky chrome layers (global nav + account header + sticky controls) was structurally too heavy. Settled on inline non-sticky controls at the top of each long-list page (Matches, Champions, Trends), all using the same `flex items-center justify-between gap-3` pattern. The "filter from deep scroll" friction is intentionally handed off to the **Cmd+K palette extension** (vnext top-10) — that's the right surface for filtering long lists without scrolling up. Decision log: vnext-ideas.md.

## Recent arcs (2026-05-10)

### Lane opponent hover popover

Match history rows now surface the lane opponent's champion name with a hover popover revealing the full opposing team roster. The popover (`match-list-row-popover.tsx`) is lazy-loaded via `React.lazy` + `Suspense` to keep the match list bundle tight. `match-row.tsx` wraps the vs-column in a Radix `HoverCard`; participant cards show champion icon and name for all five opponents.

### Live game view

Full spectator page at `/lol/$accountSlug/live` plus an in-game indicator chip in the account header.

**Backend:**
- `LiveGamePollerService` polls Riot Spectator-V5 every 60 s for all tracked accounts; results held in an in-memory `Map<puuid, PuuidEntry>`.
- On new game: async enrichment fetches rank (League-V4), champion mastery, and last-5 match form for whitelisted accounts (those in the DB). Enrichment writes into the cache entry incrementally as promises settle.
- SSE events `game-started` / `game-ended` emitted through the existing `MatchEventsService` Subject.
- New endpoint: `GET /lol/summoners/:region/:gameName/:tagLine/live`.
- `LiveMatch` and related types added to `@vyoh/shared`.

**Frontend:**
- `use-live-match.ts`: `useLiveGame` (TanStack Query, `refetchInterval: 30 s`) + `useLiveGameEvents` (SSE subscription, invalidates on game-started/ended events).
- `live.tsx`: two-team participant cards (champion image with wsrv.nl → raw CDragon fallback, summoner spell icons and keystone via DDragon URLs, rank badge, mastery, form pips for whitelisted accounts), bans strip, queue/map/mode header badges, auto-exit state when game ends.
- Compositional analysis: `useQueries` fetches CDragon role data for all 10 champions in parallel; Recharts `RadarChart` overlays blue/red team profiles across six axes (tank/fighter/mage/assassin/marksman/support).
- `live-game-chip.tsx` (in `_shared`): animated "In Game" link chip using `AnimatePresence` / `m.div`, placed in the account header beside the queue filter and account switcher so it's visible on all sub-tabs when a game is active.
- Summoner spell icons and keystone perk images switched from CDragon `rcp-be-lol-game-data` raw paths (both returned 404) to DDragon: spells use `cdn/{version}/img/spell/{SpellKey}.png` keyed via `useDDragonVersion()`; keystones use versionless `cdn/img/perk-images/{CamelCasePath}`.

## Recent arcs (2026-05-08, night session)

### Sticky nav bars + `<main>` scroll container

**Dual sticky navs, full-viewport-width:**
- `<Nav>` promoted from `relative` to `sticky top-0 z-50`
- Account header in `$accountSlug.tsx` escaped the `max-w-4xl` content column via `ml-[calc(50%-50vw)] w-screen`; inner `mx-auto max-w-4xl px-6` re-constrains content — same escape trick as the Nav itself
- `bg-background/50 backdrop-blur-md` on account header (slightly more transparent than Nav's `/60`)

**`<main>` as scroll container:**
- Module-level `mainScrollRef: { current: HTMLElement | null }` singleton at `lib/scroll-container.ts` — shared across all scroll consumers without React context
- `__root.tsx` restructured to `flex h-dvh flex-col overflow-hidden`; `<main>` gets `flex-1 overflow-y-auto [overflow-x:clip]` and holds `mainScrollRef`
- `[overflow-x:clip]` on `<main>` stops the `w-screen` account header from creating horizontal overflow on Windows (where `100vw` includes the scrollbar gutter)
- `useWindowVirtualizer` → `useVirtualizer` in `match-list.tsx`; `getScrollElement: () => mainScrollRef.current`; `scrollMargin` recomputed via `getBoundingClientRect()` diff against the container instead of `offsetTop`
- `scroll-to-top.tsx`, `active-match-context.tsx`, `match-list.tsx`, `$accountSlug.tsx` all migrated from `window.scrollY / scrollTo / addEventListener` to container equivalents
- `html, body { overflow: hidden }` in `index.css` prevents `<html>` from ever showing a scrollbar; this fixes the transient second scrollbar on tab transitions — AnimatePresence `mode="popLayout"` makes the exiting `m.div` `position: absolute` and without a positioned ancestor inside `<main>`, the containing block resolves to `<html>`, which the tall virtual list height then overflows

**Match list page size aligned:**
- `MATCHES_PAGE_SIZE` bumped 10 → 20 to match `INITIAL_VISIBLE = 20`, eliminating the eager second fetch that fired before any scrolling
- `REVEAL_INCREMENT` bumped 10 → 20 for symmetry

## Recent arcs (2026-05-08, evening session)

### Rate-limiter chain wedge — two compounding bugs

Match list stopped growing after ~30 min of uptime. `EXECUTING` counter on the chained Bottleneck climbed monotonically across cron ticks (20 → 1 → 2 → … → 34) without ever decrementing. Two interacting issues:

- Deadline abandonment was leaking Bottleneck slots. `Promise.race([queued, deadline])` rejects the caller's await but the limiter job stays scheduled; if the chain is wedged, the wrapped `fn` never runs and the slot never frees. Fix: short-circuit *inside* the wrapped callback so the slot drops the moment Bottleneck dispatches it.
- `updateSettings({ reservoir })` perturbs the `reservoirIncrease` ticker. Every successful response was calling `syncFromHeaders` → `updateSettings({ reservoir: target })`, nudging the ticker out of phase. Fix: drain via `incrementReservoir(target - current)`, the targeted operation that composes with the increase ticker.
- Added a periodic `logger.debug` of every limiter's counts + reservoir so the next regression is diagnosable from the log without re-instrumenting.

### Historical backfill worker

Cron used to fetch only the latest 20 matches per account, head-only. Match list capped at 20 forever. New `syncAccountHistorical` step runs alongside head sync per tick:

- Anchors on `min(playedAt)` from the DB. Time-anchored, not offset-anchored, so head churn (new games played between ticks) doesn't cause drift.
- Calls `getMatchIdsByPuuid({ endTime, count: 20 })` — Riot's exclusive `endTime` parameter returns matches strictly older than the boundary.
- When Riot returns a short page ("reached genesis"), persists `historicalDoneAt: DateTime?` on the `Summoner` row; the cron skips the call thereafter.
- 4 accounts × 21 calls/tick every 5 min stays well under the 100 req / 120 s app-slow ceiling. A 1000-game account fully backfills in ~4 hours of unattended uptime.

### Live SSE updates of new rows

Backfill events emit through a small `MatchEventsService` (`Subject<MatchUpdatedEvent>` + `forPuuid` filter). The `@Sse('matches/events')` controller route resolves the requested account to a puuid and merges filtered events with a 30 s heartbeat. The frontend `useMatchEventsSubscription` hook opens an `EventSource` at the `$accountSlug.tsx` layout and `queryClient.invalidateQueries` against `["lol", "matches-cached", …]` / `["lol", "matches-cached-infinite", …]` on `match-updated`. Push for *signalling*; pull (DB read via `/matches/cached`) for *content* — keeps the SSE schema decoupled from the row schema. Mounted at the layout, so the stream survives sub-tab navigation and tears down on account switch / unmount.

### Splash backdrop perf overhaul

Hover-driven flicker on a 4K monitor exposed five compounding issues in the splash backdrop pipeline.

- `filter: blur(5px)` on the splash `<img>` forced fullscreen re-rasterize each frame any transform animated. Replaced with a wsrv.nl proxy URL that bakes the blur into a small WebP (`?w=600&blur=1&output=webp&q=80`); the browser composites a pre-blurred bitmap with no live filter cost. CSS keeps only `saturate(0.92) brightness(0.7)` (cheap matrix filters).
- Cached blurhash decode in a module-scope `Map<hash, dataUrl>`. Replaces `react-blurhash` (per-mount canvas paint) with one decode per hash and a reused `<img>` element on subsequent champion swaps.
- `fetchPriority="low"` on the decorative backdrop image so it stops competing with LCP.
- `useIsPresent()` from motion settles the Ken Burns transform back to neutral on exit over the same 0.7 s as the parent opacity fade — stops the infinite repeat from continuing on outgoing layers during cross-fade.
- Hover-driven champion changes debounced 80 ms in `$accountSlug.tsx`. A quick mouse sweep over the match list no longer remounts the backdrop per row.
- Dropped the `new Image() + decode()` fade-in dance — `<m.img onLoad>` does the same job in less code.

Champion card thumbnails now also route through wsrv.nl: ~12× smaller (89 KB JPG → 7 KB WebP) and ~6× less decode work, with framing identical to the original CDragon centered crop. Both surfaces fall back to the direct CDragon URL via `<img onError>` if wsrv.nl ever fails.

Dep swap: `react-blurhash` → `blurhash` direct. New helpers in `champion-icon.ts`: `championCardSplashUrl`, `championBackdropSplashUrl`. Full rewrite of `splash-backdrop.tsx`; debounce in `$accountSlug.tsx`.

### Match-list scroll-restore + champion-card pop-in polish

Two related UX bugs surfaced in the same session.

**Scroll-restore was firing on every return to /matches.** `ActiveMatchProvider` wrote `scrollYRef` on row click and never cleared it, so any time `MatchList` mounted it ran the restore + 600 ms pin loop — including returning from /trends or /champions where the saved value was always stale. Compounded by TanStack Router's `scrollRestoration` being disabled (it interferes with `MatchList`'s manual restore on detail → list back-nav), every cross-tab transition just inherited the last document scroll position; clicking Trends from a deep position in the list dumped you partway down the shorter Trends page.

- Added `clearListScroll()` to `active-match-context.tsx`. A small `MatchListReturnReset` component lives inside the provider and clears `scrollYRef` + `activeMatch` whenever pathname leaves the matches subtree.
- `useLayoutEffect` on pathname in `AccountLayout` scrolls window to 0 on every cross-tab transition, with a single carve-out for detail → list back-nav so `MatchList`'s restore still wins. Effect order is bottom-up — `MatchList`'s restore `useLayoutEffect` runs first; the layout one short-circuits if it's a return-from-detail, otherwise scrolls.
- Renamed the local `const window = useCachedMatchesWindow(...)` to `matchesWindow` — was shadowing the global `window` and made the first `scrollTo` attempt typecheck against `UseQueryResult.scrollTo`, which doesn't exist.

**Champion cards popped in on slow loads.** Card thumbnails come from wsrv.nl over the network; on a cold cache or slow connection the image just snapped into place when it arrived.

- Per-card `loaded` boolean, image starts at `opacity-0` and transitions to `opacity-95` once `onLoad` fires. 300 ms transition for both first-load and instant cache hits, intentionally consistent.
- Boolean intentionally never resets on champion swap, so virtualizer-driven src changes mid-scroll keep the previous frame visible until the new image decodes — no flicker.
- Tinted placeholder behind the strip uses `color-mix(in oklab, var(--theme-color) 18%, transparent)` so a slow load hints at the champion's palette instead of empty space.

## Recent arcs (2026-05-08)

### Trends entrances

- summary cards count up (KDA, win rate, totals) via extended `count-up.tsx` with `decimals` support
- staggered Motion variants on summary container/cards
- KDA Recharts `Line` animates with `animationBegin: 480` / `animationDuration: 1800`
- queue chart converted from BarChart to donut PieChart with hover-driven center label (count + percentage), legend rows also drive `activeIndex`

### Champion sort selector + grid reorder

- new `champion-sort-selector.tsx` segmented control (Games / Win rate / KDA / Playtime) with sliding pill via `layoutId`
- `champion-table.tsx` adds `sort` prop and `sortStats()` helper; each `<m.li>` gets `layout` for physical reorder, no remounts

### Match-detail damage/gold bars

- `StatBar` with spring `scaleX 0 → target`, `transformOrigin: left`, staggered down each team
- damage normalized to match high; gold normalized to match high
- inline icons in `components/game-icons.tsx`: `CrossedSwordsIcon` (Lorc) and `TwoCoinsIcon` (Delapouite) from game-icons.net, CC BY 3.0
- `match-detail-view.tsx` no longer renders the header (now in `MatchHero`); just `TeamBlocks`

### Account switcher preserves sub-tab

- `account-switcher.tsx` reads pathname via `useRouterState`, picks `tabRoute` from `segment[3]` (`trends` / `champions` / `matches`)
- navigates to `/lol/$accountSlug/{tab}` with `search: (prev) => prev` so queue filter survives

### Loading states

- new shared `shimmer-block.tsx`, `loader.tsx` (uses `<output aria-label>` for biome a11y)
- `trends-skeleton.tsx`, `champions-skeleton.tsx` for data routes
- match list/detail skeletons already existed; this fills the gap on Trends/Champions

### Splash backdrop owner-ID race fix

- `splash-backdrop.tsx` adds owner-ID system: module-level `ownerSeq`, per-hook `ownerRef`, `activeOwnerRef`
- `clearChampion(owner)` early-returns if `activeOwnerRef.current !== owner`
- fixes race where AnimatePresence-delayed cleanup of the old route ran AFTER the new route's setter, blanking the splash

### Shared element list → detail morph

- whole-card morph via `layoutId={\`match-card-${matchId}\`}` on `match-row.tsx` + `match-hero.tsx`
- `active-match-context.tsx` scopes `layoutId` to the clicked row only (other rows don't animate); also owns scroll save/restore and `morphEpoch`
- `match-row.tsx` `onPointerDown`: `saveListScroll()` + `flushSync(() => setActiveMatch(match.matchId))`
- `MatchHero` matches the row exactly: `h-28`, same typography, same content layout
- hover split: `.themed-card` (base border) + `.themed-card-interactive:hover` (glow); `championCardBaseClassName` for hero (no interactive add-on)
- entrance opacity fade removed from `m.div` in `$accountSlug.tsx` — was washing out the morph; exit-only fade now

### Back-nav scroll restoration

- `match-list.tsx` reads `restoredScrollY` from `readListScroll()` in `useState` initializer (does NOT consume; multiple StrictMode mounts all restore the same value)
- `visibleCount` initialized to fit restored scroll: `Math.ceil((scrollY + innerHeight) / 124) + 4`
- `seenCountRef = useRef(restoredScrollY > 0 ? visibleCount : 0)` suppresses entrance stagger so the list doesn't slide down on back-nav
- `useLayoutEffect`: instant `scrollTo` + 600ms rAF pin loop fighting popLayout, then `setTimeout(bumpMorphEpoch, 32)` forces row remount so motion remeasures at correct scroll
- `useCachedMatchSummary(matchId)` in `use-matches.ts` searches infinite + windowed query caches so the hero renders instantly while detail loads
- removed `scrollRestoration: true` from `main.tsx` router config; it was overriding the manual restore

## Recent arcs

### Match detail focus mode

When on `/lol/$slug/matches/$matchId`, the queue filter, account switcher, and sub-tabs hide. They are replaced with a shadcn `Breadcrumb`:

```text
Matches › Aug 12 — Ahri
```

The breadcrumb springs in from the left and crossfades the dynamic label as `detail.data` lands. It uses `AnimatePresence mode="wait"` keyed on the label string.

### Queue filter

On `/lol/$accountSlug/*`, queue is both:

- a Riot Match-V5 query param passed through `RiotService.getMatchIdsByPuuid`
- a URL search param validated on the `$accountSlug` route

It persists across Matches/Trends/Champions tabs and account switching via:

- `search: (prev) => prev` on `<Link>`
- `useNavigate`
- query keys in `useMatches` and `useMatchesWindow`

`MATCHES_PAGE_SIZE = 20` limits per-fetch volume (aligns with `INITIAL_VISIBLE = 20` in `match-list.tsx`).

### Command palette

Cmd+K command palette using `cmdk` + custom Dialog primitives. It jumps to pages, accounts, or current-account tabs.

### Match list polish

- pointer-aware card tilt
- animated KDA tickers
- `useMotionValue` + spring
- `useReducedMotion`-aware

### Trends page

- win/loss streak badge computed from latest matches
- charting via lazy-loaded Recharts on the trends route
- separate windowed query + shared `MatchCountSelector` for 20/50/100 match windows

### Visual polish

- custom scrollbars
- noise/grain background
- mesh-gradient variant tried and rejected as too loud
- layout-id sliding indicators on top nav and LoL sub-tabs
- brand icons inlined from simple-icons
- skeletons with shimmer for match list and detail

### Splash backdrop

`SplashProvider` is hoisted to root so the backdrop survives route transitions. It includes mouse-tracked parallax and crossfades between champions.

### Item tooltips

Item tooltips show name, gold cost, and rendered Riot description markup with custom CSS for tags like:

- `<active>`
- `<passive>`
- `<attention>`

### Pagination

Match list uses `useInfiniteQuery` with:

- intersection-observer auto-load
- manual "Load more"
- separate windowed query for trends/champions

### Champion display names

`useChampionName` maps Match-V5 aliases to CDragon display names.

Fixes examples:

- `JarvanIV`
- `AurelionSol`
- `MonkeyKing`

### CDragon migration

Replaced pinned-version DDragon with `cdn.communitydragon.org/latest/...` so newer champions/items do not 404.

### Splash direction map

Per-champion flip map controls splash facing direction. Default is flip, with exceptions in `champion-direction.ts`.

## Important patterns to preserve

### Scope-keyed `AnimatePresence`

Top-level transitions are keyed on the first path segment in `__root.tsx`:

- `/`
- `/lol`
- `/steam`

This means Home ↔ LoL ↔ Steam animates, while sub-tab switches inside `/lol/$slug/*` do not re-key the whole layout.

Sub-tab transitions are handled separately inside `$accountSlug.tsx`.

### `SplashProvider`

`SplashProvider` wraps the whole app and exposes:

```ts
useSplashChampion(name)
```

The match-detail page sets the champion. The backdrop persists across navigation with a short grace period and crossfade between champions. This avoids flashing from unmounting the backdrop on each route change.

### `LazyMotion` features

`LazyMotion` uses `domMax` in `main.tsx`.

Do not downgrade to `domAnimation`. `layoutId` animations depend on `domMax`, including:

- sliding nav pill
- sub-tab underline
- count-selector indicator

### Test animation bypass

`count-up.tsx` has a `SHOULD_ANIMATE` bypass:

```ts
import.meta.env.MODE !== "test"
```

Preserve this. happy-dom does not reliably advance Motion timelines.

## Parked follow-ups

### API dist spec files

The build of the api puts spec files into `apps/api/dist/`.

This is cosmetic only. Specs are not imported by the runtime tree.

Possible future fixes:

1. give `swc` an `--ignore` in the scripts of `apps/api/package.json`
2. add an `exclude` to `apps/api/swc.build.json`
3. move tests to `__tests__/` directories

Defer until it actually bothers us.

### SSE / streaming for heavy backfills

When fetching a "Last 100 games" window for an account with little cache, the API currently fetches match details through the rate limiter and returns when all settle.

A better UX could stream progress via SSE:

```ts
{ matchId, status: "ready" | "failed" }
```

The web side could replace skeleton rows as each match lands.

This pairs well with:

- Bottleneck queue depth
- partial results
- optimistic UI
- global progress bar
- case-study write-up

Defer until the global bar feels insufficient.

### Redis + BullMQ

Still planned, not wired.

Add when historical backfill workers need a real queue. Do not add just because the architecture originally planned it.
