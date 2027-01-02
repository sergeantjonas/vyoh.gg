# vyoh.gg

[![pipeline](https://github.com/sergeantjonas/vyoh.gg/actions/workflows/pipeline.yml/badge.svg?branch=main)](https://github.com/sergeantjonas/vyoh.gg/actions/workflows/pipeline.yml)
[![codecov](https://codecov.io/gh/sergeantjonas/vyoh.gg/branch/main/graph/badge.svg)](https://codecov.io/gh/sergeantjonas/vyoh.gg)

A personal cross-platform gaming dashboard. Aggregates League of Legends (Riot API) and Steam (Steam Web API) into a single view of my gaming life: match history, performance trends, playtime distribution, achievements.

Built as a portfolio project — equal parts hobby and engineering case study. The README grows alongside the code.

## Status

Personal cross-platform gaming dashboard, locked to a whitelist of my own accounts — no open Riot-key drainage. LoL and Steam streams are live; TFT is queued. Each integration owns its own route subtree (`/lol/$accountSlug/...`, `/steam/...`); `/` is reserved for cross-stream synthesis. Shipped:

- Multi-account LoL routing under `/lol/$accountSlug/{matches,trends,champions,recap,live}` with deep-link-friendly URLs and a sliding `layoutId` nav indicator. Patch notes are a global surface at `/lol/patches` and `/lol/patches/$version`, not account-scoped.
- Match detail with full participant breakdown, item tooltips (name + gold + rendered Riot ability markup), nested Recap / Your-game / Timeline tabs, and squad/duo detection.
- Trends + LP-history backed by Postgres aggregations (no time-series DB), per-champion patch-drift verdicts, and personal-baseline tiles that explain _why_ a stat changed.
- Steam library with playtime distribution, achievement timeline, wishlist sync, per-game detail at `/steam/library/$appid`, and a server-rendered achievement signature card at `/steam/achievements/signature`.
- Per-champion theming from build-time Vibrant palette extraction; blurhash placeholders for an instant splash backdrop with zero visible hole; runtime image proxy for League assets (replaced the previous build-time bundle once content cadence outgrew deploy cadence).
- Background historical backfill via cron + SSE push — new matches surface live across all tabs without coupling renders to Riot latency.
- Server-rendered OG share cards (Satori → resvg → PNG) per match URL — no headless browser, no Vercel dependency.
- Cmd+K command palette with a grammar parser in `@vyoh/shared`, Radix Tooltip with auto-flip collision detection, Sonner toast feedback, and a live Core Web Vitals overlay (`?perf=1`).
- Remake detection (`gameEndedInEarlySurrender && < 210s`) enforced as a domain invariant — every LoL aggregation filters through a shared helper.

Next: TFT integration, owner auth + admin surfaces, and the pre-deploy sweep. Open arc index in [`docs/working-notes/open-work.md`](docs/working-notes/open-work.md).

## Stack

- **Frontend** — React 19, Vite 8, Tailwind CSS 4, shadcn-style primitives, motion (with `LazyMotion` `domLayout` features for `layoutId` animations), TanStack Router (file-based) + TanStack Query 5, Recharts (lazy-loaded with the trends route), Radix UI primitives (Dialog + Tooltip), Sonner for toast feedback, react-calendar-heatmap for the activity grid, react-blurhash for splash placeholders, web-vitals for real-user perf metrics.
- **Build-time tooling (`tools/`)** — separate workspace for asset/precompute scripts. Houses `champion-assets/`, which uses node-vibrant + sharp + blurhash to derive a static JSON of per-champion dominant color and blurhash placeholders consumed at runtime, and `perf-probe/`, a Playwright compositor/paint probe that backs the per-route paint budgets in [docs/repo-conventions.md](docs/repo-conventions.md).
- **Backend** — NestJS 12, built by SWC; Vitest in both apps via `unplugin-swc` (so decorator metadata works without Jest). Bottleneck rate limiter (per-regional cluster, chained 20 req/s + 100 req/2 min) plus a custom `RiotExceptionFilter` that maps Riot errors to friendly HTTP status codes. Server-side OG card rendering via `satori` + `@resvg/resvg-js`.
- **Database** — Postgres 16 (Docker Compose), Prisma 7 with the new driver-adapter API (`@prisma/adapter-pg` + `prisma.config.ts`). `Summoner` and `Match` (composite key `(matchId, puuid)`) tables back the per-summoner cache.
- **Cache / queue** — the per-summoner Postgres cache currently does most of the work. Redis + BullMQ planned for historical-backfill workers when that arc lands.
- **Tooling** — Node 26, pnpm 12 workspaces, Biome 2 (single linter/formatter across the monorepo), TypeScript 7 strict with `noUncheckedIndexedAccess`.
- **Hosting** — TBD; current lean is a single Hetzner VPS with Docker Compose + Nginx (see [`docs/working-notes/ops/hosting.md`](docs/working-notes/ops/hosting.md) for the option matrix).

## Repo layout

```
vyoh.gg/
├── .github/workflows/   # CI — lint/format/typecheck on every PR and push to main
├── apps/
│   ├── web/             # React + Vite + Tailwind + shadcn + motion → http://localhost:2009
│   │   └── server/      # node:http adapter over the built Start bundle (production entry)
│   └── api/             # NestJS + SWC + Vitest                     → http://localhost:2010
├── packages/
│   └── shared/          # cross-cutting types and DTOs imported by both apps
├── deploy/nginx/        # vhosts for vyoh.gg + api.vyoh.gg, and the /img proxy cache
├── portfolio/           # what the owner's portfolio site shows of this app
└── tools/
    ├── champion-assets/ # build-time precompute: vibrant palette + blurhash per champion
    └── perf-probe/      # Playwright compositor/paint probe behind the per-route budgets
```

The port choices have a story: **2009** is the year League of Legends launched, **2010** is the year I created my Steam account.

## Local development

Requires pnpm and Docker (for the local Postgres). pnpm switches itself to the version in `package.json`, and `pnpm install` brings the Node that is named there. Every `pnpm` script runs on that Node; a bare `node` is still your own.

```bash
pnpm bootstrap     # one-time: env files, install, postgres, migrate, seed
pnpm dev       # web on :2009, api on :2010 — single process, prefixed logs
```

`pnpm bootstrap` is idempotent — re-run any time the database or env files drift. The script bootstraps `.env` files (only if missing), brings up Postgres with a healthcheck wait, applies Prisma migrations, and seeds the database.

For a Riot API key, get a 24h dev key at [developer.riotgames.com](https://developer.riotgames.com/) and paste it into `apps/api/.env` (the setup script flags this if the placeholder is still there).

Other useful scripts:

```bash
pnpm db:up                                 # bring up postgres only (no migrations)
pnpm db:down                               # stop the postgres container (data preserved)
pnpm reset                                 # destructive: stop + drop volume (prompts y/N, -y to skip)
pnpm --filter @vyoh/api db:migrate --create-only  # write a migration; put BEGIN; and COMMIT; around it
pnpm --filter @vyoh/api db:deploy          # run the migrations that are waiting
pnpm --filter @vyoh/api db:check           # can the version on main live with them? (docker)
pnpm --filter @vyoh/api db:seed            # re-seed
pnpm check                                 # Biome format + lint (auto-fixes)
pnpm -r --include-workspace-root typecheck # tsc --noEmit across all packages, and the root's own files
pnpm -r test                               # vitest in every workspace package (docker)
pnpm --filter @vyoh/api test --project unit  # the api's tests that need no postgres
pnpm --filter @vyoh/web build              # production build with bundle report
pnpm verify build page                     # build the one image for the platform and test it (docker)
```

CI runs `pnpm ci:check` (Biome in non-writing CI mode), the types, the tests, the migrations against a real Postgres, a production `pnpm audit`, and a web-bundle size budget on every PR and every push to `main`. After a merge, `coverage.yml` measures the coverage for Codecov and is red below a package's minimum. It blocks nothing.

## Deployment

A single VPS running three containers behind host-installed Nginx: the SSR web tier, the api, and Postgres. Both app containers bind `127.0.0.1`, so Nginx is the only ingress.

```bash
VYOH_DEPLOY_HOST=vyoh scripts/deploy.sh             # from a local checkout
```

CI builds both images on every push to `main`. `deploy.sh` copies the compose file and the nginx and backup files, pulls the images of the current commit, restarts the stack, and then smoke-checks the endpoints over ssh, exiting non-zero if they do not answer. Nginx install and TLS: [`deploy/nginx/README.md`](deploy/nginx/README.md).

The `Dockerfile` in the root makes one image of both programs, for the move to the platform. CI builds and tests it after a merge, and nothing brings it live yet: [image-pipeline.md](docs/working-notes/ops/image-pipeline.md#one-image-for-the-platform).

Two things are worth knowing about the build, both learned by getting them wrong:

- **The addresses of the site and the api are in the code,** and are baked into the bundle and into the markup `head()` emits, so moving the api means rebuilding the image. A built page therefore talks to the live api. `VITE_API_URL=http://localhost:2010` at build time gives one that talks to the laptop's. The runtime counterpart, `API_INTERNAL_URL`, lets SSR loaders reach the api over the compose network instead of back out through the public hostname.
- **The container is a different environment from the dev box** — no `.git`, no timezone, and unset build args arrive as empty strings rather than as undefined. All three produced silent, shipping-quality defects on the first containerised build; the mechanisms are written up in [`docs/repo-conventions.md`](docs/repo-conventions-web.md#the-production-image-is-a-different-environment-and-three-things-diverge-there).

## Managing the tracked roster

Which Riot accounts the site follows used to be a committed `accounts.json`, so adding a friend's account was a deploy. It is now a database table with an owner-only admin zone on `/status`, behind the same GitHub-OAuth session that gates every mutating route.

Four actions, on two independent axes — the roster genuinely wants hidden-and-syncing (an alt that shouldn't clutter the nav) and visible-and-paused (a friend who stopped playing), which no single ordered lifecycle expresses:

| Action     | Effect                                                                              | Reversible                                               |
| ---------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------- |
| **Hide**   | Drops the account from the nav. Its pages stay reachable and its data still counts. | Yes                                                      |
| **Pause**  | Stops fetching new games. History stays browsable.                                  | Yes                                                      |
| **Remove** | Deletes the roster row only.                                                        | Yes — re-adding the same Riot ID re-attaches the history |
| **Purge**  | Deletes the roster row _and_ every match, snapshot and cached detail behind it.     | **No**                                                   |

The asymmetry in that last column is the whole design. There is no foreign key from the roster to the history: an account's Riot-ID tuple is the only handle on its data, so removing the row strands it rather than cleaning it up — which is why remove is cheap and needs no confirmation, and why purge exists at all.

Purge is a separate endpoint rather than `DELETE …?purge=true`, wants the slug typed back _and_ repeated in the request body, and shows exact per-table counts before it will run. Cache eviction is framed as an orphan sweep — delete the rows no `Match` still references, after the account's matches are gone — so a game two tracked accounts both played keeps its cached detail with no special-casing. It also shipped only once [`scripts/backup.sh`](scripts/backup.sh) and a verified restore drill existed, per the repo's standing rule that destructive data arcs gate on backups.

## Tracked metrics

Web bundle size is a deliberate, ongoing budget. Each layer of the bootstrap was recorded so future regressions show up against a real baseline rather than a vibe:

| State                                    |   JS gzip | CSS gzip | Build |
| ---------------------------------------- | --------: | -------: | ----: |
| empty React app                          |  60.06 kB |        — |  85ms |
| + Tailwind v4                            |  60.16 kB |  1.77 kB | 112ms |
| + shadcn/ui (Button)                     |  70.28 kB |  4.43 kB | 172ms |
| + motion (intro animation)               | 109.33 kB |  4.59 kB | 220ms |
| + vertical slice (TanStack Query, Input) | 120.45 kB |  5.28 kB | 221ms |

Plus the Geist variable font, split into per-script woff2 files: Latin 28.4 kB, Latin-ext 15.3 kB, Cyrillic 14.7 kB — only the matching locale loads per visitor.

The biggest single jump in the bootstrap was `motion/react` (+39 kB gzip). Once routes landed it was reined in by `LazyMotion` (only the features in use, loaded once at the root) plus per-route code splitting; the web-bundle size budget is now enforced as a dedicated CI job.

**Real-user web vitals.** Beyond the build-time bundle budget, the web app reports the standard [Core Web Vitals](https://web.dev/articles/vitals) at runtime — LCP, INP, CLS, FCP, TTFB. Each metric streams from [apps/web/src/lib/web-vitals.ts](apps/web/src/lib/web-vitals.ts) to a multi-subscriber bus, with a console reporter wired by default (color-coded by `good` / `needs-improvement` / `poor`). A live overlay is available on any page by appending `?perf=1` to the URL — useful for local dev and for pulling numbers off the deployed site without DevTools. Additional sinks (an analytics endpoint, a Grafana exporter) plug into the same bus.

## Engineering case studies

Deep-dives on the gnarlier parts of the stack. Full inventory in [`docs/case-studies/`](docs/case-studies/README.md) (21 write-ups as of 2026-07-25); a few starting points:

- **[Riot API rate limiting](docs/case-studies/riot-rate-limits.md)** — layered Bottleneck chain, rolling-window semantics, header-driven drift correction, and bounded waits.
- **[Historical backfill and SSE](docs/case-studies/historical-backfill-and-sse.md)** — cron-driven DB population, per-account Server-Sent-Events push, and the two bugs that nearly wedged the worker.
- **[Frontend perf when 28% of the bundle is on purpose](docs/case-studies/frontend-perf.md)** — what gets measured, what gets cut, and what stays because it's load-bearing for the brand.
- **[Runtime image proxy](docs/case-studies/runtime-image-proxy.md)** — replacing a working build-time CDN bundle with a server-side proxy when content cadence outgrew deploy cadence.
- **[LP history without a time-series DB](docs/case-studies/lp-history-postgres.md)** — Postgres aggregations that pretend to be a time-series store.
- **[Server-rendered OG cards](docs/case-studies/og-card-satori.md)** — Satori → resvg pipeline, flexbox-only constraint, font format requirements, and an SWC `outDir` gotcha.
