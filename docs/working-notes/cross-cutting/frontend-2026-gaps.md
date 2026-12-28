# Frontend-2026 KB gaps

**Status:** Active — 36 gaps across nine rounds of evaluation against `~/.claude/knowledge/frontend-2026/`. Picked up 2026-10-01 in this order: G (Gap 8, closed), H (Gap 9, shipped scoped), F (Gaps 6 and 7 shipped), Gap 5 (closed after the re-measure: Steam row hint fixed, LCP image discovery is the open lever), then D (Gap 3, custom RUM endpoint), shipped in three chunks and deployed 2026-10-01, with the nginx steps installed by hand and verified, and the Steam-row LCP re-measured on production (see Gap 5). Shipped without being recorded at the time, and reconciled the same day: Q and AA (2026-05-25), T (2026-05-26), BC (2026-06-14), AD and P (both with the [Start migration](tanstack-start-migration.md), 2026-07-27). Everything else open is listed per round in the bundling tables.

Companion to [tanstack-start-migration.md](tanstack-start-migration.md). That note covers the structural gap (CSR vs SSR for a public portfolio). This note covers the smaller, mostly-independent items that don't need to wait for the migration.

Sister file: [frontend-2026-sweep-queue.md](frontend-2026-sweep-queue.md) — tracks the **two-phase domain sweeps** across frontend-2026. This file ([frontend-2026-gaps.md](frontend-2026-gaps.md)) is one of the **Phase 1 outputs**: project-side adoption gaps surfaced by auditing this project against the KB. When a sweep also reveals that the KB recommendation itself is stale or missing newer alternatives, that goes into Phase 2 of the sweep (KB refresh), tracked in the sweep queue, not here.

---

## Gap 1 — Static `<head>` baseline — SHIPPED 2026-05-23

Shipped in `chore: add static head baseline, robots.txt, sitemap.xml` (c6c3720). Added description, OG title/description/url, theme-color, canonical, twitter:card to [index.html](../../../apps/web/index.html); created `apps/web/public/robots.txt` (with sitemap pointer) and `apps/web/public/sitemap.xml` (4 routes). OG image deferred until a marquee surface exists — placeholder would have been worse than absence.

**Follow-up — OG image — SHIPPED 2026-06-07 (different approach):** The static-screenshot path was replaced by the dynamic `/og/home.png` endpoint per [og-image-pipeline.md](og-image-pipeline.md). [index.html](../../../apps/web/index.html) now ships `<meta property="og:image">` + `og:image:width/height` + `twitter:image` pointing at the endpoint, all 1200×630. No committed PNG — every OG card renders dynamically per request.

**Current state:** [apps/web/index.html](../../../apps/web/index.html) carries charset + viewport + favicon + `<title>vyoh.gg</title>`. Nothing else. No description, no OG tags, no theme-color, no canonical, no `robots.txt`, no `sitemap.xml`.

**KB floor:** `13-seo.md` §1 — every public page ships with description, OG title/description/image, theme-color, canonical. `robots.txt` + `sitemap.xml` for indexable sites.

**Why it matters now even though Start is parked:** AI crawlers (ChatGPT-Search, Perplexity, ClaudeBot) lag JS rendering by 3–5 years per `13-seo.md` §8. Page-agnostic head fields are read from `index.html` directly on first crawl — they don't need SSR. The portfolio framing depends on these crawlers being able to read *something* the moment the site goes live.

**What changes after Start:** Per-route `<title>` and description come from each route's `head()` function. The static baseline (OG image URL, theme-color, default description) stays in the root document either way.

**How to apply:** One commit. Add the missing tags to [index.html](../../../apps/web/index.html). Create `apps/web/public/robots.txt` and `apps/web/public/sitemap.xml`. Generate an OG image (1200×630, can be a screenshot of `/` once a marquee surface exists; placeholder for now).

**Effort:** ~1h including OG image. Sub-session.

---

## Gap 2 — React Compiler on Vite — SHIPPED 2026-05-23

Shipped in `build: enable react compiler on the web build` (0e8800c). Note for future reference: `@vitejs/plugin-react` v6 dropped the inline `babel.plugins` option — wiring now uses `reactCompilerPreset()` from the plugin alongside `@rolldown/plugin-babel`. KB `04-react-internals.md` §10 still describes the v4/v5 API; flag this if the section is touched in the next sweep.

**Current state:** [apps/web/vite.config.ts](../../../apps/web/vite.config.ts) configures `@vitejs/plugin-react` without `babel.plugins`. React 19.2.5 is installed, so the runtime supports Compiler memoization primitives.

**KB floor:** `04-react-internals.md` §10 — React Compiler 1.0 is GA. On Vite, enable via `babel.plugins: ['babel-plugin-react-compiler']` inside the react plugin config.

**Why it matters now:** Owner is actively building MR2–MR4 and PN1–PN4 (per [open-work.md](../open-work.md)). Compiler removes the need to hand-write `useMemo`/`useCallback`/`memo` in those surfaces. Flipping it later still works but loses the leverage on everything written between now and then.

**Tension with Start:** None. Compiler config sits on the vite-plugin-react instance, which Start keeps.

**How to apply:** Add `babel-plugin-react-compiler` to `apps/web/package.json`, wire it into vite.config.ts, run `pnpm verify:cc`, spot-check one heavily-memoized surface (e.g. `MatchWindowProvider`) to confirm no regressions.

**Effort:** ~30 min + verify pass. Sub-session.

**Alternative considered and rejected (2026-05-23):** `@preact/signals-react` as a fine-grained re-render path. Rejected for the same reason `15-realtime-state-forms.md` §2.6 cites — the React adapter uses `useSyncExternalStore` + proxies and runs outside the React Compiler optimization path. Compiler is the project's bet; signals would compete with it, not complement it.

---

## Gap 3 — Web-vitals → backend RUM — SHIPPED 2026-10-01 (D1–D3)

**Promoted 2026-10-01**: launch fired the trigger, and the owner chose a custom endpoint over Sentry tracing. Sentry's browser SDK runs with tracing omitted, so nothing collects field vitals today. Three chunks:

- **D1 — ingest. Shipped 2026-10-01.** `POST /rum` in `apps/api/src/rum/` answers 204 and upserts each sample into `WebVitalSample`, keyed by web-vitals' own metric id, so a CLS or INP value re-reported on a later visibility change overwrites rather than counts twice (Prisma issues a native `ON CONFLICT … DO UPDATE`, so two beacons in flight do not race). The contract lives in `packages/shared/src/rum.ts`: the five metric names, ratings and navigation types mirrored from web-vitals 6, a mobile/desktop form factor, and the landing route as the reporter sends it, a route *template* (`/lol/$accountSlug/matches`). The table stores no IP, user agent or session; nginx's access log records the first two for this route as for every other.
  - **Why `text/plain`:** `navigator.sendBeacon` cannot post `application/json` cross-origin, because that type needs a preflight and a beacon never makes one. So the browser sends the JSON as text, which Nest's global parsers leave unread. `body-parser`'s `text()` plus a `JSON.parse` step run as module middleware for this one route, so no other route starts accepting a text body, and the global `ValidationPipe` then validates an object like any DTO. body-parser's own failures (413, 415, 400) keep their status in `FallbackExceptionFilter`, for every route since 2026-12-28. Until then that filter did not recognise http-errors, so this route re-threw them as `HttpException`s. A gzip body that inflates past the limit gets through nginx's size cap, so that path is reachable by anyone. `rum.http.spec.ts` is the api's first spec over real HTTP, with the production catch-all filter installed: the middleware is the part that would fail silently, and only a real request reaches it.
  - **What the DTO does and does not enforce:** the metric id's exact shape (it becomes the primary key), values within 0–600 000, and a route of at most 120 characters from a template's charset. It cannot tell a template from a pathname that happens to fit that charset (`/steam/game/570` passes), so D3 must display only routes the web's route tree knows.
  - **Bounds on an anonymous write:** a 4 kB body limit at nginx and again in the api, and two nginx zones on a case-insensitive `location ~* ^/rum/?$`. The match is a regex, not `= /rum`, because Express routes `/RUM` and `/rum/` to the same handler and an exact match let both fall through to `location /`'s 10 r/s and 1 MB body (found in review, confirmed in a container). `vyoh_api_rum` allows 2 r/min per address with a burst of 10; `vyoh_api_rum_all` allows 1 r/s for the whole site, because the per-address zone does nothing against a caller rotating IPv6 addresses. Behind both, an hourly `rum-prune` cron deletes samples past 90 days and anything past a 500 000-row ceiling (`RUM_MAX_ROWS`), so the table never runs more than an hour of capped inflow over it. It is the api's first retention job. Verified in `nginx:1.27-alpine` against the real config files with a stub upstream: `nginx -t` passes; `/rum`, `/RUM`, `/rum/`, `/Rum/` and `/rum?x=1` share one zone (11 × 204, then 429 across all of them); a 5 kB body to `/RUM` is a 413 at nginx; `/rumx` and other routes are untouched.
  - **Deploy — do not `cp` the vhost.** The migration applies at boot like every other. For nginx, follow the trap in [post-launch-ops.md § nginx zone names](../ops/post-launch-ops.md): certbot rewrote the installed `api.vyoh.gg.conf` to add TLS, so copying the repo's version over it drops TLS. Install `vyoh-cache.conf` to `conf.d/` (it declares both new zones), add the `location ~* ^/rum/?$` block to the installed vhost by hand, then `sudo nginx -t && sudo systemctl reload nginx`. **Done 2026-10-01**, ahead of the image deploy, and checked from the laptop before it: a 5 kB body to `/RUM` gave 413, twelve beacons gave 11 × 404 (the old api had no route yet) and then 429, and `/health` still gave 200. After the deploy, an empty `{}` gave 400, the table existed with 0 rows, and a real Firefox visit logged two 204s, the second a re-send of changed values on the next hide.
    - **Two things that will recur.** `deploy.sh`'s drift notice lists both files as `stale` after this kind of install, because a `git pull` on the laptop makes the shipped copies newer than the box edit. `sudo touch` on the two installed files quiets it. And a privileged check over plain `ssh vyoh '…'` can fail silently: `sudo nginx -T 2>/dev/null | grep -c vyoh_api_rum` printed `0` while the 413 and the 429 proved the block live, most likely because `sudo` had no terminal to prompt on and the redirect hid its error. Use `ssh -t`, or run the check in a session on the box.
- **D2 — the browser reporter. Shipped 2026-10-01.** [rum-reporter.ts](../../../apps/web/src/lib/rum-reporter.ts) subscribes to `lib/web-vitals.ts`'s existing pub/sub, keeps the latest value per metric id, and on `visibilitychange` → hidden and on `pagehide` beacons only what changed since the last beacon, one batch per navigation type (a bfcache restore starts new metrics under its own type). A value whose beacon the browser refuses stays pending for the next hide.
  - **Attribution:** every sample goes to the landing route's template, read once from `router.state` in the root layout's effect rather than through a `useRouterState` subscription, which would re-render the root on every navigation. LCP, FCP and TTFB only exist for the document load, and INP and CLS accumulate across the soft navigations after it, so the landing page is the only attribution the numbers support. The root's not-found match (`__root__`) is skipped because it names no page.
  - **Off the initial bundle:** the reporter is a dynamic `import()` after hydration, its own chunk, and production-only. That loses nothing, because `subscribeWebVitals` replays each metric's latest value to a late subscriber. Initial JS measured 253.06 / 255 kB with it in place. Skipped under `navigator.webdriver`, so this site's own headless probes stay out of the data.
  - **Verified end to end on a production build**, served by `server/index.ts` against a stub api that recorded `/rum` and proxied everything else to production. Headless Chromium and Firefox, with `webdriver` masked for the probe only, visited `/lol/vyoh/matches` at 1440 and `/steam/library` at 390. Each closed page produced one `text/plain;charset=UTF-8` beacon carrying the route template (the matches index route's id keeps its trailing slash, `/lol/$accountSlug/matches/`), the form factor and `navigate`. Chromium sent all five metrics. Firefox sent four, with no CLS, since it has no Layout Instability API. All four captured bodies pass the api's `RumBeaconDto` unchanged.
- **D3 — the read side. Shipped 2026-10-01.** `GET /rum/summary` answers a shared `WebVitalsSummary`: p75, sample count and good share per landing route, form factor and metric over the last seven days, for groups of at least five samples. It is one `percentile_cont` aggregate in Postgres rather than rows shipped to Node, so the cost of a public read does not grow with the beacon count, and the service holds the result for five minutes behind a matching `Cache-Control`. The cutoff is computed in SQL (`now() AT TIME ZONE 'UTC'`) against the UTC wall clock Prisma writes, because a `Date` parameter would go through node-pg's handling of naive timestamps, which applies the process's offset. Probed against the local Postgres with untyped `PREPARE` parameters, the way Prisma sends them, inside a rolled-back transaction: an 8-day-old row is excluded, a 3-sample group is dropped, and p75 matches the hand calculation (3062.5).
  - **The status-page card** (`status/field-vitals-card.tsx`) shows LCP, INP and CLS per page and device, each colored by web-vitals' own exported thresholds applied to the p75, with the good share and sample count beneath. FCP and TTFB are stored but not shown, because they explain an LCP rather than stand beside it. It lists only routes present in `router.routesById` (`Object.hasOwn`, not `in`), since the DTO cannot tell a template from any string in the same charset. An index route's trailing slash is dropped from the label.

**Original gap text (kept for the rationale):**


**Current state:** [apps/web/src/lib/web-vitals.ts](../../../apps/web/src/lib/web-vitals.ts) has pub/sub plumbing wired from [apps/web/src/routes/__root.tsx](../../../apps/web/src/routes/__root.tsx) (was `main.tsx` until the Start migration, 2026-07-26). Only `consoleReporter` subscribes. No POST, no persistence, no alerting.

**KB floor:** `14-observability.md` §5.5 — web-vitals pub/sub → custom backend pattern. Persist LCP/INP/CLS per page, per session, with attribution.

**Why it doesn't matter yet:** No real users. Pre-launch validation is synthetic (Lighthouse, [perf-baseline.md](perf-baseline.md)). Building a `/rum` endpoint + Postgres table + retention policy now buys nothing measurable.

**Why it's cheap to add later:** The publisher hook is already there. Adding a subscriber that POSTs to NestJS is ~30 lines; the API side is one controller + one table.

**How to apply:** Defer until post-launch. Promote to open-work.md once the site has weekly visitor numbers worth analyzing.

**Effort when triggered:** ~2h end-to-end (frontend subscriber + NestJS endpoint + Prisma migration + minimal status-page surface).

---

## Gap 4 — Three-tier error boundaries — app-root + widget tiers SHIPPED 2026-06-23

**Shipped 2026-06-23 (commit 1 of 2):** App-root tier now wraps `<RouterProvider>` in [main.tsx](../../../apps/web/src/main.tsx) (since the Start migration: [router.tsx](../../../apps/web/src/router.tsx)) with a static, provider-independent reload screen (`AppErrorFallback fullScreen`), catching router/provider crashes the in-tree `<Outlet>` boundary can't see. A `WidgetBoundary` primitive plus shared `AppErrorFallback` / `WidgetErrorFallback` live in [error-boundary.tsx](../../../apps/web/src/components/error-boundary.tsx); the widget tier is applied to the command palette and splash backdrop (fail-silent, `fallback={null}`). The pre-existing `<Outlet>` page-content boundary in [__root.tsx](../../../apps/web/src/routes/__root.tsx) was refactored onto the shared `AppErrorFallback` (visually identical). **Commit 2** added a `ChartBoundary` preset (compact "This chart is unavailable." fallback) wrapping all 11 Recharts/visx chart leaves at their call sites: LP history, damage radar, gold-lead, lane-phase, map overlay, review gold-diff, champion position + death-matchup heatmaps, KDA trend, the champion-page win-rate sparkline, and the live team-composition radar. One chart crashing now fails small (compact fallback in place) without taking its sibling charts or the rest of the route-content region down. `ChartBoundary` wraps at the call site so it also catches the chart component's own data-prep, not just its render subtree. Route tier SHIPPED 2026-07-27 with Start chunk 5 — router-level `defaultErrorComponent` + `defaultPendingComponent`, so a rejected loader fails the region instead of the document.

**Original audit state:** No React `ErrorBoundary` anywhere in the tree. TanStack Router's per-route `errorComponent` is mostly undefined. A crash inside Recharts, visx, or the splash backdrop today takes the entire app down to the SPA's blank fallback.

**KB floor:** `14-observability.md` §1.3 — three-tier boundaries: app-root (catches router itself), route-level (per section), widget-level (per fragile component, fails small).

**Tension with Start:** Route tier overlaps with Start's `RootDocument` and per-route boundaries. Rewriting `errorComponent` on 30+ routes now is wasted work because the route-tier API surface shifts when SSR lands.

**Recommendation: ship app-root + widget tier now; defer route tier into the Start migration chunks.**

- **App-root boundary** — wraps `<RouterProvider>` in [main.tsx](../../../apps/web/src/main.tsx). Catches router/provider crashes. Renders a static "something went wrong" with a reload button.
- **Widget tier** — small `<ErrorBoundary>` component used at fragile leaf sites: Recharts/visx wrappers, splash backdrop, command palette. Each falls back to a one-line "this section unavailable" without taking the page down.

Route tier folds into [tanstack-start-migration.md](tanstack-start-migration.md) chunks 2–4 (`errorComponent` per `_root`-style layout).

**Effort:** ~1h for the two-tier subset. Sub-session.

---

## Gap 5 — `fetchpriority="high"` on the *actual* LCP element (corrected 2026-05-22) — CLOSED 2026-10-01; the real lever is discovery

**Re-measured 2026-10-01 against production** with a headless Chromium LCP probe (PerformanceObserver, one cold context per route, 1440 × 900, no throttling, TTFB 0.16–0.20 s):

| Route | LCP element | Hint | LCP (cold) | Image request starts |
|---|---|---|---|---|
| `/` | the orb SVG | none, React preloads it | 2.56 s | 0.17 s (done by 0.88 s) |
| `/lol/vyoh` | identity-hero champion splash | `high`, the only one | 2.26 s | 1.30 s |
| `/lol/vyoh/matches` | decorative splash backdrop | `low`, deliberately | 2.05 s | 1.44 s |
| `/steam` | identity-hero game art | `high`, the only one | 1.14 s (warm) | — |
| `/steam/library` | a library row hero | `high` on **every** row (8) | 1.96 s | 1.21 s |
| `/steam/wishlist` | the intro paragraph | `high` on **every** row (43) | 0.34 s | — |

Three conclusions:

- **The hint was already right where it mattered.** `/lol/$slug` and `/steam` carry exactly one `high`, on their LCP image. The other four in-code `fetchPriority = "high"` sites are off-DOM `new Image()` prefetches of a panel destination's art (match-row, champion-table, profile-backdrop, splash-backdrop), deliberate and not competing with the page's own LCP.
- **The one misuse was the Steam row, fixed 2026-10-01.** `SteamGameRowShell` set `fetchPriority="high"` on every row, along with `loading="lazy"`. A `priority` prop now makes the first row eager and `high` and leaves every other row lazy at the default priority. On the branch dev server that took `/steam/library` from 8 to 1 and `/steam/wishlist` from 43 to 2, where the second is React 19's own `<link rel="preload" fetchpriority="high">` for the same image. The server renderer emits it for the wishlist, whose list is in the SSR shell, and has nothing to emit for the library, whose virtualized list only renders on the client. On the library the in-view rows are the same size, so LCP goes to whichever paints first. Eight hints could not pick one; one can. **Re-measured on production after the deploy, 2026-10-01**, with the same probe (cold, two runs each): `/steam/library` carries 1 `high` and `/steam/wishlist` 2, and the library's LCP element is now always the hinted first row. LCP itself did not move beyond run-to-run noise: 1.91–2.14 s desktop and 1.92–1.96 s mobile against 1.96 s before, with the image request still starting at 1.2–1.4 s. That is what the next bullet predicts. The hint now points at the right image; discovery is what costs the time.
- **Discovery, not priority, is what costs the image routes about a second.** None of the image LCP elements are in the server HTML. React 19 preloads the images that *are* in the shell (profile icon, rank emblem, orb), but the splash, the backdrop and the row heroes render only after hydration, so their requests start at 1.2–1.4 s against a 0.2 s TTFB. Getting the LCP image into the server render, or into a `head()` preload from loader data, is the lever. It is its own arc because the splash is a shell fixture (`SplashProvider`) with a visual-parity constraint, not a hint change. `/` is a third case again: the orb's bytes arrive by 0.88 s and it paints at 2.56 s, so its LCP is the entrance animation's delay, which no network hint can move.

**Original gap text (kept for the rationale):**

**Correction:** The original framing assumed the splash backdrop is the LCP hero. Reading [splash-backdrop.tsx:142](../../../apps/web/src/lol/_shared/assets/splash-backdrop.tsx#L142) shows it already carries `fetchPriority="low"` and renders at `opacity: 0.2` behind a blurhash placeholder. It is deliberately decorative — not the LCP candidate. Leaving it `low` is correct.

**Real gap:** No element in `apps/web/src` carries `fetchpriority="high"` (ugrep audit 2026-05-22). The actual LCP element on each top route hasn't been identified. Candidates per surface: profile name/headline strip on `/lol/$accountSlug`, the first match-card image on `/lol/$accountSlug/matches`, the home-page hero (TBD).

**KB floor:** `06-performance.md` §2 — biggest single LCP win on any image-heavy hero. Exactly one `fetchpriority="high"` per page; signals to the browser to deprioritize other resources.

**Tension with Start:** None. Image attribute survives the entry rewrite.

**How to apply:** Run Lighthouse on each of the marquee routes (`/`, `/lol/$accountSlug`, `/lol/$accountSlug/matches`, `/lol/$accountSlug/matches/$matchId`) to identify the LCP element. Add `fetchpriority="high"` to that element. Verify exactly one per page. This depends on the parked LCP re-measure in [perf-baseline.md](perf-baseline.md) running first.

**Effort:** ~30 min (identification + per-route changes + re-measure window). Slightly larger than originally estimated because the LCP elements are not yet known.

---

## Bundling and slotting

| Bundle | Gaps | Effort | Slot |
|---|---|---|---|
| ~~**A — head baseline + LCP fetchpriority**~~ | #1, #5 | ~1h | #1 SHIPPED 2026-05-23 (c6c3720); #5 CLOSED 2026-10-01 — re-measured, Steam row hint fixed, discovery is the open lever (see Gap 5) |
| **B — React Compiler** | #2 | ~30min + verify | SHIPPED 2026-05-23 (0e8800c) |
| **C — App-root + widget error boundaries** | #4 (app-root + widget) | ~1h | SHIPPED 2026-06-23 — app-root tier + widget primitives + palette/splash (commit 1, 2cbc25b3); `ChartBoundary` on 11 chart leaves (commit 2). Route tier (E) still folds into Start migration |
| ~~**D — RUM backend**~~ | #3 | ~2h | **SHIPPED 2026-10-01** — ingest, browser reporter and status-page card, see Gap 3 |
| **E — Route-tier error boundaries** | #4 (remainder) | folds in | Bundled into [tanstack-start-migration.md](tanstack-start-migration.md) chunks 2–4 |

Bundles A, B, C are independent and benefit the surfaces being built right now. None conflict with the parked Start migration.

## Triggers

- **A, B, C** — ready to land. No external gate. Pick up between other work.
- **D** — promote when the site has weekly visitor counts worth analyzing (post-launch; specific threshold TBD when launch happens).
- **E** — lands as part of `tanstack-start-migration.md` chunks. No separate tracking needed.

## Cross-references

- [tanstack-start-migration.md](tanstack-start-migration.md) — parent structural arc; E folds in here, A's per-route head story upgrades after this lands.
- [perf-baseline.md](perf-baseline.md) — owns the LCP re-measure that validates gap #5.
- [open-work.md](../open-work.md) — index entry under Adjacent maintenance / Cross-cutting.

---

## Round 2 — extended evaluation (2026-05-22)

Audit dimensions beyond the original 5 gaps: CSS modernization, library footprint, design-token wiring. Same recommendation shape (motivation / tension / effort / slot).

### Gap 6 — `color-scheme` declaration missing — SHIPPED 2026-10-01

**Shipped 2026-10-01** as `color-scheme: dark` on `.dark` in [index.css](../../../apps/web/src/index.css), plus a `<meta name="color-scheme" content="dark">` in the root `head()` so the canvas is dark before the stylesheet arrives. The value is `dark` rather than the `light dark` this gap prescribed, because `<html>` carries `.dark` unconditionally (the app is dark-only): `light dark` would let a light-mode OS paint native controls light on a dark page, which is the bug. A headless probe of the same controls on the app's background in Chromium and Firefox showed what changes: unchecked native checkboxes (serious-queues settings, Steam preferences, the admin dialog) go from white squares to dark ones, and on the two without an `accent-*` class Chromium's checked tick moves to its dark-mode blue. The audio-volume range keeps its `accent-primary` thumb and fill; only the unfilled track, which `accent-color` does not reach, follows the scheme. Search, number and `<select>` fields barely change, because their backgrounds are already transparent.

**Original gap text (kept for the rationale):**

**Current state:** [apps/web/src/index.css](../../../apps/web/src/index.css) sets `:root` and `.dark` design tokens in OKLCH but never declares `color-scheme`. Class-based dark mode (`@custom-variant dark (&:is(.dark *))`) handles the manual toggle.

**KB floor:** `01-css-and-styling.md` §3.4 and `02-design-systems.md` §4 — `color-scheme: light dark` on `:root` is the opt-in for native form-control dark variants (checkbox tinting, file inputs, native scrollbar) and the trigger for `light-dark()` to resolve correctly. Pattern C ("manual override beats prefers-color-scheme"): `color-scheme: light dark` on `html`, conditional override via `html[data-theme="dark"] { color-scheme: dark }`.

**Why it matters:** Native form controls render in light-mode styling regardless of `.dark` class. The custom scrollbar in [index.css:255](../../../apps/web/src/index.css#L255) already paints over the native scrollbar, but checkboxes (Radix `@radix-ui/react-checkbox` is in deps), date pickers, and any future native input will render mismatched.

**Tension with current setup:** None. `color-scheme` is additive — class-based dark mode keeps working.

**How to apply:** One line in [index.css](../../../apps/web/src/index.css) `@layer base` or in `:root`: `color-scheme: light dark;`. Optionally pair with `.dark { color-scheme: dark; }` for explicit override.

**Effort:** ~5 min. Folds into Bundle A or ships standalone.

### Gap 7 — Container queries unused (0 sites across 509 ts/tsx files) — PILOT SHIPPED 2026-10-01

**Pilot shipped 2026-10-01** on `SteamGameRowShell` ([steam-game-row.tsx](../../../apps/web/src/steam/_shared/steam-game-row.tsx)), the row both `/steam/library` and `/steam/wishlist` render. Its seven `sm:` steps (height, padding, wordmark size, logo bounds, meta and trailing positions) became `@xl:` (36rem) against an `@container` wrapper. The threshold is today's step re-expressed: in the public view both routes render the row at viewport − 68 px (the owner's wishlist row is narrower by its hide button), so `sm` at 640 was a 572 px row and `@xl` steps at 576. Prod-vs-branch screenshots of the first row are identical at 1440 and 390.

**No mis-layout existed to fix, so the pilot is architectural.** Three candidates were checked and failed. The wishlist list is the page's main column, not a narrow panel. The slide panel (`max-w-4xl`) would mis-key `lg:`/`xl:` classes, but no panel content uses any. And the portrait's chip band, which the portrait note describes as CSS columns, is a grid of rows now ([chip-band.tsx](../../../apps/web/src/steam/portrait/chip-band.tsx)). The Steam row won as the one shell rendered by two routes.

What the pilot established, for the next one:

- **The query container is a wrapper, never the element being sized.** An element cannot query itself, and the row's height step lives on the card, so the shell gained one `<div className="@container">`. No consumer passed `className`, so nothing outside moved.
- **Any JS that hardcodes a CSS breakpoint has to move to the same key.** `library-list-virtual` feeds TanStack Virtual a static row height, picked by `useMediaQuery("(min-width: 640px)")`. Left alone, it would disagree with a container-keyed row. It now reads the `<ul>`'s own width in a layout effect plus a `ResizeObserver`, since rows span the list edge to edge, against `ROW_WIDE_MIN_REM = 36`. The threshold is in rem and resolved against the root font size, because that is what the container query's rem follows. The read has to happen before paint, which is why the existing `useElementWidth` (it measures in an effect and reads 0 first) does not fit. And the first commit still guesses from the viewport (`(min-width: 40rem)`, the old query): the parent's back-nav restore reads that commit's list height before any measurement can land, so a default of 0 would clamp a saved position near the end of the list.
- **TanStack Virtual does not rebuild on a changed `estimateSize`.** `getMeasurementOptions` memoizes on count, padding, `scrollMargin`, key and lanes, not on the estimate. So this was already broken on production before the pilot: a resize from 700 to 600 px left 152 px rows on the 168 px stride, with 16 px gaps (probe 2026-10-01). The opposite direction, including a phone rotating to landscape, overlapped them. The list now calls `virtualizer.measure()` in a layout effect when the height tier changes. Verified in headless Chromium and Firefox against the production api: row height and stride agree at 390 / 600 / 643 / 645 / 700 / 1440 and across live resizes in both directions.

**Found, not fixed:** the library list's first-paint cascade (`data-mount-stagger` on the first eight rows) never paints on production. A MutationObserver probe on 2026-10-01 counted zero stamped rows at 1440 and 390. `scrollMargin` is set in a layout effect on every mount, React flushes passive effects before that sync re-render, and the effect that clears `isInitialMountRef` runs first, so the second commit renders unstamped before anything paints. The tier state here is seeded from the viewport precisely so the pilot adds no second re-render of its own.

**Not converted, deliberately:** `library-grid-virtual` still picks its lane count from the viewport, and nothing else in the app moved to container queries. Extend the pattern when a component is actually placed in a second width context, not in a sweep.

**Original gap text (kept for the rationale):**

**Current state:** `ugrep -r "@container|container-type|cqi"` returns zero hits. All responsive layout in the app is viewport-keyed via Tailwind breakpoint utilities (`md:`, `lg:`, etc.).

**KB floor:** `01-css-and-styling.md` §2.2 — container queries are Newly Available since Sept 2023, supported in Chrome 105+ / Safari 16+ / Firefox 110+ (~95% global). "Viewport breakpoints describe a page; container queries describe a component." For a component-heavy product where the same `MatchCard` or `ChampionCard` is dropped into varying parent widths (profile vs. account-list vs. modal), container queries are the architectural fit.

**Why it matters:** The component-driven shape of this codebase (match cards, chart panels, profile blocks reused across surfaces) is the exact case the feature exists for. Viewport breakpoints force the same component to "look right at 1280px" rather than "look right when the column I'm in is 28rem wide." This is the dominant cause of subtle layout breakage when a component is reused in a new context (e.g. a future TFT match card placed in a denser grid).

**Tension with Start:** None.

**How to apply:** Land on one concrete case first — proposed: match-card switching to single-column when the parent column is narrow (e.g. when shown in a future side-by-side compare view). Add `container-type: inline-size` + named container on the parent grid, write the @container rule. Don't bulk-convert; let it prove itself first.

**Effort:** ~1h for one demonstrable case + a working-note entry establishing the pattern. Sub-session.

### Gap 8 — Three charting stacks, no decision tree — CLOSED 2026-10-01

**Closed 2026-10-01** without new work of its own: Gap 36 (Round 9) wrote the decision rule into [library-shortlist.md § Data visualization](library-shortlist.md) on 2026-06-14, and the shared theming source this gap asked for is V8's [chart-palette.ts](../../../apps/web/src/lib/chart-palette.ts), already required by the Charts row in [repo-conventions-web.md](../../repo-conventions-web.md). The only edit was a sentence in the shortlist pointing at that row. The token named below (`--chart-1`..`--chart-5`) is not the source; the semantic win/loss hex is deliberate, per Round 9's non-gaps.

**Original gap text (kept for the rationale):**

**Current state:** Recharts in 12 files (e.g. `MatchGoldLead`, `TrendKda`, `MatchLanePhase`), `@visx/*` in 11 files (chord, brush, heatmap, sankey, hexbin scales), `d3-hexbin`/`d3-sankey` directly in 2 files. All three carry independent D3 dependency trees.

**KB floor:** No KB rule against multi-library charting — Recharts and visx serve different needs (Recharts: high-level declarative chart components; visx: low-level composable primitives where Recharts can't reach; d3-*: shape-specific layouts).

**Why it matters:** The library footprint is justified per-case, but there's no written rule for "when do I reach for which?" — meaning the next chart added uses whichever was top of mind. Over time this drifts toward inconsistent chart styling (axis treatment, tooltip behavior, color tokens) across the dashboard.

**Tension with Start:** None.

**How to apply:** Add a decision-tree section to [library-shortlist.md](library-shortlist.md): Recharts for standard chart shapes (line/bar/area/composed); visx when you need a primitive layout Recharts doesn't ship (chord, brush, heatmap, custom hexbin); d3-* only as visx auxiliary or for one-off layouts. Document one shared theming source (the OKLCH `--chart-1`..`--chart-5` tokens) and require new charts to pull from it.

**Effort:** ~30 min docs only, no code. Sub-session.

### Gap 9 — Mixed Radix import style (umbrella + scoped) — SHIPPED 2026-10-01

**Shipped 2026-10-01**, scoped as planned: six `ui/` files (`button`, `breadcrumb`, `select`, `separator`, `dropdown-menu`, `navigation-menu`) take namespace imports from their own `@radix-ui/react-*` package, five scoped deps replace `radix-ui`, and the lockfile shed ~40 primitives nothing imported. Three things worth keeping:

- **The scoped direction fights the generator.** `components.json` is on shadcn's `radix-nova` style, which emits umbrella imports, so a component added with `shadcn add` arrives importing `radix-ui` and has to be rewritten to the scoped form, with its package added. The owner chose scoped anyway, since 151 files already imported that way against the umbrella's 6.
- **Pin `@radix-ui/react-slot` exactly, never with a caret.** Radix pins its internal deps exactly (`react-primitive@2.1.8` and `react-dialog@1.1.21` both want `react-slot` `1.3.1`), and the umbrella's lockstep is what kept a direct import on the same copy. `^1.3.1` resolved to 1.3.3, which `cmdk` had only ever pulled into a lazy chunk, and put a second Slot into the initial JS for +1.5 kB gzipped. Any new direct scoped dep should match the version the other primitives resolve, which `pnpm why` shows.
- **Initial JS stands at 253.47 / 255 kB gzipped, +0.72 kB on main, with identical modules.** The entry chunk's source list is unchanged and its raw size 25 B *smaller*. Rollup placed the navigation-menu block elsewhere in the chunk, and the new order compresses worse. That is gzip noise rather than code, but the budget has 1.5 kB of headroom left, and the next addition to the entry chunk should expect to pay for it.

**Original gap text (kept for the rationale):**

**Current state:** 103 files import via scoped packages (`@radix-ui/react-tooltip`, `@radix-ui/react-dialog`, etc.); 4 files import via the umbrella metapackage (`import { Slot } from "radix-ui"` in [button.tsx](../../../apps/web/src/components/ui/button.tsx#L2) and [breadcrumb.tsx](../../../apps/web/src/components/ui/breadcrumb.tsx#L1); similar in `separator.tsx`, `select.tsx`). Both `radix-ui` (umbrella) and 5 individual `@radix-ui/react-*` packages are in [package.json](../../../apps/web/package.json) dependencies.

**KB floor:** No direct KB rule, but `07-build-tooling.md` covers treeshaking ergonomics — duplicate dependency entries with overlapping graphs are the typical source of "why is this transitive in my bundle twice."

**Why it matters:** The umbrella `radix-ui` package re-exports the individual primitives; treeshaking generally avoids double-bundling, but having both makes the dependency graph harder to reason about and adds a Tier-2 indirection step (umbrella → individual). The 4 umbrella sites came from shadcn templates that ship with the umbrella pattern; new code in this repo standardized on scoped imports.

**Tension with Start:** None.

**How to apply:** Migrate the 4 umbrella sites to scoped imports — `@radix-ui/react-slot`, `@radix-ui/react-separator`, `@radix-ui/react-select` (already in package.json or add). Remove `radix-ui` from dependencies. Verify with `pnpm verify:cc`.

**Effort:** ~20 min. Sub-session.

### Round 2 bundling

| Bundle | Gaps | Effort | Slot |
|---|---|---|---|
| **F — `color-scheme` + container-query pilot** | #6, #7 | ~1h | #6 **SHIPPED 2026-10-01** (`dark`, not `light dark`); #7 pilot **SHIPPED 2026-10-01** on the Steam row shell |
| ~~**G — Charting decision tree (docs)**~~ | #8 | ~30 min | **CLOSED 2026-10-01** — covered by Gap 36 + V8, see Gap 8 |
| ~~**H — Radix import consolidation**~~ | #9 | ~20 min | **SHIPPED 2026-10-01** — scoped; pin `react-slot` exactly, see Gap 9 |

### Round 2 non-gaps (worth knowing, no action)

- **Test coverage** — 220 test files across 509 source files (~43%) with vitest threshold at 93% in [vite.config.ts:72](../../../apps/web/vite.config.ts#L72). KB §10 floor is met or exceeded.
- **`light-dark()` adoption** — current class-based dark mode works; switching would collapse the two `:root` blocks but loses nothing functional. Defer unless [color-scheme] gets revisited.
- **`tw-animate-css` + Motion coexistence** — 36 files use `animate-in`/`fade-in`/etc. classes from `tw-animate-css`; 159 use Motion. Clean split: tw-animate-css for dialog/popover enter-exit conventions shipped by shadcn; Motion for richer choreography. Worth a one-liner in [motion-backlog.md](motion-backlog.md) so contributors don't reach for the wrong one.

---

## Round 3 — CSS architecture + head/meta deep sweep (2026-05-23)

Audit focus: stylesheet structure ([apps/web/src/index.css](../../../apps/web/src/index.css)) and [apps/web/index.html](../../../apps/web/index.html) against `01-css-and-styling.md` §2 (cascade layers, subgrid, scope) and `13-seo.md` §2-3 (head baseline beyond OG). All five gaps below were missed by Rounds 1–2.

### Gap 10 — No `@layer` cascade layers; custom styles override Tailwind silently

**Current state:** `index.css` imports Tailwind, tw-animate-css, and shadcn at the top, then declares custom CSS (keyframes, `.item-tooltip-body` rules, scrollbar styling, root tokens) outside any `@layer`. Unlayered styles win over anything in a named layer, so handwritten CSS quietly beats Tailwind utilities at equal specificity.

**KB floor:** `01-css-and-styling.md` §2.1 — `@layer reset, base, components, utilities` is the 2026 default. Tailwind v4 already ships its styles inside named layers; user styles outside `@layer` are an implicit override the next contributor won't expect.

**Why it matters:** When `text-wrap: pretty` lands on `p` in globals (per [quick-wins.md](quick-wins.md)) and a Tailwind utility on a specific `<p>` should override it, the unlayered global wins. Same for `@keyframes` name collisions and any future component-scoped style.

**Tension with Start:** None.

**How to apply:** Wrap the existing custom declarations in `@layer base { ... }` (root tokens, keyframes, scrollbar styles) and `@layer components { ... }` (item-tooltip-body donut). One edit, mechanical.

**Effort:** ~20 min. Sub-session.

### Gap 11 — Subgrid unused (0 hits across the app)

**Current state:** `ugrep -r "subgrid"` returns zero hits. Card grids and stat rows use independent grids per row, which forces width gymnastics to align columns across cards.

**KB floor:** `01-css-and-styling.md` §2.3 — subgrid is Baseline 2023 (Safari 16, Chrome 117, Firefox 71). Inherits parent track sizing into a nested grid; lets a row of cards share column gutters with the page grid without duplicating the column definitions.

**Why it matters:** The match-card grid is the obvious case — the timestamp/champion/score/KDA columns currently rely on hard min-widths. With `grid-template-columns: subgrid` on the card, every card aligns to the outer page grid for free, and the columns collapse in lockstep on narrow viewports.

**Tension with Start:** None.

**How to apply:** Pilot on match-list card rows. Define the outer grid columns on the list container, set `grid-template-columns: subgrid` on each card's grid. Don't bulk-convert; demonstrate the pattern once and reference it from [repo-conventions.md](../../repo-conventions.md).

**Effort:** ~1h for the pilot + working-note entry. Sub-session.

### Gap 12 — `@scope` donut for `.item-tooltip-body` descendant rules

**Current state:** [index.css:78-118](../../../apps/web/src/index.css#L78) carries descendant rules (`.item-tooltip-body img`, `.item-tooltip-body strong`, `.item-tooltip-body em`, `.item-tooltip-body keyword`) — textbook descendant selector tooltip styling.

**KB floor:** `01-css-and-styling.md` §2.5 — `@scope (.item-tooltip-body)` scopes following rules to descendants of the root and clips the cascade. Same semantics as descendant selectors but lower specificity and explicit boundary; pair with `@scope (.x) to (.y)` for donut shapes.

**Why it matters:** The current descendant rules style any `<strong>` anywhere inside an item-tooltip-body, including nested tooltips or future rich-description embeds. `@scope` with a `to` boundary stops bleed at e.g. a nested `.tooltip-quote` block.

**Tension with Start:** None.

**How to apply:** Convert the four `.item-tooltip-body X` rules to one `@scope (.item-tooltip-body) { ... }` block. Add a `to (.tooltip-quote)` boundary if/when richer tooltips land.

**Effort:** ~15 min. Sub-session. Pair with Gap 10.

### Gap 13 — Head baseline extras beyond OG (preconnect, preload, font-size-adjust, JSON-LD)

**Current state:** Gap #1 covers description / OG / theme-color / robots / sitemap. Three further baseline items missed:

1. **`<link rel="preconnect">` for the API origin** — every page makes API calls; the TCP+TLS handshake fires on first request rather than at HTML parse time.
2. **`<link rel="preload" as="font">` for the Geist variable font** — `@fontsource-variable/geist` is loaded via CSS `@font-face` from `_imports`, so the browser discovers it after first paint. Preload moves it to the document head.
3. **JSON-LD `Person` schema in `index.html`** — `13-seo.md` §3 — recruiters' AI tooling reads structured data; for a personal portfolio, a single `<script type="application/ld+json">` with `Person`, `jobTitle`, `url`, `sameAs` is the highest-leverage SEO addition for a one-owner site.

`font-size-adjust: 0.5` on `html` is a fourth small win — prevents fallback-font-swap layout shift if the variable font load is slow.

**KB floor:** `13-seo.md` §2-3 and `06-performance.md` §1.3.

**Tension with Start:** None — all four ride in static `index.html`.

**How to apply:** Add to [index.html](../../../apps/web/index.html) at the same time as Gap #1's bundle.

**Effort:** ~20 min on top of Bundle A. Sub-session.

### Round 3 non-gap: weird-for-2026 patterns to clean opportunistically

These aren't blocking gaps — they work today — but they read as odd to a 2026 reviewer and are cheap to fix when the file is open for other reasons. Not worth a dedicated commit each; fold into the next edit touching the same file.

- **`@theme` declared twice** — [index.css:13](../../../apps/web/src/index.css#L13) and [index.css:137](../../../apps/web/src/index.css#L137). Consolidate to one block.
- **Doubled scrollbar styling** — both `scrollbar-color` / `scrollbar-width` (standard) and a full `*::-webkit-scrollbar` block ([index.css:255](../../../apps/web/src/index.css#L255)). All supported engines ship the standard properties in 2026; the webkit pseudo-elements are redundant. Drop the webkit block.
- **`shadcn` CLI in `dependencies`** — [package.json:50](../../../apps/web/package.json#L50). It's a CLI tool used at install/scaffold time only; belongs in `devDependencies`. Ships in the runtime bundle resolution graph as-is.
- **`@import "shadcn/tailwind.css"`** — non-standard import path. Confirm whether this resolves to anything used (shadcn CLI doesn't publish a `tailwind.css` export); if not, drop the import.

### Round 3 bundling

| Bundle | Gaps | Effort | Slot |
|---|---|---|---|
| **I — `@layer` + `@scope` cleanup** | #10, #12 | ~35 min | Ship now, single commit |
| **J — Subgrid pilot on match-list** | #11 | ~1h | Ship now, separate commit |
| **K — Head baseline extras** | #13 | folds into A | Ship with Bundle A |
| **L — Weird-for-2026 cleanups** | (non-gap) | opportunistic | Fold into next edit touching index.css / package.json |

---

## Round 4 — realtime / state / forms pass (2026-05-23)

Audit focus: `15-realtime-state-forms.md` against the project's current state-management, realtime, and forms usage. Surfaced from the KB refresh session tracked in [frontend-2026-kb-refresh-queue.md](frontend-2026-kb-refresh-queue.md). Most §15 slots map to "no change, document the rationale" — captured in [library-shortlist.md § State / realtime / forms](library-shortlist.md) — but one ship-now item:

### Gap 14 — TanStack Query `staleTime` per-query overrides for static patch-keyed metadata — SHIPPED 2026-05-23

Largely already in place from the LoL static-metadata arc (2026-05-21); the audit's "zero per-query overrides exist" assertion was wrong. Most patch-keyed hooks (`useLolStatic` bundle, `useRankedEmblemYear`, `useDDragonVersion`, `useAbilityDescription`, `useMatchDetail`, `useMatchTimeline`) were already at `staleTime: Number.POSITIVE_INFINITY`. The one remaining patch-keyed-immutable hook still at the global 60s default — [usePatchChanges](../../../apps/web/src/lol/patches/use-patch-changes.ts) (PN3 patch-notes tab) — was switched in `perf: pin per-version patch changes query to staleTime infinity` (c68026a). `usePatchList` and `useCurrentPatchChanges` are intentionally left at 60s because they shift when a cron detects a new patch — Infinity would mask that.

**Current state:** [apps/web/src/main.tsx:43-55](../../../apps/web/src/main.tsx#L43-L55) sets a sensible global default (`staleTime: 60_000`, `refetchOnWindowFocus: false`, retry policy with 4xx short-circuit). However, zero per-query overrides exist anywhere in `apps/web/src` — every query inherits the 60s default, including static metadata families that change only with a patch bump.

**KB floor:** `15-realtime-state-forms.md` §2.1 — "the project-wide `staleTime` (default `0` is wrong for almost every app — pick 30s–5min based on the data shape)". The follow-on guidance: per-query overrides for data classes that diverge from the global default.

**Why it matters:** Static metadata families in this app — champion id↔name bundle, item descriptions, ability descriptions, rune/spell metadata, rank emblems — all carry the current patch version in their cache key (LoL static-metadata arc shipped 2026-05-21). The cache key changes if and only if the patch changes. With the global 60s default these queries silently re-fetch on every tab focus / route revisit after 60s, even though the data is provably unchanged until the next patch.

For patch-stable data, `staleTime: Infinity` (or a multi-hour value paired with `gcTime`) is the honest setting — the cache key carries the freshness invariant; `staleTime` should match.

**Tension with Start:** None. Per-query overrides survive the SSR loader migration unchanged; loaders prime the cache with the same query options.

**How to apply:** One commit. Identify the static-metadata query hooks (likely in `apps/web/src/lol/champions/`, `apps/web/src/lol/items/`, `apps/web/src/lol/_shared/`) and add `staleTime: Infinity` to their `useQuery` configs. Spot-check one route's network panel before/after — the focus-refetch on these queries should disappear. Reference: KB §2.1 advice on per-query overrides for data with diverging staleness.

**Effort:** ~30 min including audit + verify pass. Sub-session.

### Round 4 bundling

| Bundle | Gaps | Effort | Slot |
|---|---|---|---|
| **M — Static metadata `staleTime: Infinity`** | #14 | ~30 min | SHIPPED 2026-05-23 (c68026a); most hooks were already pinned by the 2026-05-21 static-metadata arc |

### Round 4 non-gaps (worth knowing, no action)

- **No client-state library needed.** Zustand / Jotai / Valtio / Legend-State all parked with explicit triggers — see [library-shortlist.md § State / realtime / forms](library-shortlist.md). React state + Context (`SplashProvider`, `CommandPaletteProvider`) covers the app today; no surface has hit the "persisted + cross-component + selector-shaped state" threshold.
- **No form library needed yet.** No client forms exist. Upcoming form-shaped surfaces (status-page admin POST buttons, owner-auth OAuth redirect) are single-button or redirect flows, not form-library territory. Pick is **react-hook-form + zod** when the first ≥3-field validated surface lands; TanStack Form deferred to "2+ surfaces would benefit."
- **No sync engine needed.** Convex / Zero / Triplit / Jazz / InstantDB / ElectricSQL / TanStack DB all parked. Riot/Steam APIs are server-truth; the read-only-portfolio framing has no offline-first stakes. Triggers to reconsider: offline-first becomes a requirement, multi-user shared-state surface lands, or collaborative annotations.
- **SSE for [live-presence-chip.md](live-presence-chip.md) is the right call.** Already cited in the plan; reaffirmed against KB §1.2. WebTransport (now Baseline as of April 2026) is overkill for one-way presence push — SSE wins on simplicity.

---

## Round 5 — frameworks pass (2026-05-23)

Audit focus: `05-frameworks.md` against the project's TanStack Router / Vite SPA shape. The structural framework-choice question (SPA → SSR via TanStack Start) is already owned by [tanstack-start-migration.md](tanstack-start-migration.md) — Round 5 does **not** re-litigate it. Instead it audits the project's adoption of the TanStack Router idioms the KB rubric calls out as best-in-class: typed search params (strong adoption, no gap), route loaders (zero adoption, Gap 15), per-route `head()` for SEO (one site, Gap 16). Both ship-now gaps are migration-safe — they are exactly the surfaces the eventual Start migration will lift, so doing them now de-risks the migration rather than creating throwaway work.

### Gap 15 — Route loaders are unused; every route does render-then-fetch via Query hooks — SHIPPED (pilot 2026-07-26, fan-out 2026-07-27)

**Pilot landed 2026-07-26**, with one deliberate deviation from the spec below: the loader calls `prefetchQuery` and returns `void`, it does **not** `await ensureQueryData`. Two things in this route make a blocking loader actively harmful today, both verified against the code before shipping:

1. [`match-row.tsx`](../../../apps/web/src/lol/matches/match-row.tsx) awaits `navigate()` *inside* `document.startViewTransition(...)`. The router resolves that navigation only once the loader settles, so a blocking loader freezes the page under the VT snapshot for the whole request on Chrome and Safari.
2. The route has no `pendingComponent` and no `errorComponent`, and neither is set as a router default. A blocking loader would therefore skip `MatchDetailSkeleton` entirely (the query is no longer pending at mount) and, on rejection, replace the whole `SlidePanel` subtree — tab strip, breadcrumb, close button — with the router's bare catch-boundary text. On a 5xx the client retries three times with 1s/2s/4s backoff, so that is a ~7s dead navigation with no UI feedback.

Non-blocking keeps the progressive render and the in-component retry branch while still starting the fetch during route resolution, in parallel with the lazily-split component chunk. Locked by two assertions in [`match-detail-route.test.ts`](../../../apps/web/src/lol/matches/match-detail-route.test.ts), both confirmed to fail against a blocking variant.

**Also corrected while shipping:** the "requires (b) refactoring `useMatchDetail` to expose a `queryOptions`-style factory" step below was already done — `matchDetailQueryOptions` has existed at [use-match-detail.ts:22](../../../apps/web/src/lol/matches/use-match-detail.ts#L22) for some time, and the same factory shape is used by at least six other hooks. And the stated verification ("match-detail XHR should fire on hover rather than after navigation") was **already true before this commit**: [match-row.tsx:74-75](../../../apps/web/src/lol/matches/match-row.tsx#L74-L75) hand-rolls exactly that prefetch on a 150 ms hover dwell, plus unconditionally on pointerdown. The loader's real win is therefore the **cold deep-link arrival** (paste or refresh a match URL, where no hover ever happens), not the hover path — plus establishing the router-context wiring that Start chunk 4 needs.

**Two prerequisites that were not in the plan below and are mandatory:** `queryClient` must be constructed *above* `createRouter` in `router.tsx` (was `main.tsx`; the options object is an argument expression, so a `const` below it is in its temporal dead zone and throws at import — `router.test.ts` catches this), and `__root.tsx` must switch from `createRootRoute` to `createRootRouteWithContext<{ queryClient: QueryClient }>()` (curried). Without the second, `context: { queryClient }` type-checks against the default `{}` and is silently dropped, making `context.queryClient` a TS2741 at every loader.

**Fan-out (P) shipped with the Start migration on 2026-07-27** (W5, queryOptions + loader prefetch), not as the per-family commits planned below. Every family the spec named carries a loader: `matches/$matchId`, `champions/$championKey`, `patches/$version` and `steam/library/$appid`, plus eight list and section routes. The blocking question was answered as this paragraph predicted: the router-level `defaultPendingComponent` / `defaultErrorComponent` landed in the same migration, and the match, champion and Steam game panels block on the server only. See [tanstack-start-migration.md § What still does not render server-side](tanstack-start-migration.md).

---

**Original gap text (kept for the rationale):**

**Current state:** `ugrep -F 'loader:' apps/web/src/routes/ -r` returns **zero hits** across all 20+ route files. Every route component mounts and then triggers its `useQuery` hooks on render, producing a render-then-suspend waterfall on cold navigation. [apps/web/src/main.tsx:30-34](../../../apps/web/src/main.tsx#L30-L34) sets `defaultPreload: "intent"` which prefetches the **route chunk** on link hover, but does not prime the **data** — the chunk arrives early, then the component still has to wait for its queries on click.

**KB floor:** `05-frameworks.md` §1.2 (TanStack Router scoring) — loaders are the "best-in-class" framework idiom that pairs with TanStack Query: a route's loader calls `queryClient.ensureQueryData(...)` before the component renders, so the cache is primed at the moment of render and the first paint contains data instead of a skeleton. This is the single biggest perceived-perf win available in TanStack Router SPA mode.

**Why it matters:** Cold navigation to `/lol/$accountSlug/matches/$matchId` mounts the layout, then the match-detail query fires, then the timeline query fires — three sequential round-trips before the first useful pixel. With `defaultPreload: "intent"` already on, adding a loader means the data round-trip overlaps the chunk load on hover, so by the time the user clicks the data is already in cache. The skeleton-loader convention (per `repo-conventions.md`) papers over this latency but doesn't remove it.

**Tension with Start:** None — loaders are the **exact migration target** for chunk 4 of [tanstack-start-migration.md](tanstack-start-migration.md) ("loaders on /lol and /steam"). Shipping them now in SPA mode is forward-compatible: the same `Route.loader` signature works in Start, where it just runs server-side instead of client-side. This is one of the cheapest forms of migration de-risking available.

**How to apply:** One pilot commit, not a full sweep. Pick the highest-traffic detail route ([apps/web/src/routes/lol/$accountSlug/matches/$matchId.tsx](../../../apps/web/src/routes/lol/$accountSlug/matches/$matchId.tsx)) and add:

```ts
loader: async ({ params, context: { queryClient } }) =>
  queryClient.ensureQueryData(matchDetailQueryOptions(params.accountSlug, params.matchId)),
```

This requires (a) wiring `queryClient` into router `context` in [main.tsx](../../../apps/web/src/main.tsx) (`createRouter({ ..., context: { queryClient } })`), and (b) refactoring the existing `useMatchDetail` hook to expose a `queryOptions`-style factory so the loader and the component share one definition. Verify with the Network panel: cold click from match-list should show the match-detail XHR firing on hover (preload) rather than after navigation.

If the pilot lands cleanly, fan out in follow-up commits — one per route family (`matches`, `champions`, `patches`, `steam/game`). Do **not** add loaders to index/list routes that already render fast with cached parent data; the win is on detail routes with new queries.

**Effort:** Pilot ~1h including the `queryOptions` refactor. Per-route fan-out ~20–30 min each. Total domain: ~3–4h split across 4–5 commits.

### Gap 16 — Per-route `head()` exists at exactly one site, and it ships `http://localhost:2010` in production — SHIPPED (fan-out 2026-06-07, localhost half 2026-07-26)

Fan-out half **shipped 2026-06-07** as part of [og-image-pipeline.md](og-image-pipeline.md) C1–C4: `head()` now exists on champion-detail, profile, and Steam game-detail in addition to match-detail. Each route ships per-route `title`, `description`, `og:title/description/image`, `twitter:card: summary_large_image`.

Localhost half **shipped 2026-07-26** as chunk 2 of [tanstack-start-migration.md](tanstack-start-migration.md). Every `head()` site now reads `API_PUBLIC_URL` from [apps/web/src/lib/api-url.ts](../../../apps/web/src/lib/api-url.ts), which resolves from `VITE_API_URL` at build time. `index.html`'s two site-wide OG tags go through the same value via a `transformIndexHtml` plugin.

**State at the time this gap was written:** [apps/web/src/routes/__root.tsx:49](../../../apps/web/src/routes/__root.tsx#L49) renders `<HeadContent />`, so per-route `head()` exports were already wired into the render pipeline — but only **one** route used it, and that site hardcoded `const API_URL = "http://localhost:2010"`, so the `og:image` and `twitter:image` URLs shipped to social-preview crawlers were unreachable `localhost` URLs.

Every other route (`/lol/$accountSlug`, `/lol/$accountSlug/champions/$championKey`, `/steam/library/$appid`, `/lol/patches/$version`, etc.) inherits only the static `<title>vyoh.gg</title>` and the generic site description from [apps/web/src/index.html](../../../apps/web/src/index.html). A link to a specific champion or game shared in Discord/Slack/Twitter shows the homepage preview, not the page's content.

**KB floor:** `05-frameworks.md` §13 ("Per-route SEO floor") — every shareable route should override title, description, and (when an OG image pipeline exists) og:image. The static `index.html` head is the fallback for routes that genuinely don't have unique content; deep routes that **do** must override.

**Why it matters:** The OG image pipeline ([docs/working-notes/cross-cutting/og-image-pipeline.md](og-image-pipeline.md)) shipped images for matches but the per-route `head()` adoption stopped at one route. Owner-shaped portfolio framing means social-preview cards are a primary discovery surface — a champion-detail link in a freelance pitch should show that champion's name + role + last-played, not "vyoh.gg / Personal cross-platform gaming dashboard".

The `localhost` bug was the more urgent half. It was never a one-line fix — the audit that finally closed it found 65 re-declared copies, and the real design question turned out not to be "which hosting option" but "which URLs get rendered into markup", since those cannot read a server-only origin under SSR.

**Tension with Start:** None — `head()` exports are identical between Router SPA and Start. In Start, the head also influences the SSR document; in SPA mode it mutates the client `<head>` after hydration (still picked up by crawlers that execute JS, and by some that don't with the right SSR posture later). Shipping `head()` per-route now is the structural prep for the Start migration's chunk 2 ("per-route metadata").

**How to apply:** Both halves are done; kept for the reasoning trail.

1. ~~**Fix the localhost bug**~~ — done 2026-07-26. The "Option C → relative paths + Vite dev proxy" branch anticipated here never applied: Option C still routes `vyoh.gg` and `api.vyoh.gg` as separate vhosts, so the base is absolute under every option. A path prefix could not have worked anyway, because the api serves `/lol/summoners/…` while the web app owns `/lol/$accountSlug/…`.
2. **Fan out `head()` to the remaining deep routes.** Independent of #1 — does not need the localhost bug fixed first since it only adds new `head()` exports, doesn't touch the existing buggy one. Per route, derive title/description from the loader-primed data (matches Gap 15 nicely — loader primes the query, `head()` reads the cache). Champion-detail uses champion display name; game-detail uses game title from Steam; patch-detail uses patch version + headline change count. Use the existing OG image pipeline for og:image where one exists; fall back to the static favicon for routes without a per-page image.

Order the work after Gap 15's pilot so the loader-primed cache is available to `head()` synchronously. Without a loader, `head()` runs before the query resolves and can't read the data — you'd have to derive titles from URL params only.

**Effort:** Both halves shipped. The localhost fix came in near the ~1–2h estimate despite covering 65 sites rather than 20+, because the sweep was mechanical once the fetch-vs-render split was settled.

### Round 5 non-gaps (worth knowing, no action)

These are strong-adoption signals confirming the framework pick is correctly used today:

- **Typed search params are strongly adopted.** Six routes use `validateSearch` (`$accountSlug.tsx`, `champions.tsx`, `patches/index.tsx`, `patches/$version.tsx`, `steam/wishlist.tsx`, `steam/library/$appid.tsx`); nine files call `useSearch`. This is the single biggest reason to pick TanStack Router per KB §1.2, and the project genuinely uses it — not a gap.
- **React Compiler 1.0 is wired.** [apps/web/vite.config.ts](../../../apps/web/vite.config.ts) loads `babel-plugin-react-compiler` via `reactCompilerPreset()`, satisfying KB §05 → §03 reference for React 19 + Compiler adoption.
- **Route-chunk prefetch on intent is on.** [router.tsx:116](../../../apps/web/src/router.tsx#L116) sets `defaultPreload: "intent"`. This is necessary but not sufficient (Gap 15 covers the data half).
- **`<HeadContent />` is already mounted.** [__root.tsx:49](../../../apps/web/src/routes/__root.tsx#L49) renders it, so Gap 16's fan-out has zero infra cost — just add `head:` exports.
- **Structural framework-choice question is parked correctly.** TanStack Start migration sits in [tanstack-start-migration.md](tanstack-start-migration.md) gated on pre-launch; Next.js / React Router 7 / Astro / Waku are documented in [library-shortlist.md § Framework](library-shortlist.md) with their rejection rationale.

### Round 5 bundling

| Bundle | Gaps | Effort | Slot |
|---|---|---|---|
| ~~**N — Route loader pilot on match-detail**~~ | #15 (pilot) | ~1h | **SHIPPED 2026-07-26** — non-blocking `prefetchQuery`, see Gap 15 |
| ~~**O — `head()` localhost bug fix**~~ | #16 (part 1) | hosting-gated | **SHIPPED 2026-07-26** as Start chunk 2, see Gap 16 |
| ~~**P — Loader fan-out + `head()` fan-out**~~ | #15 (rest), #16 (part 2) | ~5h | **SHIPPED** — `head()` half 2026-06-07 (og-image C1–C4), loader half 2026-07-27 with Start, see Gap 15 |

---

## Round 6 — build-tooling pass (2026-05-23)

Audit focus: `07-build-tooling.md` against the project's Vite 8 / pnpm 11 / Biome 1.9 / SWC stack. Headline finding: the bundler stack is already best-in-class for 2026 (Vite 8 + Rolldown + `@rolldown/plugin-babel` for the React Compiler — the **Rolldown-native** plugin, not the Rollup one). The gaps are all on the **periphery** of the build: lint/format is one major behind, the monorepo's duplicate version pins have no catalog, and tree-shaking annotations are absent on the workspace package that every web import chain passes through.

### Gap 17 — Biome on 1.9.4; Biome 2.x has been the stable line for ~11 months

**Current state:** [package.json:26](../../../package.json#L26) pins `@biomejs/biome ^1.9.4`. Latest on npm is **2.4.15** (Biome 2.x line, first released mid-2025; 2026 has been a year of 2.x point releases). The repo is two majors behind on its lint+format slot.

**KB floor:** `07-build-tooling.md` calls out **oxc / oxlint challenging Biome on the lint+format slot** as a refresh axis. The reason that comparison is fresh in 2026 is that Biome 2.x closed the gap that made oxlint look attractive (multi-file analysis, type-aware lints via the new domain system, plugin API via GritQL). Staying on 1.x forfeits all of those — and produces the wrong baseline for the "should we add oxlint?" comparison, because the project would be comparing oxlint against a Biome line that is no longer the state of the art.

**Why it matters:** Biome 2.x's most load-bearing 2026 additions for this codebase shape:

- **Domains** — let you scope rule strictness per package without per-directory `overrides` arrays. Useful here because [biome.json:31-46](../../../biome.json#L31-L46) already has an `apps/api/**` override block that exists only to disable `useImportType` for Nest decorator metadata. Domains express that intent natively.
- **Multi-file analysis** — catches dead exports across barrel files. Directly relevant: `packages/shared/src/index.ts` (163 lines, pure re-exports). A 1.x lint cannot tell you which of those 60+ re-exports are unused; 2.x can.
- **GritQL plugin API** — lets you write project-specific lints in declarative form. Not load-bearing today, but it's the path forward for codifying the conventions in [`docs/repo-conventions.md`](../repo-conventions.md) as lints (e.g. "clickable element without `cursor-pointer`", "tooltip without `TooltipPrimitive`").

**Tension with Start:** None — Biome is unrelated to the TanStack Start migration.

**How to apply:** One commit. `pnpm add -DEw @biomejs/biome@^2` at the workspace root, then `pnpm biome migrate --write` to auto-translate `biome.json` to the 2.x schema. Update the `$schema` URL in [biome.json:2](../../../biome.json#L2). Re-run `pnpm check:cc`; address any new findings (expected: a handful of import-sort changes from the overhauled organizer, plus possibly some multi-file dead-export findings on `packages/shared/src/index.ts` worth keeping or annotating). Bump the `--max-diagnostics` flag in `check:cc` if the first run floods.

**Effort:** ~45 min including migrate + verify pass + handling whatever new findings 2.x surfaces.

### Gap 18 — No pnpm catalogs despite duplicate version pins across all three workspaces

**Current state:** [pnpm-workspace.yaml](../../../pnpm-workspace.yaml) has `packages:`, `overrides:`, `allowBuilds:` blocks but **no `catalogs:` block**. The repo runs pnpm 11.1.1 (latest 11.2.2 — catalogs supported since pnpm 10). Duplicate version pins in `package.json` files today:

- `vitest ^4.1.5` in [apps/web](../../../apps/web/package.json#L77), [apps/api](../../../apps/api/package.json#L52), [packages/shared](../../../packages/shared/package.json#L17)
- `@vitest/coverage-v8 ^4.1.6` in the same three sites
- `@types/node ^24.12.2` in [apps/web](../../../apps/web/package.json#L64) and [apps/api](../../../apps/api/package.json#L46)
- `prisma` + `@prisma/client` + `@prisma/adapter-pg` all `^7.8.0` — split across api dev/runtime, will drift if bumped separately
- `react` + `react-dom` `^19.2.5` and `@types/react` + `@types/react-dom` `^19.2.x` — currently single-site (web only) so not a catalog candidate today, but becomes one the moment a second package needs React

**KB floor:** `07-build-tooling.md §5.1` describes `pnpm-workspace.yaml` catalogs as "the 2026 default for serious monorepos" — quote: *"Bumping the version touches one file, not N. Eliminates the merge conflict noise on dep bumps that dominates large monorepos."*

**Why it matters:** A vitest 4.1.5 → 4.2 bump touches three `package.json` files today. The next session is one forgotten file away from a partial bump (web on 4.2, api on 4.1) that ships green tests in CI on the upgraded site and silently leaves the other on a stale runtime. The cost of this happening once is more than the 30 minutes catalogs takes to wire.

The freelance-positioning angle in [CLAUDE.md](../../../CLAUDE.md) calls out "perf/build/migration specialist" — pnpm catalogs are the cheapest concrete signal of "this engineer knows monorepo hygiene" available, and they are completely invisible from the rendered app.

**Tension with Start:** None.

**How to apply:** One commit. Add to [pnpm-workspace.yaml](../../../pnpm-workspace.yaml):

```yaml
catalogs:
  vitest4:
    vitest: ^4.1.6
    "@vitest/coverage-v8": ^4.1.6
  tooling:
    "@types/node": ^24.12.2
```

Then in each `package.json` replace the pin with `"vitest": "catalog:vitest4"`. Run `pnpm install --no-frozen-lockfile` to refresh the lockfile. Verify `pnpm verify:cc` still passes. Defer the React catalog and the Prisma catalog until a second package needs them — premature catalogs are noise.

**Effort:** ~30 min including verify.

### Gap 19 — `@vyoh/shared` is a pure re-export barrel with no `sideEffects: false` declaration

**Current state:** [packages/shared/package.json](../../../packages/shared/package.json) is `"type": "module"` with `exports` pointing at source `.ts` files (the modern "source-as-published" workspace pattern, fine for private consumption) — but **no `sideEffects` field**. The barrel file [packages/shared/src/index.ts](../../../packages/shared/src/index.ts) is 163 lines of pure re-exports across 25+ leaf modules: every formatter, every type, every LoL/Steam/home stat helper.

**KB floor:** `07-build-tooling.md §3.2` ("What kills tree shaking") explicitly calls out **re-export chains through barrel files without `sideEffects: false`** as one of the four primary tree-shake killers. Quote: *"The bundler must execute the barrel to know what it does, which usually pulls every sub-module."* Same section §3.3: *"Use an array (`"sideEffects": ["*.css", "./src/polyfills.ts"]`) when only specific files have side effects."* — `@vyoh/shared` has zero side-effect modules, so a flat `false` is the right call.

**Why it matters:** Today every import like `import { formatGold } from "@vyoh/shared"` forces Rolldown to conservatively pull every other re-exported leaf (`computeTiltStats`, `parseMatchQuery`, every Steam type module, etc.) into the dependency graph until proven unused. Rolldown's static analysis is good enough that most of this gets eliminated in the final bundle, but the work happens at build time and the "what's actually being kept" reason chain is harder to reason about with `vite-bundle-visualizer`. The fix is one line; the win is structural correctness of the tree-shake graph.

This is also a setup gap for a future change: if `@vyoh/shared` ever grows a true side-effectful module (a polyfill, a `globalThis` mutation, an `import './styles.css'`), the safe path is `"sideEffects": ["./src/the-one-with-side-effects.ts"]` — but only if the package starts from `false` as the baseline. Adding `false` now is the cheapest possible insurance.

**Tension with Start:** None — `sideEffects` is a build-graph concern, not a runtime one. The Start migration doesn't change how the shared package is consumed.

**How to apply:** One line. Add `"sideEffects": false` to [packages/shared/package.json](../../../packages/shared/package.json) immediately after `"type": "module"`. Re-run `pnpm --filter @vyoh/web build` and confirm bundle size doesn't regress (it should drop slightly or stay flat — never increase, because the annotation only ever relaxes inclusion). Optional: also add `"sideEffects": false` to [apps/web/package.json](../../../apps/web/package.json) — it's an app not a library, but the annotation costs nothing and removes ambiguity if any internal helper file ever gets re-imported by another package down the road.

**Effort:** ~5 min including verify. This is a quick-win candidate (added to [quick-wins.md](quick-wins.md) in the same sweep).

### Round 6 non-gaps (worth knowing, no action)

These are strong-adoption signals confirming the build stack is correctly modern:

- **Vite 8.0.10 with Rolldown is fully adopted.** [apps/web/package.json:76](../../../apps/web/package.json#L76) is pinned `^8.0.10`. The `@rolldown/plugin-babel` package ([line 57](../../../apps/web/package.json#L57)) for the React Compiler is the **Rolldown-native** plugin, not the Rollup version — this is the correct choice for Vite 8 and the project picked it without an explicit nudge. KB §1.2 calls Vite 8 + Rolldown the defining 2026 release; vyoh is on it.
- **TanStack Router auto code splitting is on.** [apps/web/vite.config.ts:29](../../../apps/web/vite.config.ts#L29) sets `autoCodeSplitting: true`. KB §8.1 puts route-level splitting as the top default for any SPA.
- **Manual code-split annotations exist where they matter.** [apps/web/src/router.tsx:17](../../../apps/web/src/router.tsx#L17) lazy-loads `sonner` (toaster used post-mount). [apps/web/src/components/command-palette.tsx:4](../../../apps/web/src/components/command-palette.tsx#L4) lazy-loads the dialog body so `cmdk` doesn't ship in the initial chunk. [apps/web/src/lol/matches/match-event-timelines.tsx:31](../../../apps/web/src/lol/matches/match-event-timelines.tsx#L31) lazy-loads the map overlay. KB §8.3 rule of thumb (>50KB or behind interaction) is being followed.
- **Bundle-size budget is enforced in CI.** [.github/workflows/pipeline.yml:70-87](../../../.github/workflows/pipeline.yml#L70-L87) runs `size-limit` on every PR with budgets for the main chunk (200 kB gzip) and the recharts chunk (85 kB gzip). This is the single highest-value CI guardrail for a portfolio site and most projects don't have it.
- **Production audit is gated on `--audit-level=high`** in CI ([.github/workflows/pipeline.yml:55-68](../../../.github/workflows/pipeline.yml#L55-L68)). KB doesn't call this out explicitly but it's part of the "honest build" posture.
- **The API is built by SWC directly** ([apps/api/swc.build.json](../../../apps/api/swc.build.json), without the Nest CLI since 2026-12-28) and `unplugin-swc` for vitest ([apps/api/vitest.config.ts:5-8](../../../apps/api/vitest.config.ts#L5-L8)) — correct choice for Nest decorator metadata. The `oxc: false` line in vitest.config explicitly opts out of vitest 4's default oxc transformer, which is necessary because oxc doesn't yet emit decorator metadata. This is a deliberate, correct choice; do not "fix" it.
- **The version of Node is set in one place** since 2026-12-27: `devEngines.runtime` in [package.json](../../../package.json). `pnpm install` brings it on a laptop and in CI, and the images take it as a build argument. KB §2.3 notes Node 22+'s `require(esm)` unflag is the inflection point for ESM-only adoption — vyoh is on the right side of that line.
- **No browserslist file, and that's fine.** Vite 8 defaults to a baseline-aware target derived from `build.target` (default: `'modules'` = native ESM). For a private app served behind owner-controlled clients, the default is correct and a browserslist file would only add maintenance burden. Setting `build.target: 'baseline-widely-available'` explicitly is a one-line quick-win (added to [quick-wins.md](quick-wins.md)) but not a gap.
- **No Sentry or sourcemap upload pipeline.** Sourcemaps default off in Vite production. Project has no error tracker wired. KB §7 only applies once an error tracker exists; not a gap.
- **`rollup-plugin-visualizer` still works in Vite 8** via Rolldown's Rollup-plugin compat shim ([apps/web/vite.config.ts:7](../../../apps/web/vite.config.ts#L7)). A Rolldown-native bundle visualizer doesn't exist on npm as of this audit (`rolldown-plugin-visualizer` 404, `@rolldown/plugin-bundle-visualizer` 404). Not a gap — keep the Rollup one until a native equivalent ships.

### Round 6 bundling

| Bundle | Gaps | Effort | Slot |
|---|---|---|---|
| ~~**Q — `sideEffects: false` on `@vyoh/shared`**~~ | #19 | ~5 min | **SHIPPED 2026-05-25** (299f2f46), with the `build.target` quick-win |
| **R — pnpm catalogs for vitest + types/node** | #18 | ~30 min | Ship now, single commit |
| **S — Biome 1.9 → 2.x migration** | #17 | ~45 min | Ship now, single commit; may surface multi-file analysis findings worth a follow-up |

---

## Round 7 — testing pass (2026-05-24)

Audit focus: `10-testing.md` against the project's Vitest 4.1 / happy-dom / jest-axe stack across the three workspaces. Headline finding: the **unit + component tiers are healthy** (309 test files, jest-axe scans, restrained snapshot use, same-commit test hygiene already a stated convention) but the **integration and E2E tiers are missing or shaped wrong**. Network mocking is a hand-rolled `vi.stubGlobal('fetch', …)` pattern reinvented across 20+ files; there is no Playwright surface; there is no visual regression despite a hard project rule that splash-art swaps require side-by-side visual proof ([feedback_splash_visual_parity](../../../home/node/.claude/projects/-workspaces-vyoh-gg/memory/feedback_splash_visual_parity.md)); coverage thresholds gate only `lines`; and the three workspaces' Vitest configs diverge in include patterns in ways that already create silent-skip risk.

### Gap 20 — `vi.stubGlobal('fetch', vi.fn())` pattern reinvented across 20+ test files instead of MSW

**Current state:** 22 test files in [apps/web/src](../../../apps/web/src/) use the same ad-hoc pattern:

```ts
beforeEach(() => { vi.stubGlobal("fetch", vi.fn()); });
afterEach(() => { vi.unstubAllGlobals(); });
// inside test:
vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify(sample), { status: 200 }));
```

Reference: [apps/web/src/home/use-home-weekly-totals.test.ts:24-30](../../../apps/web/src/home/use-home-weekly-totals.test.ts#L24-L30) is the canonical shape; the same boilerplate is duplicated across `home/use-home-*`, `lol/matches/use-*`, `lol/profile/use-*`, `lol/champions/use-*`, `lol/patches/use-patch-hooks`, `steam/use-steam-hooks`, `steam/game/use-steam-game-hooks`, `identity/use-me`, `status/use-status` and others. Each file independently constructs `new Response(...)` literals; there is no shared handler set, no `onUnhandledRequest` policy, no contract validation against the real `@vyoh/api` response shape.

**KB floor:** `10-testing.md` §6 — MSW is the 2026 default for both test and dev mocking. **Same handler set runs in jsdom/happy-dom (Vitest), in browser (Service Worker), and in Node (via `@mswjs/interceptors`).** Quote: *"`onUnhandledRequest: 'error'` is the right default — a test that calls an un-mocked endpoint should fail fast, not silently hit prod."* Today every test silently allows arbitrary `fetch` calls because `vi.fn()` returns `undefined` by default — an un-stubbed endpoint just produces a "Cannot read properties of undefined" downstream rather than failing loudly at the network boundary.

**Why it matters:** Three concrete pain points the audit surfaced:

1. **Contract drift is invisible.** Each test hand-writes a `MatchSummary`/`SteamGame`/`PatchHeadline` literal that the test author thought matched the api response. Nothing checks it against the real `@vyoh/shared` schema or the api's NestJS DTO. A future api response-shape change will compile-pass (the response is opaque to the typed client) and unit-test-pass (the literal is what the test wrote), then fail in production. MSW handlers parameterised by Zod schemas (or the existing `@vyoh/shared` types) catch this in the test step.
2. **Re-stubbing across 20+ files is a refactor tax.** ~~When the api's URL base moves…~~ **This premise did not hold.** The base moved on 2026-07-26 and not one of the 116 assertions changed, because the helper keeps falling back to `http://localhost:2010` when `VITE_API_URL` is unset, which is always the case under vitest. Treat this as a weaker argument for MSW than it reads: the remaining case is contract drift (point 1) and reuse (point 3), not base-URL churn.
3. **Storybook 9 and Playwright reuse blocked.** When/if Gaps 22 (Playwright) and 23 (Storybook) land, the handler set is the load-bearing reusable artefact. Hand-rolled `vi.stubGlobal` patterns can't be reused; MSW handlers can.

**Tension with Start:** None. MSW is purely a test-time concern; Start migration changes the *server* side, not the test mock surface.

**How to apply:** Two commits.

1. **Adopt MSW with a shared handler set.** Add `msw ^2.14` to [apps/web/package.json](../../../apps/web/package.json) devDeps. Create `apps/web/src/test-mocks/handlers.ts` with default handlers for every api endpoint the web hits — derive response bodies from `@vyoh/shared` types (or Zod-mock if Zod schemas exist; see Gap 30 below). Create `apps/web/src/test-mocks/server.ts` that calls `setupServer(...handlers)`. Wire into [apps/web/src/test-setup.ts](../../../apps/web/src/test-setup.ts) with `server.listen({ onUnhandledRequest: 'error' })` in `beforeAll`, `server.resetHandlers()` in `afterEach`, `server.close()` in `afterAll`.
2. **Migrate the 22 sites file-by-file.** Each migration replaces `beforeEach/vi.stubGlobal` + `vi.mocked(fetch).mockResolvedValue(...)` with `server.use(http.get('/home/weekly-totals', () => HttpResponse.json(sample)))` for the per-test override case. The 200/500/404 path matrix collapses to per-status overrides.

**Effort:** Step 1 ~1h (handler set is mostly derivable from existing test literals — collect them into one file). Step 2 ~2-3h (mechanical migration, ~5-10 min per file × 22 files, often a no-op compared to the existing shape). Total: ~3-4h split across one infra commit + N migration commits, can be done incrementally without churn.

### Gap 21 — No visual regression despite a hard project rule requiring side-by-side visual proof on splash-art swaps

**Current state:** Zero visual-regression coverage anywhere in the repo. No Playwright `toHaveScreenshot()`, no Vitest browser-mode `toMatchScreenshot()`, no Chromatic/Argos/Percy/Lost Pixel integration. The only image-baseline-style test is [apps/web/src/lol/_shared/static/rich-description.snapshots.test.ts](../../../apps/web/src/lol/_shared/static/rich-description.snapshots.test.ts) which does *text* snapshots of sanitiser output — not visual.

The project has an explicit, documented rule that *images* must be visually verified: [feedback_splash_visual_parity](../../../home/node/.claude/projects/-workspaces-vyoh-gg/memory/feedback_splash_visual_parity.md) — *"champion card/backdrop look-and-feel is a hard constraint; any wiki-primary swap on splash art needs side-by-side visual proof before merge."* This is currently enforced by the owner eyeballing the dev server. It is the textbook use case for visual regression.

The surface area that needs this protection is large: [project_unified_image_fallback](../../../home/node/.claude/projects/-workspaces-vyoh-gg/memory/project_unified_image_fallback.md) lists **12 image families** with two upstreams each (wiki-primary + 2-stage fallback). Every one of those is a place a future swap could silently degrade.

**KB floor:** `10-testing.md` §7 ranks five options for visual regression. For a personal portfolio with high visual stakes, no designer-in-loop, willing to git-track PNGs, the right entrant is **Playwright `toHaveScreenshot()`** for full-route diffs and/or **Vitest 4.0 `toMatchScreenshot()`** (browser mode) for component-level. Both are free; baselines live in `__screenshots__/` in git; PR review shows the PNG diff inline. See `10-testing.md` §7 quote: *"For a personal-portfolio repo, Vitest 4's `toMatchScreenshot()` in browser mode or Playwright snapshot tests are sufficient and free."* The new "Testing — evaluated alternatives" section in [library-shortlist.md](library-shortlist.md) carries the full ranking (Chromatic / Argos / Percy / Lost Pixel rejected with rationale).

**Why it matters:** The splash-parity rule is a *hard* rule, not a soft one — owner has called it out as a merge blocker. Today the rule depends on the owner remembering to do the visual comparison; visual regression makes it impossible to merge a regressing change without the diff appearing in PR review. Same logic applies to the 11 other image families — every wiki-primary swap is currently a category of merge-time risk that has no automated check.

**Tension with Start:** None. Visual regression runs against built artifacts or browser-mode component trees; both survive the Start migration.

**Why not Chromatic/Argos/Percy:** All three are SaaS with per-snapshot cost. Their differentiator is the *PR-bound design-review UI* (accept/reject per snapshot, change history, branch-aware approval). vyoh has no designer in the loop and no team — the differentiator is wasted. The free git-tracked PNG path is the right tradeoff for project shape. Full rationale in [library-shortlist.md § Testing — evaluated alternatives](library-shortlist.md).

**Why not Lost Pixel self-hosted:** Self-hosted infra burden is non-zero. The "OSS, repo owns baselines in-tree" angle is met more simply by Playwright/Vitest's in-repo PNG baselines without a separate service.

**How to apply:** Pair with Gap 22 (Playwright adoption). Two commits in sequence:

1. **Land Playwright (Gap 22) first.** That gives the toHaveScreenshot() primitive for free.
2. **Add visual regression on the high-stakes surfaces.** One test per surface: champion-detail header + splash backdrop, profile header backdrop, match-card asset row (items + spells + runes), wishlist tile (Steam capsule art), home synthesis tile. ~6-8 baselines total. The first run writes baselines; subsequent runs diff. Baselines live in `apps/web/tests/__screenshots__/` and are reviewed in PR.

The orthogonal lighter path: **Vitest 4.0 `toMatchScreenshot()` in browser mode** for component-level (no Playwright dependency). Useful if Gap 22 is deferred — same baseline model, scoped to component fixtures rather than real routes. Either path resolves the splash-parity rule; pick based on whether Playwright lands.

**Effort:** ~2-3h after Gap 22 lands (writing the test surfaces + first baselines + PR-review workflow doc). Pure visual-regression with Vitest browser mode (no Playwright) is ~3-4h because the project needs a separate browser-mode project added to vitest config.

### Gap 22 — No E2E tier (Playwright). jsdom/happy-dom cannot test scroll restoration, view transitions, route prefetch, or real focus/layout

**Current state:** Zero Playwright presence. No `@playwright/test`, no `playwright.config.ts`, no `tests/` or `e2e/` directory, no E2E job in [.github/workflows/pipeline.yml](../../../.github/workflows/pipeline.yml). All tests run in happy-dom or node.

The architectural patterns in [CLAUDE.md](../../../CLAUDE.md) and [docs/repo-conventions.md](../repo-conventions.md) are explicitly *cross-route* and *real-layout-dependent*:

- **Scroll-to-top layering** (root + section roots, with skip-aware back-restore for list↔detail) — there are unit tests for the `useScrollResetOnNav` hook itself ([apps/web/src/lib/use-scroll-reset-on-nav.test.ts](../../../apps/web/src/lib/use-scroll-reset-on-nav.test.ts)) but no test that the actual cross-section navigation `/lol/x` → `/steam` resets, and no test that the list→detail→back skip works on the match list. These are pure layout behaviour; happy-dom has no scroll engine.
- **View Transitions** ([apps/web/src/lib/view-transition-nav.ts](../../../apps/web/src/lib/view-transition-nav.ts), shipped in commit b94fbec) — happy-dom has no `document.startViewTransition`. The unit test mocks it. The actual transition behaviour cannot be tested without a real browser.
- **Route prefetch on intent** ([apps/web/src/router.tsx:116](../../../apps/web/src/router.tsx#L116) — `defaultPreload: 'intent'`) — happy-dom has no hover intent timing or chunk-load behaviour. The feature exists; nothing tests that the prefetch actually fires.
- **SplashProvider + champion backdrop sync** — happy-dom can't render the backdrop image at all (no real image decode).
- **Command palette ⌘K + verb grammar** — there are extensive component tests but no test that the global keyboard shortcut works when focus is inside a Radix Dialog, a Tooltip portal, or another contenteditable region. These differ between happy-dom and Chrome.

**KB floor:** `10-testing.md` §4 — Playwright 1.59 is stable, fixture-based auth-state reuse cuts per-test login to ~zero, `--shard=1/4 --workers=4` gives 16-way parallel in CI. Quote (from §1 trophy decision): *"For a frontend monorepo the honeycomb maps cleanly onto package-boundary tests… and a thin Playwright tier at the other cap."* The thin cap is what's missing.

**Why it matters:** The patterns above are explicitly load-bearing project polish — they are part of the freelance-positioning signal per [CLAUDE.md](../../../CLAUDE.md). A scroll-restore regression or a view-transition stutter is exactly the class of bug that:

1. Lands silently because nothing in jsdom catches it.
2. Reads as broken to a reviewer/visitor without an obvious cause.
3. Erodes the "polished portfolio" signal the project is explicitly targeting.

A 5-test Playwright surface (one per top-level route + one cross-route navigation flow + one command-palette keyboard flow) catches all of these for ~30min CI/run and ~1-2h setup.

**Tension with Start:** Mild. Playwright tests should run against `pnpm preview` (built SPA), which works identically pre- and post-Start. Post-Start, the same suite runs against an SSR'd dev server with no test changes — Playwright doesn't care about the server posture.

**How to apply:** Three commits.

1. **Land minimal Playwright config.** `pnpm add -DEw @playwright/test`, create `playwright.config.ts` at workspace root (or apps/web), pin chromium-only initially, set `webServer: { command: 'pnpm --filter @vyoh/web preview', url: 'http://localhost:4173', reuseExistingServer: !process.env.CI }`. Add `e2e:cc` script that runs `playwright test --reporter=line` with output capped.
2. **Write ~5-7 axe-clean smoke tests.** One per surface (`/`, `/status`, `/lol/$accountSlug`, `/lol/$accountSlug/matches`, `/lol/$accountSlug/matches/$matchId`, `/steam`, `/steam/library/$appid`). Each test: navigate, wait for content, axe scan, screenshot. Reference: `10-testing.md` §8 "@axe-core/playwright per-route" pattern.
3. **Add E2E job to CI** as a separate `e2e` job parallel to `check`. Use Playwright's `actions/cache` for browser binaries. Trace on first retry. Upload trace.zip as workflow artifact on failure.

The auth/storage-state fixture pattern from `10-testing.md` §4 is **deferred** until owner-auth lands ([owner-auth.md](owner-auth.md)) — pre-launch all routes are public, so storage state isn't needed yet.

**Effort:** Step 1 ~30 min. Step 2 ~2h (5-7 tests, each a happy-path smoke + axe scan, ~15-20 min each). Step 3 ~30 min. Total: ~3-4h end-to-end. Catches a class of bugs no other tier can.

### Gap 23 — No Storybook 9 component catalogue. The freelance-portfolio surface and the integration-tier consolidation are both blocked

**Current state:** No Storybook. No `.storybook/` directory, no `*.stories.*` files, no story-driven component dev. The project ships ~80 reusable components across `apps/web/src/components/`, `apps/web/src/lol/_shared/`, `apps/web/src/steam/`, and has no public catalogue surface.

**KB floor:** `10-testing.md` §5 — Storybook 9 GA (July 2025) reframes Storybook from a component explorer to a **component test platform**. The Vitest addon makes every `.stories.tsx` file also a Vitest test file: Vitest discovers stories, renders them in headless browser mode (Playwright provider), runs the `play` function as an interaction test, and reports results in the same `pnpm test` run. Quote: *"This is the killer feature: one artefact (the story) drives the docs UI, the dev component explorer, the interaction test, the accessibility scan, and the visual regression check."*

**Why it matters:** Two distinct payoffs:

1. **Portfolio surface.** Per [CLAUDE.md](../../../CLAUDE.md), vyoh is explicitly freelance-positioning ("Senior frontend engineer ... freelance profile ... Angular-deep + React-competent + perf/build/migration specialist"). A `/storybook` deploy target on the same domain reads as "I think about components as a system, with documented variants, a11y states, and interactive demos" — a strong signal that's invisible from the app surface today. The audience for this is the person clicking through from a freelance proposal.
2. **Test-tier consolidation.** The audit found ~80 components with React Testing Library tests that render the component in a wrapper with mocked providers (Tooltip, MotionConfig reducedMotion="always", QueryClient with retry: false). The "Story as test" model collapses three artefacts (the story, the test file, the mock fixture) into one. The wrapper boilerplate moves to a Storybook decorator stack and is written once.

Combined with Gap 21 (visual regression) and Gap 22 (Playwright), Storybook 9 + Vitest addon + a11y addon is the single artefact that drives docs + interaction tests + axe scans + screenshot baselines — replacing four separate test patterns that are currently duplicated across files.

**Tension with Start:** None on the component-test side. The portfolio-surface deploy is a separate concern but small: Storybook 9's static build (`storybook build`) is a flat dir that any static host serves; can deploy alongside the main app on the same domain at `/storybook/*`.

**Caveat:** This is a significant addition (Storybook adds ~100MB to `node_modules` and a real config surface). Worth pairing with the *next* round of UI-arc pickup (e.g. accent system, editorial type, ambient hero in [elevation-arcs.md](elevation-arcs.md)) so stories get written for the components being built anyway, rather than as a retrofit pass on the existing component tree.

**How to apply:** Two phases.

1. **Pilot.** `npx storybook@latest init` in apps/web. Configure the Vitest addon per `10-testing.md` §5 (storybookTest plugin + browser-mode project). Write stories for 3-5 components from an upcoming arc — not a retrofit. Verify `pnpm test` discovers them and runs interaction + a11y assertions.
2. **Gradual fan-out.** Each new component shipped after the pilot gets a story-in-same-commit (extends the existing test-in-same-commit rule per [feedback_test_alongside_code](../../../home/node/.claude/projects/-workspaces-vyoh-gg/memory/feedback_test_alongside_code.md)). Retrofit existing components opportunistically when their tests are touched.

**Effort:** Pilot ~3-4h including the addon plumbing + 3-5 story files + verifying the Vitest addon works against the existing happy-dom suite (some friction expected on the browser-mode project boundary). Fan-out is per-component and amortised into the work that touches each component.

**Decision posture:** Defer pickup until the next UI-arc starts — don't do a standalone retrofit pass.

### Gap 24 — Coverage thresholds gate only `lines`. Branch / function / statement coverage are uncovered — SHIPPED 2026-05-26

**Current state:** All three vitest configs gate coverage on `lines` only:

- [apps/web/vite.config.ts:77](../../../apps/web/vite.config.ts#L77) — `thresholds: { lines: 93 }`
- [apps/api/vitest.config.ts:19](../../../apps/api/vitest.config.ts#L19) — `thresholds: { lines: 94 }`
- [packages/shared/vitest.config.ts:14](../../../packages/shared/vitest.config.ts#L14) — `thresholds: { lines: 90 }`

**KB floor:** `10-testing.md` §3 — v8 coverage tracks lines, branches, functions, statements. *"v8 (default) ... less accurate for branch coverage; counts un-executed source-map regions imprecisely."* The 2026 best-practice is to gate on **all four** with branches as the load-bearing metric, because branch coverage is what catches an under-asserted conditional — a test that runs the branch but doesn't assert the per-branch outcome.

**Why it matters:** Today's coverage is already high (the owner ran a multi-day sweep per [feedback_test_alongside_code](../../../home/node/.claude/projects/-workspaces-vyoh-gg/memory/feedback_test_alongside_code.md)). The actual branch coverage number is unknown — could be 70%, could be 95%. A reducer with 100% line coverage but 60% branch coverage means tests exercise the function call but skip the conditional cases. Gating only on `lines` lets that erode silently as new branches land.

The shape of the fix is **floor-set thresholds at current actual** — find the current branches/functions/statements numbers from a coverage run, set thresholds at floor-minus-1 to give a small buffer, and treat any drop as a PR-blocking finding.

**Tension with Start:** None.

**How to apply:** One commit. Run `pnpm coverage:cc` to read current branches/functions/statements per workspace. Update each vitest config:

```ts
thresholds: {
  lines: 93,        // existing
  branches: 85,     // example — set at floor of current actual
  functions: 90,    // example
  statements: 93,   // typically tracks lines
  perFile: false,   // keep package-level for now; flip to true if a hotspot needs file-level enforcement
}
```

Pair with: a one-line note in the coverage step of [.github/workflows/pipeline.yml](../../../.github/workflows/pipeline.yml) calling out that the CI summary now also surfaces branch coverage (it already does — just label it).

**Effort:** ~20 min including the coverage read + threshold tuning + CI verify.

### Gap 25 — Three separate Vitest configs; `test.projects` would unify them and prepare for browser-mode pilot

**Current state:** Each workspace has its own vitest config (apps/web embedded in [vite.config.ts](../../../apps/web/vite.config.ts), apps/api in [vitest.config.ts](../../../apps/api/vitest.config.ts), packages/shared in [vitest.config.ts](../../../packages/shared/vitest.config.ts)). `pnpm -r test` runs three Vitest processes sequentially. Coverage produces three separate lcov files that Codecov merges externally.

**KB floor:** `10-testing.md` §3 "Config and projects" — Vitest 4.x's `test.projects` array (renamed from `workspace` in 3.x, fully replaced 4.0) lets one root `vitest.config.ts` orchestrate multiple test environments. Each project gets its own `environment`, `setupFiles`, `include`, `exclude`. Standard 2026 shape: a `node` project for backend/shared, a `jsdom`/`happy-dom` project for component tests, and a `browser` project for visual/interaction tests.

**Why it matters:** Two payoffs:

1. **Coverage rollup.** `vitest --coverage` against the root config produces a single coverage report covering all projects. The current 3-lcov + Codecov merge works but a single rollup catches cross-package un-covered branches (a `@vyoh/shared` helper that's only used from `@vyoh/web` tests has its coverage credited to shared; a single project view sees the actual aggregate).
2. **Future browser-mode project is a one-line addition.** When Gap 21 (visual regression via Vitest browser mode) or Gap 23 (Storybook Vitest addon) lands, the right shape is a separate `browser` project in the same root config. With separate configs today, each addition requires touching apps/web's `vite.config.ts` and reasoning about Vite+Vitest plugin co-existence. With a root projects config, browser mode is its own slot.

**Tension with Start:** None.

**Why it's a "wrong shape for 2026" gap not a "broken" gap:** Nothing is broken today. The motivation is **preparing for browser-mode / Storybook adoption** — both of which want the projects shape. If the project never adopts those, this gap can stay open indefinitely.

**How to apply:** One commit (sequence after Gap 23's pilot if it lands; otherwise opportunistic).

1. Create `vitest.config.ts` at the workspace root with `test.projects` referencing each workspace's existing config (or inlining the per-workspace `test` blocks).
2. Update each workspace's `test` script to either remove (use root invocation) or alias to `--project=<name>`.
3. Update [.github/workflows/pipeline.yml](../../../.github/workflows/pipeline.yml) to call `pnpm vitest --coverage` from root instead of `pnpm -r test --coverage`.

**Effort:** ~45 min including verify pass. Defer if no concrete browser-mode/Storybook pickup is planned.

### Gap 26 — No `@testing-library/user-event` explicit dep; tests use lower-level `fireEvent` — SHIPPED 2026-05-26

**Current state:** [apps/web/package.json](../../../apps/web/package.json) has `@testing-library/react ^16.3.2` but no `@testing-library/user-event` (`ugrep` for the import string returns zero hits). The 225 component/hook tests use `fireEvent` or invoke handlers directly.

**KB floor:** `10-testing.md` §1 quotes Testing Library's mantra: *"the more your tests resemble the way your software is used, the more confidence they can give you."* `user-event` is the realistic-interaction primitive: it dispatches the full sequence of events a real user produces (`keydown` → `beforeinput` → `input` → `keyup` for a typed character, focus/blur for tab, paste-with-clipboard for paste). `fireEvent` dispatches a single event and skips the intermediate steps — which means tests can pass while real user interaction breaks.

**Why it matters:** The command palette is the canonical example. [apps/web/src/components/command-palette-dialog.test.tsx](../../../apps/web/src/components/command-palette-dialog.test.tsx) tests the keyboard shortcut and filter behaviour. `fireEvent.keyDown(document, { key: 'k', metaKey: true })` opens the dialog correctly in tests; a real `cmd+k` in Chrome triggers focus + IME / shortcut handling that `fireEvent` skips. user-event's `userEvent.keyboard('{Meta>}k{/Meta}')` matches real browser behaviour.

The grammar parser in `parse-palette-verb` is also a typing flow; tests that exercise it via `fireEvent.change(input, { target: { value: 'foo' } })` don't fire the per-character handlers a real typist would, masking debouncing or focus-shift bugs.

**Tension with Start:** None.

**How to apply:** One commit. `pnpm --filter @vyoh/web add -D @testing-library/user-event`. The migration is opportunistic — new tests get `userEvent.setup()` + `await user.click(...)` / `await user.keyboard(...)` from the start; existing tests get migrated when they're touched for other reasons. No big-bang rewrite needed.

**Effort:** ~5 min to add the dep. Per-test migration is per-test.

### Gap 27 — `apps/api` vitest only includes `*.spec.ts`; web includes both `.test.` and `.spec.`. Silent-skip risk on an api test accidentally named `.test.ts` — SHIPPED 2026-05-26

**Current state:**

- [apps/api/vitest.config.ts:12](../../../apps/api/vitest.config.ts#L12) — `include: ["src/**/*.spec.ts"]`
- [apps/web/vite.config.ts:65](../../../apps/web/vite.config.ts#L65) — `include: ["src/**/*.{test,spec}.{ts,tsx}"]`
- [packages/shared/vitest.config.ts:6](../../../packages/shared/vitest.config.ts#L6) — `include: ["src/**/*.{test,spec}.ts"]`

api uses Nest's `.spec.ts` convention, web/shared use Vitest's `.test.ts` convention. The configs encode that — *but the api include is `.spec.ts` ONLY*, so an api file accidentally named `foo.test.ts` is silently un-run. Today 0 api files match `.test.ts` so this is latent rather than active, but the next session that copies a test pattern from web into api could trip it without any failure signal.

**KB floor:** `10-testing.md` §2 — "Pick one definition per repo and document it." The same logic applies to file naming; consistency across the monorepo prevents the silent-skip class of bug.

**Why it matters:** This is a hygiene gap, not a correctness gap today. The right fix is to broaden the include to `.{test,spec}.ts` everywhere, accepting both conventions. The cost is zero (no existing tests are renamed; future tests can use either suffix).

**Tension with Start:** None.

**How to apply:** One commit. Change [apps/api/vitest.config.ts:12](../../../apps/api/vitest.config.ts#L12) include to `["src/**/*.{test,spec}.ts"]`. Run `pnpm --filter @vyoh/api test` — expected: identical test count (no `.test.ts` files exist today). The change is purely a future-proofing one.

**Effort:** ~5 min.

### Round 7 non-gaps (worth knowing, no action)

These are strong-adoption signals confirming the testing stack is correctly modern:

- **Vitest 4.1 is fully adopted.** All three workspaces on `vitest ^4.1.5` + `@vitest/coverage-v8 ^4.1.6`. Matches KB §3 baseline (4.0 Dec 2025, 4.1 line is current as of April 2026).
- **happy-dom is the correct env choice.** Lighter than jsdom, well-supported in vitest 4. KB §3 doesn't prescribe one over the other; both are fine.
- **jest-axe usage is exactly the documented pattern.** [apps/web/src/components/accessibility.test.tsx](../../../apps/web/src/components/accessibility.test.tsx) uses `configureAxe` with the `color-contrast` + `aria-hidden-focus` carve-outs that KB §8 explicitly calls out as the happy-dom standard. The convention is also enshrined in [docs/repo-conventions.md § "Axe-scan new interactive components"](../repo-conventions.md).
- **Snapshot use is restrained and correct.** Exactly 1 file uses snapshots: [apps/web/src/lol/_shared/static/rich-description.snapshots.test.ts](../../../apps/web/src/lol/_shared/static/rich-description.snapshots.test.ts). Inline snapshots, drift-detection use case (wiki HTML through sanitiser), explanatory comments on every fixture's source. Matches KB §13 "useful when" pattern exactly — not debt.
- **Same-commit test enforcement is already a convention.** [docs/repo-conventions.md § "New interactive surfaces get a test in the same commit"](../repo-conventions.md) + [feedback_test_alongside_code](../../../home/node/.claude/projects/-workspaces-vyoh-gg/memory/feedback_test_alongside_code.md). KB §1's trophy-shape recommendation depends on this; the project enforces it.
- **API's `oxc: false` in [apps/api/vitest.config.ts:10](../../../apps/api/vitest.config.ts#L10) is deliberate and correct.** Already noted in Round 6 non-gaps — Nest decorator metadata needs SWC, oxc doesn't yet emit it. Carries over to the testing audit as a non-issue.
- **API's `Logger.overrideLogger(false)` in [apps/api/test/setup.ts:4](../../../apps/api/test/setup.ts#L4)** is the canonical fix for the "NestJS Logger floods test output" gotcha noted in [CLAUDE.md "tokf test filters suite-level results but not per-test framework-logger output"](../../../CLAUDE.md). Already handled.
- **Codecov integration is present.** [.github/workflows/pipeline.yml:46-53](../../../.github/workflows/pipeline.yml#L46-L53) uploads three lcov files with workspace flags. Coverage trend is observable per-PR.
- **No `vi.fn()`-as-component-mock patterns.** The mock surface is restrained to module-level `vi.mock('@tanstack/react-router', ...)` and `vi.mock('@/identity/use-me', ...)` — exactly the boundary the KB §3 mocking section recommends ("mock at the module boundary, not the component boundary").
- **`vi.useFakeTimers` usage is bounded.** 15 sites total; not a "every test uses fake timers" smell. The KB §3 fake-timers gotcha (async + fake-timers deadlock) is the kind of thing to watch but no specific finding today.
- **No mutation testing today is the right default for this project shape.** Stryker pays off on pure-logic packages with rich branching (parsers, formatters, financial calcs) — `@vyoh/shared` has some of this profile (sanitize-rich-html, parse-palette-verb, rank-history) but the cost-vs-signal at this codebase size doesn't justify it yet. Re-evaluate when one of those modules gets a public-npm extraction (per [case-study-topics.md](case-study-topics.md)).
- **No property-based testing today is a soft gap.** `parse-palette-verb` (encode/decode round-trip), `sanitize-rich-html` (idempotency), and `strip-wikitext` (idempotency, no-HTML-survives) are all classic fast-check candidates. Not promoted to a numbered gap because the existing unit tests are strong and the marginal catch rate is unknown for these specific functions. Treat as a "consider when next touching that module" nudge rather than a do-now item.
- **No OpenAPI contract testing today.** The api is a Nest 11 service that doesn't expose an OpenAPI spec; the web hits it with hand-typed wrappers around `@vyoh/shared` types. Could become a gap if a third consumer joins (e.g. a future React Native app, or a public api for portfolio purposes). Defer until then.

### Round 7 bundling

| Bundle | Gaps | Effort | Slot |
|---|---|---|---|
| ~~**T — Coverage thresholds + include-pattern unification + user-event dep**~~ | #24, #26, #27 | ~30 min | **SHIPPED 2026-05-26** (9a0f608c) — all three configs gate four metrics, api includes `{test,spec}.ts`, `user-event` is a web devDep |
| **U — MSW handler set + first 5-10 file migrations** | #20 (infra) | ~2h | Ship now, infra commit; mechanical fan-out follows |
| **V — MSW fan-out across remaining 15 files** | #20 (rest) | ~2-3h | Multi-commit, incremental; can interleave with feature work |
| **W — Playwright minimal config + 5-7 axe-clean smoke tests + CI E2E job** | #22 | ~3-4h | Ship after Bundle U (MSW handlers reusable in Playwright via service-worker mode if desired later) |
| **X — Visual regression on splash + 6-8 high-stakes surfaces** | #21 | ~2-3h | Ship after Bundle W (uses Playwright's `toHaveScreenshot()`) |
| **Y — Storybook 9 pilot during next UI-arc pickup** | #23 | ~3-4h pilot | Defer until next UI-arc starts; pair with that arc's components |
| **Z — Root `vitest.config.ts` with `test.projects`** | #25 | ~45 min | Defer until Bundle X or Y creates a concrete need (browser-mode project) |

Bundle ordering rationale: T is pure hygiene and atomic. U is the load-bearing infra change that unblocks both Storybook and Playwright reuse later. W can land before or after U but reading MSW handlers from the same source as web tests is the cleaner shape. X depends on W. Y is the largest single commitment and should not be standalone — pair with a UI-arc. Z is preparation for browser-mode and is dead weight until something needs it.

---

## Round 8 — SEO audit (2026-05-24)

Audited `apps/web` against `~/.claude/knowledge/frontend-2026/13-seo.md`. Surfaced six new gaps (28–33). The structural CSR-vs-SSR gap (KB §8: AI crawlers lag JS rendering by 3–5 years) is already tracked in [tanstack-start-migration.md](tanstack-start-migration.md) and not re-raised here. Gap 1 follow-up (site-wide OG image) and Gap 16 (match-detail localhost `og:image` URL) remain open and are referenced rather than duplicated.

### Gap 28 — `robots.txt` is silent on every AI crawler token — SHIPPED 2026-05-25

**Current state:** [apps/web/public/robots.txt](../../../apps/web/public/robots.txt) is three lines: `User-agent: *`, `Allow: /`, `Sitemap: …`. No mention of `Google-Extended`, `GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `ClaudeBot`, `Claude-User`, `PerplexityBot`, `Perplexity-User`, `CCBot`, `Applebot-Extended`, `Meta-ExternalAgent`, `Bytespider`. The `Allow: /` is also redundant (default behavior) and serves only as documentation.

**KB floor:** `13-seo.md` §5 — "AI vendors now publish dedicated user-agents. Treating them as a distinct policy layer from search-index crawlers is the standard pattern in 2026." Sites are expected to make explicit decisions for each token, not rely on `User-agent: *` defaults.

**Why it matters for this project specifically:** vyoh.gg is a freelance-positioning portfolio (per [self-portrait-surfaces.md](self-portrait-surfaces.md)). The decision matrix is unusual for the project shape:

- **Training crawlers** (`GPTBot`, `ClaudeBot`, `CCBot`, `anthropic-ai`, `Meta-ExternalAgent`, `Bytespider`) — owner is the *target* of LLM-driven freelancer search. Letting them ingest the site is the desired outcome, not a leak. **Decision: Allow.**
- **Retrieval/search crawlers** (`OAI-SearchBot`, `Perplexity-User`, `ChatGPT-User`, `Claude-User`, `PerplexityBot`) — these are how "Anthropic-deep React engineer with TanStack experience" queries reach the site. **Decision: Allow.**
- **Google-Extended** — opt-out of Gemini training without affecting search index. The same allow-training rationale applies: no reason to opt out. **Decision: Allow (omit or set Allow:/).**
- **Applebot-Extended** — Apple Intelligence training opt-out. Same reasoning. **Decision: Allow.**

The portfolio's positioning logic flips the usual default. Most production sites in 2026 either block training tokens (Reddit/NYT model — protect content) or block all AI (Cloudflare default — pure caution). vyoh.gg has the opposite incentive and that decision deserves to be in the file rather than implicit.

**Tension with Start:** None. `robots.txt` is served from `public/`.

**How to apply:** One commit. Rewrite [robots.txt](../../../apps/web/public/robots.txt) with explicit `User-agent:` groups for each named token + a brief comment recording the "allow training because portfolio" decision so the next reviewer understands the intent. Reference: KB §5 token table.

**Effort:** ~10 min.

### Gap 29 — Zero JSON-LD anywhere; no `Organization`, `Person`, `BreadcrumbList`

**Current state:** `ugrep -r 'ld\+json' apps/web/src apps/web/index.html` returns nothing. The site is a self-portrait portfolio of a named person yet ships zero entity-reconciliation signal.

**KB floor:** `13-seo.md` §3 — `Organization` JSON-LD on the homepage is the standard root-only schema; `Person` is the E-E-A-T-aligned entity for author/owner pages; `BreadcrumbList` belongs on every section page deeper than one click from the root.

**Why it matters for this project specifically:** Three different surfaces have unrendered schema right now:

1. **Homepage** — should ship `Organization` (or, since this is a personal project, `Person` is more accurate). `sameAs` array drives Knowledge Graph reconciliation against GitHub, LinkedIn, the owner's other profiles. Without it, AI Overviews and Perplexity answers about "Jonas freelance React Angular" can't link the site to the owner's other web presence — the citation breaks.
2. **Match-detail** — has a visible breadcrumb component ([routes/lol/$accountSlug/matches/$matchId.tsx:58-83](../../../apps/web/src/routes/lol/$accountSlug/matches/$matchId.tsx#L58-L83)) but no `BreadcrumbList` markup. KB §3 explicitly warns against invisible breadcrumbs (cloaking-adjacent); the opposite — visible breadcrumb without schema — is the normal "we forgot" pattern.
3. **Champion-detail** — has its own breadcrumb-style nav. Same gap.

**KB-deprecated types to NOT add:** `FAQPage` (deprecated 2026-05-07), `HowTo` (removed 2024), `Course`/`Book`/`ClaimReview`/`SpecialAnnouncement` (retired June 2025). None of these are relevant to this project, but worth recording in the gap so a future "add JSON-LD" pass doesn't reach for them.

**Tension with Start:** None. JSON-LD blocks are inert `<script>` tags that work identically in CSR or SSR. Adding them to `index.html` (for `Organization`) and to per-route `head()` (for `BreadcrumbList`) is the standard pattern.

**How to apply:** Three sub-commits, atomic each:

- `Organization`/`Person` block in [index.html](../../../apps/web/index.html) with `name`, `url`, `image`, `sameAs` array of social profiles.
- `BreadcrumbList` in match-detail's `head()` (after Gap 31 lands, which expands `head()` coverage). Each item: position, name, item URL — final item omits `item`.
- `BreadcrumbList` in champion-detail's `head()` once that route gains one.

**Effort:** ~30 min for the `Organization` block (including assembling the `sameAs` URL list); ~5 min each for the breadcrumb additions once `head()` exists on those routes.

### Gap 30 — Sitemap ships `changefreq` and `priority` (ignored), no `lastmod` (the only field Google honors) — SHIPPED (static 2026-05-25, dynamic 2026-07-27)

**Current state:** [apps/web/public/sitemap.xml](../../../apps/web/public/sitemap.xml) has 4 entries, each with `<changefreq>` and `<priority>`. None have `<lastmod>`. The file is hand-maintained.

**KB floor:** `13-seo.md` §4 — "Google ignores `changefreq` and `priority` entirely (confirmed by Gary Illyes 2017). `lastmod` is the only optional element Google honors, and only when it's truthful — populating `lastmod` with the current date on unchanged URLs trains Google to ignore your `lastmod` permanently."

**Why it matters:** Two costs from the current shape — (a) the unused fields bloat the file and lie about the project's freshness signal accuracy; (b) the absence of `lastmod` means Google has no per-URL crawl-budget hint, so every crawl re-fetches every URL.

**Tension with Start:** None for the static routes. Dynamic routes (matches, champions, accounts) become a different question — they need either a build-time sitemap-index generator or a runtime route serving `sitemap.xml` (KB §4 Static SPA row: "Generate at build time via a Vite plugin or a postbuild script; commit `public/sitemap.xml` or write it during `vite build`. Never try to generate at runtime from a static host.").

**How to apply:**

- Atomic now: drop `changefreq`/`priority` from the 4 static entries; add `<lastmod>` derived from a meaningful date (git mtime of the corresponding route file, or simply the last meaningful redesign date for top-level routes). Format: `YYYY-MM-DD`.
- Deferred: Vite-postbuild generator that walks the route tree + queries the DB for `accountSlug`, `matchId`, `championAlias`, `appid` slugs. Belongs in a sitemap-arc note (not created yet) since it intersects with the api boundary and would benefit from being a worked example for a future case-study topic.

**Effort:** ~10 min for the static cleanup; ~2h for the dynamic generator (separate arc).

### Gap 31 — Per-route `head()` only on match-detail; every other route inherits the same `<title>vyoh.gg</title>` and root canonical — MOSTLY SHIPPED 2026-06-07

Items 1 (profile), 2 (champion), 3 (Steam game-detail) **shipped 2026-06-07** alongside [og-image-pipeline.md](og-image-pipeline.md) C1–C4 — each carries a per-route title (static fallback + `useEffect` enrichment of `document.title` for the slug-keyed routes, so the tab label reads `gameName#tagLine` / game name instead of the opaque URL segment), description, OG meta, and `twitter:card: summary_large_image`. Items 4 (`/` explicit head()) and 5 (`/status` noindex) remain open — both are independent ~10-min lifts; can ship in any order.

**Current state:** `head:` exports exist on exactly one route — [routes/lol/$accountSlug/matches/$matchId.tsx:35-55](../../../apps/web/src/routes/lol/$accountSlug/matches/$matchId.tsx#L35-L55). Every other route renders the static `<title>vyoh.gg</title>` from [index.html:22](../../../apps/web/index.html#L22) and inherits `<link rel="canonical" href="https://vyoh.gg/">` regardless of the actual URL.

The practical impact:

- **Browser tab** for `/lol/SeargentJonas-EUW/matches`, `/steam/game/440`, `/lol/SeargentJonas-EUW/champions/Yasuo` — all read `vyoh.gg`. Indistinguishable from each other when several tabs are open.
- **SERP titles** — Google sees `vyoh.gg` for every indexed URL. Duplicate-title is the most common "low-quality" signal per KB §1.
- **Canonical** — every page declares itself a duplicate of `/`. Per KB §6, "Canonical to a URL that itself canonicals elsewhere" is on the common-mistakes list; the variant here is worse (all pages canonicalize to root). Google will likely override based on URL signals, but the markup is actively misleading.

**Overlap with Round 5 Gap 15:** Round 5 noted "zero route loaders" + match-detail being the only `head()` site. This gap extends that finding from "we need loaders" to "the metadata side alone is shippable today without SSR" — `head()` runs client-side in TanStack Router 1.x and the `<head>` tags are still parsed by every social/AI crawler that does render the page (Googlebot per KB §8 runs current stable Chromium; AI crawlers don't, which is why the canonical static fallback in [index.html](../../../apps/web/index.html) still has to be accurate).

**KB floor:** `13-seo.md` §1 + §6 + §15 — every public page ships a unique `<title>` (≤60 chars), self-referential canonical, unique description.

**Tension with Start:** None for landing per-route `head()` now. When Start ships, `head()` runs server-side instead of client-side — the API surface is the same per [05-frameworks.md §2 head()/loader pairing pattern]. Investing in per-route `head()` today is forward-compatible.

**How to apply:** Add `head()` to the high-traffic public routes in this order:

1. `/lol/$accountSlug` — title `{accountSlug} · LoL · vyoh.gg`, description from real data (rank + main role if available, static fallback if not), canonical = absolute URL.
2. `/lol/$accountSlug/champions/$championAlias` — title `{championName} · {accountSlug} · vyoh.gg`, canonical, og:image (champion splash, already available via image proxy).
3. `/steam/library/$appid` — title `{gameName} · Steam · vyoh.gg`, canonical, og:image (game header from Steam API).
4. `/` — explicit `head()` even though it duplicates index.html, so the canonical pattern is uniform across all routes.
5. `/status` — title `Status · vyoh.gg`, `<meta name="robots" content="noindex">` (operational dashboard, not portfolio content).

`og:image` per-route is the natural upgrade path — see Gap 1 follow-up; the og-card pipeline at [apps/api/src/og](../../../apps/api/src/og) already serves match cards and can be extended.

**Effort:** ~2h end-to-end for the five routes; can ship route-by-route. The single load-bearing decision is the absolute-URL builder helper — needs to be a shared utility so canonical/og:url strings stay consistent (see Round 5 Gap 16 localhost-bug for what happens when each call site reinvents the URL).

### Gap 32 — Twitter card is `summary` (small thumbnail); should be `summary_large_image` once OG image lands — SHIPPED 2026-06-07

Flipped to `summary_large_image` in [index.html](../../../apps/web/index.html) in the same commit that wired the dynamic `/og/home.png` baseline (per [og-image-pipeline.md](og-image-pipeline.md) C3). Every per-route `head()` added in C1–C4 also declares `twitter:card: summary_large_image`. `og:image:alt` not added — defer to a separate ~5-min sweep if any AI assistant reading proves it matters.

**Current state:** [apps/web/index.html:21](../../../apps/web/index.html#L21) declares `<meta name="twitter:card" content="summary" />`. The `summary` card type renders a small square thumbnail (1:1, min 144px); `summary_large_image` renders the 1200×630 full-bleed card.

**KB floor:** `13-seo.md` §2 — "summary_large_image (1200×628, ratio 1.91:1) for articles." The 1:1 `summary` card is for compact listings, not main-content pages.

**Why it matters:** The card type is a 30-second swap that's load-bearing for what a shared link looks like in any X/Twitter unfurl, Discord embed (which respects `twitter:card`), and several smaller previewers. Sitting on `summary` while the project doesn't ship an OG image at all is consistent; once Gap 1 follow-up lands (the deferred 1200×630 OG image), the card type must flip in the same commit or the new OG image renders as a 144px thumbnail in X.

**How to apply:** Pair with Gap 1 follow-up: when the static OG image PNG lands, change [index.html:21](../../../apps/web/index.html#L21) to `summary_large_image` in the same commit. Add `<meta property="og:image:alt" content="…" />` (KB §2: "read aloud by some assistants when the link is shared in conversational AI"). Don't flip in isolation — `summary_large_image` without an image is wasted markup.

**Effort:** ~5 min, but coupled to Gap 1 follow-up.

### Gap 33 — No `max-image-preview:large` directive; Google Discover ineligible — SHIPPED 2026-05-25

**Current state:** [apps/web/index.html](../../../apps/web/index.html) has no `<meta name="robots">` tag (defaults to `index, follow`). Per KB §1 the robots directive `max-image-preview:large` is "required for Discover eligibility."

**KB floor:** `13-seo.md` §1 — list of useful robots directives, with `max-image-preview:large` flagged as Discover-required.

**Why it matters (and why it's a soft gap for this project):** Google Discover is the mobile content feed — eligibility requires high-quality images, recency signals, and `max-image-preview:large`. The site is unlikely to chase Discover traffic actively, but the directive is free, has zero risk, and signals "site is set up correctly" to any SEO audit. The same line slot also takes `max-snippet:-1` (allow any snippet length) — also free, also no risk.

**Tension with Start:** None.

**How to apply:** One line in [index.html](../../../apps/web/index.html), or roll into the per-route `head()` work (Gap 31) so the directive applies via the route layer rather than the static template. Site-wide-in-index.html is the simpler shape; per-route only matters when individual routes need different snippet rules (e.g. `/status` getting `noindex`).

```html
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
```

**Effort:** ~2 min.

### Round 8 non-gaps (worth knowing, no action)

- **No llms.txt** — KB §10 explicitly: "No major AI vendor has committed to consuming llms.txt as of May 2026." Adoption ~10% of measured domains. KB calls it "high-ROI for developer-tool docs, optional for marketing sites." This project is portfolio-shaped, not docs-shaped, so no action. Re-evaluate if the project ever publishes a public API spec or SDK.
- **theme-color is single-value (not `prefers-color-scheme` paired)** — site is dark-only with `<html class="dark">` and ships a single `#0a0a0a` value. KB §1 shows the `media`-attribute variant for dark+light; not applicable here. Non-issue.
- **No hreflang** — site is English-only. Non-issue unless a Dutch/French variant ever ships.
- **URL trailing-slash inconsistency is minor** — canonical declares `https://vyoh.gg/` (with slash) while internal links to `/lol`, `/steam`, `/status` are slash-less. Not flagged as a gap because TanStack Router renders consistently and no duplicate-content signal has appeared in practice. Watch if Search Console ever lights up.
- **The CSR-vs-SSR structural blocker is not re-raised** — [tanstack-start-migration.md](tanstack-start-migration.md) already owns it. AI crawlers (ChatGPT-Search, Perplexity, ClaudeBot per KB §8) need static HTML; the head-tag work in Round 8 is the half of the SEO floor that's shippable *without* SSR. The other half is the migration.
- **Match-detail localhost `og:image` URL is already in quick-wins** — Round 5 Gap 16; not duplicated. SEO audit confirms it's the only `head()` site in the codebase, which makes the localhost bug both narrower (one file) and more impactful (the only route currently shipping per-route OG).
- **Image SEO is adequate where it matters** — KB §13 requires `fetchpriority="high"` on LCP image. Splash backdrops have been audited under [unified-image-fallback](../../../home/node/.claude/projects/-workspaces-vyoh-gg/memory/project_unified_image_fallback.md); the splash component uses native lazy/eager loading appropriately. No new gap.
- **`Person` vs `Organization` choice for the homepage JSON-LD** — KB doesn't prescribe a winner. For a personal portfolio Person is more accurate (owner is the entity, not a company); for credibility-projection Organization can imply scale. Recording the call here so Gap 29's implementation doesn't churn on the choice: ship `Person` (with `worksFor` only if a freelance entity name exists), and revisit if positioning ever pivots toward agency framing.

### Round 8 bundling

| Bundle | Gaps | Effort | Slot |
|---|---|---|---|
| ~~**AA — robots.txt AI crawler tokens + sitemap `lastmod` cleanup + `max-image-preview:large`**~~ | #28, #30 (static part), #33 | ~25 min | **SHIPPED 2026-05-25** (7b3fc365); the robots directive now lives in `__root.tsx` since Start retired `index.html` |
| **AB — `Organization`/`Person` JSON-LD in index.html + OG image baseline + twitter card flip** | #29 (homepage), Gap 1 follow-up, #32 | ~1h once OG image PNG is captured | Ship after a marquee surface to screenshot exists |
| **AC — Per-route `head()` rollout across 5 high-value routes + absolute-URL helper** | #31, #29 (breadcrumb part) | ~2h | Items 1–3 2026-06-07; item 4 (`/`) complete by 2026-07-27, when 84861ca5 gave every page its own canonical. **Open:** item 5 (`/status` passes no `noindex` to `routeMeta`) and the #29 breadcrumb part |
| ~~**AD — Vite-postbuild dynamic sitemap generator**~~ | #30 (dynamic part) | ~2h | **SHIPPED 2026-07-27** (84861ca5) as a server route rather than a postbuild step — [sitemap.ts](../../../apps/web/src/lib/sitemap.ts) dates each patch page by its patch date |

Bundle ordering rationale: AA is pure config and ships today with zero risk — the AI crawler decision is documented in Gap 28 so the file doesn't need to be re-derived. AB is gated on the deferred OG image; until that lands, the JSON-LD + twitter-card work is best paired with the image so a single commit moves the social-preview story end-to-end. AC is the largest mechanical change and benefits from a shared absolute-URL helper to prevent another Gap 16 (localhost in og:image) recurrence. AD is the only piece that wants a working note before pickup.

## Round 9 — Data-visualization audit (2026-06-14)

Phase 1 of the File 20 (Data Viz) domain sweep ([frontend-2026-kb-expansion.md](frontend-2026-kb-expansion.md), [frontend-2026-sweep-queue.md](frontend-2026-sweep-queue.md)). Audited every chart surface in `apps/web` against the forthcoming `20-data-visualization.md` scope. Inventory: **7 Recharts files** (match gold-lead / lane-phase / map-overlay area charts, profile LP-history + trend-KDA + champion-WR line charts, live team-comp radar), **2 visx-based SVG charts** (death-matchup heatmap, champion position hexbin via `d3-hexbin`), **1 CSS-grid heatmap** (trend-time-heatmap, 24×7), **1 `react-calendar-heatmap`** (activity calendar), **5 hand-rolled SVG/CSS micro-charts** (sparkline primitive, session-fatigue + wr-trajectory polylines, win-rate-bar, match-pips). Shared infra is healthy: [chart-palette.ts](../../../apps/web/src/lib/chart-palette.ts) role slots (post-V8) and [chart-tooltip.tsx](../../../apps/web/src/components/chart-tooltip.tsx) `ChartTooltipShell`. The audit surfaced three gaps (34–36); the chart-a11y story is the live one.

### Gap 34 — Custom heatmaps expose their data pointer-only; no keyboard or screen-reader path

**Current state:** The interactive heatmaps surface every datum through a Radix hover tooltip and nothing else. [trend-time-heatmap.tsx](../../../apps/web/src/lol/trends/trend-time-heatmap.tsx) (168 `<div>` cells, win-rate by hour-of-week) and [trend-death-matchup-heatmap.tsx](../../../apps/web/src/lol/trends/trend-death-matchup-heatmap.tsx) (visx SVG, deaths by opponent × game-minute bucket) have no focusable cells, no per-cell ARIA, and no `tabIndex`. The SVG charts carry a root `role="img"` + a one-line `aria-label` (good for "what is this"), but the *values* are unreachable without a pointer. By contrast the 7 Recharts charts get keyboard navigation + per-point aria for free — Recharts 3 enables `accessibilityLayer` by default (verified against the 3.0 migration guide; project is on `recharts@3.8.1`), so arrow-key traversal of data points already works there.

**KB floor:** Chart a11y is the genuinely-underdocumented area File 20 is meant to cover — what screen readers actually do with SVG charts, table-fallback patterns, `role="img"` + structured description vs navigable data points. A heatmap whose only affordance is `:hover` fails the floor twice: keyboard users can't reach it and SR users get a single label for a 168-cell grid.

**Why it matters for this project specifically:** vyoh is a freelance-positioning portfolio; an a11y reviewer tabbing the Trends tab is exactly the audience. The custom heatmaps are also the most visually distinctive viz on the site (the bits a reviewer lingers on), so the gap sits on the highest-attention surface.

**Tension with Start:** None — purely client-side component work.

**How to apply:** Two routes, escalating cost. (a) Cheap: give each heatmap a visually-hidden `<table>` caption/summary as the SR fallback (Gap 35's shared fix covers this). (b) Fuller: make cells `role="gridcell"` in a `role="grid"` with roving `tabIndex` + arrow-key handling, mirroring the keyboard model Recharts already gives the cartesian charts. Start with (a); (b) only if an audit pass specifically calls the heatmaps out.

**Effort:** (a) ~30 min per heatmap once the shared table-fallback primitive exists; (b) ~2–3h for the full grid keyboard model.

### Gap 35 — No data-table fallback for any chart, anywhere

**Current state:** Not one of the ~16 chart surfaces ships a `<table>` (or visually-hidden equivalent) carrying the underlying series. SR users and "I want the numbers" users get the visual encoding only. The closest thing is the hover tooltip, which is pointer-gated and ephemeral.

**KB floor:** The table-fallback (a visually-hidden `<table>` mirroring the chart's data, the chart itself `aria-hidden` or `role="img"` with a short description) is the canonical, most-portable chart-a11y pattern — it degrades to the most universally-supported AT surface there is. File 20 should document it as the default for any chart that isn't trivially summarisable in one sentence.

**Why it matters for this project specifically:** The data is genuinely interesting as *numbers* (LP deltas, per-bucket win rates, KDA trajectory) — a table fallback isn't only an a11y concession here, it doubles as a "show me the data" affordance that suits a portfolio's analytically-minded audience. It also composes with the project's existing strength: the sparkline + champion-table patterns mean tabular viz is already idiomatic.

**Tension with Start:** None.

**How to apply:** Build one shared primitive — `<ChartDataTable caption rows columns />` in `apps/web/src/components/` (or a `figure` wrapper that takes the chart as children + a `data` prop and renders the visually-hidden table beside it). Adopt it chart-by-chart, highest-traffic first (LP history, trend-KDA). This is the load-bearing artefact that also unblocks Gap 34(a).

**Effort:** ~1–2h for the primitive + first two adoptions; ~15 min per chart thereafter.

### Gap 36 — Three charting approaches with no documented decision boundary

**Current state:** The app reaches for Recharts (standard cartesian: area/line/radar), visx + `d3-hexbin` (bespoke layout — brushable LP axis, hexbin map, matchup heatmap), and hand-rolled SVG (`200×48` sparkline-scale polylines: session-fatigue, wr-trajectory, the sparkline primitive) — plus `react-calendar-heatmap` for the activity calendar. The split is actually *sound* (Recharts where its components fit, d3-as-utilities-under-React-DOM where fine control is needed, raw SVG where a charting lib is overkill), but the boundary lives only in the code, not in any rule. A future session adding a chart has no stated guidance and could reasonably reach for the wrong tool (e.g. pulling in Recharts for a 12-point sparkline, or hand-rolling a cartesian chart Recharts would give for free).

**KB floor:** File 20's library-landscape section is explicitly decision-shaped ("you already know React; do you need a chart grammar or chart components?", plus the d3-as-utilities-not-renderer pattern). vyoh has already *answered* that question three times in code — the gap is that the answer isn't written down.

**Why it matters for this project specifically:** This is the cheapest gap to close and the highest-leverage for the KB: the decision rule vyoh arrived at empirically is exactly the grounded content Phase 2 of the sweep is supposed to distill outward.

**Tension with Start:** None.

**How to apply:** Codify the boundary as a `library-shortlist.md` decision (done in this same Phase 1 — see the "Data Visualization" section there) and, if it proves load-bearing, promote a one-paragraph "which charting tool" rule into `repo-conventions.md` next to the chart-palette guidance. No code change.

**Effort:** Doc-only; folded into this sweep.

### Round 9 non-gaps (worth knowing, no action)

- **Recharts `accessibilityLayer` is already on.** The instinct "the Recharts charts have no `role`/`aria-label`, that's an a11y gap" is wrong on `recharts@3.8.1` — v3 flipped `accessibilityLayer` to default-`true`, so the charts ship keyboard arrow-key traversal + per-point aria automatically. The real a11y debt is in the *custom* viz (Gap 34), not the Recharts surfaces. Recorded so a future audit doesn't re-raise it.
- **Chart palette hardcoded hex is deliberate, not drift.** `CHART_TREND`/`CHART_POSITIVE`/`CHART_NEGATIVE` are sRGB hex by design — the V8 consolidation comment in [chart-palette.ts](../../../apps/web/src/lib/chart-palette.ts) states semantics (win/loss emerald/rose) must *not* follow the per-subject accent cascade, and deeper theme participation (`CHART_TREND → --theme-muted`) needs eyes on the Trends tab first. Not a gap; an intentionally-parked design knob.
- **No SVG-DOM weight cliff; canvas/WebGPU/LTTB downsampling not needed.** Every chart is SVG with a low, structurally-bounded point count — match timelines ~30–40 points, heatmaps ≤168 cells, LP history bounded by the match selector. None approach the ~1–2k-node range where SVG DOM weight breaks and a canvas renderer (ECharts) or pre-render downsampling (LTTB) earns its complexity. Deferred-by-default; **trigger to revisit:** any single chart rendering >1k data points (e.g. a full-season per-game scatter, or a sub-minute-resolution timeline).
- **`ResponsiveContainer` / visx `ParentSize` ResizeObserver count is fine.** Multiple instances mount per Trends/match-detail view but each is bounded and none are in a virtualised row, so no observer-thrash concern at current scale.

### Round 9 bundling

| Bundle | Gaps | Effort | Slot |
|---|---|---|---|
| **BA — shared `ChartDataTable` / `<figure>` table-fallback primitive + first two adoptions (LP history, trend-KDA)** | #35, unblocks #34(a) | ~1–2h | **Shipped 2026-06-14** — primitive `chart-data-table.tsx` (+ axe test); adopted in trend-KDA + LP-history. Closes #35; #34(a) (heatmaps) now unblocked for BB |
| **BB — visually-hidden table fallback on the two custom heatmaps** | #34(a) | ~1h after BA | **Shipped 2026-06-14** — `ChartDataTable` adopted in trend-time-heatmap (slot × games × WR) + trend-death-matchup-heatmap (opponent × per-bucket deaths). Closes #34(a) (SR half). Death-matchup table uses `useChampionName()` |
| ~~**BC — descriptive `aria-label` audit pass across the 7 Recharts charts**~~ | part of #34 | ~30 min | **SHIPPED 2026-06-14** — recorded in quick-wins.md |
| **BD — charting-tool decision rule** | #36 | doc-only | Done in this Phase 1 (library-shortlist); promote to repo-conventions if it recurs |
| **BE — full `role="grid"` keyboard model on heatmap cells** | #34(b) | ~2–3h | Defer; only if an a11y review calls the heatmaps out specifically |

Bundle ordering rationale: the table-fallback primitive (BA) is the keystone — it satisfies Gap 35 directly and is the cheapest path to Gap 34's SR half, so it ships first and BB/BC chain off it. BD is already done (doc-only). BE is the only piece large enough to want its own justification and is explicitly gated on a reviewer flagging it.
