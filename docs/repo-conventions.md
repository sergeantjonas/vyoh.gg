# Repo conventions

Portable workflow, environment, and architectural rules for vyoh.gg. Committed so they survive across machines. 

Code-site-specific facts live as comments at the relevant source location, not here. This file holds only what is too cross-cutting to attach to one file. The reasoning behind most rules here lives in [repo-conventions-why.md](./repo-conventions-why.md), read on demand — check it before arguing a rule has gone stale, and extend it when adding a rule here. [repo-conventions-web.md](./repo-conventions-web.md) keeps its own rationale inline.

## Most often slipped

Check these first when writing or reviewing a diff; each links to the full rule.

- A [cross-package helper](#cross-package-utilities-belong-in-packagessharedsrc) inlined instead of placed in `packages/shared`.
- A [LoL aggregation](#centralise-domain-invariants-that-must-apply-to-every-aggregation-in-a-feature) not routed through `excludeRemakes()`.
- A [response type](#api-response-types-live-in-packagesshared-and-the-controller-declares-them) declared in `apps/*` instead of shared, or a JSON-returning handler without an explicit return type.
- A [viewer-scoped read](#a-response-that-varies-by-viewer-is-scoped-on-both-sides) missing one of its four pieces.
- A filterable surface that bypasses the [command palette](./repo-conventions-web.md#extend-the-command-palette-when-adding-filterable-surfaces) without a documented reason.
- A [skeleton](./repo-conventions-web.md#skeleton-loaders-must-mirror-the-layout-they-replace) not updated with its layout.

## Architecture

Web-surface conventions — server rendering and hydration, the production build, the styling system (surface treatment, tiles, chrome, headers, tooltips), engine gating, and the per-route paint budgets — live in [repo-conventions-web.md](./repo-conventions-web.md), read on demand rather than auto-loaded with this file. Read it before adding or styling any web surface, touching a route `loader`, changing the build, or adding layer-promoting CSS.

### Per-stream routes; `/` is synthesis-only

Each integration owns its own top-level route tree: `/lol/...`, `/steam/...`, and future streams get their own (`/music` for Spotify, `/code` for GitHub + WakaTime, etc.). Never embed Steam-specific components into LoL-scoped routes (e.g. `/lol/$accountSlug/*`) — and don't do the reverse.

`/` is for cross-stream *synthesis* — content that combines multiple streams into one verdict (chronotype hour-bucketing across LoL + commits, "what am I doing right now" picking the dominant live stream). A "top tracks this week" or "latest commit" tile on `/` is wrong-place; it belongs on its per-stream route. Outside the recap, `/` may carry at most a single curated highlight per stream that links into the deep route. The recap itself is the sanctioned exception: its chapters are ranked *across* streams by one scoring pass (`recap-scoring.ts`), so several Steam-subject chapters in a row is the ranking's output, not a Steam feed. A per-stream list that bypasses that ranking is still wrong-place.

**How to apply:** When scoping any new integration UI, default to its own route subtree. Only put something on `/` if it is explicitly cross-stream synthesis. If a working note says "Profile-page section placeholder" without naming the page, treat it as ambiguous and confirm the surface — don't assume the LoL profile page just because it has stacked `Profile*` components.

### Scroll-to-top is layered between root and section roots

`<main>` (not `window`) is the scroll container and TanStack Router's `scrollRestoration` is disabled, so every route transition would otherwise inherit the previous `scrollTop`. The reset is split by component lifetime:

- **`apps/web/src/routes/__root.tsx`** owns cross-scope reset, keyed on `topLevelScope(pathname)`. The root layout stays mounted across every navigation, so it sees `/lol/x` → `/`, `/steam` → `/status`, etc. Sectionless top-level routes (`/`, `/status`) need no wiring of their own — the root handles them.
- **Section roots** (e.g. [apps/web/src/routes/lol/$accountSlug.tsx](../apps/web/src/routes/lol/$accountSlug.tsx), [apps/web/src/routes/steam.tsx](../apps/web/src/routes/steam.tsx)) own intra-section reset via `useScrollResetOnNav(pathname, skips)` from [apps/web/src/lib/use-scroll-reset-on-nav.ts](../apps/web/src/lib/use-scroll-reset-on-nav.ts). The root doesn't reset for same-scope navigation, and the section root is the longest-lived component that can still see those transitions. The `skips` param exists for list↔detail back-restore (match-list, champion-table).

**How to apply:** When adding a new section (TFT, future verticals), call `useScrollResetOnNav` in the section root in the same change, with `skips` for any list↔detail back-restore pairs. When adding a new sectionless top-level route, no scroll wiring is needed. **Never** call `useScrollResetOnNav` from a leaf route component — the first-mount no-op makes it look like it works in dev (subsequent intra-route navigation, if any, would fire) but it doesn't reset on the navigation that brought you there. If a sectionless route grows children and becomes a section, add `useScrollResetOnNav` to its new layout component at that point.

### Cross-package utilities belong in `packages/shared/src/`

If a helper function (formatter, type guard, domain utility) is used across more than one package, it lives in `packages/shared/src/` — not inlined per-component or duplicated per-service. Each package may still have private helpers for single-package concerns, but once a helper escapes into a second package it must be consolidated.

**How to apply:** Before writing a new utility function, check `packages/shared/src/` first. Before copying a helper from one package into another, move it to shared instead. When refactoring a feature, treat cross-package duplication as a defect, not style.

### API response types live in `packages/shared`, and the controller declares them

Every NestJS route handler that returns a JSON body carries an **explicit** return type, and that type is imported from `@vyoh/shared` — not declared locally in `apps/api`, and not left to inference. The web hook that consumes the endpoint annotates its fetch function with the *same* imported type.

```ts
// packages/shared/src/lol/match-detail.ts
export type MatchDetail = { … };

// apps/api/src/lol/match.controller.ts
async getMatch(@Param() { matchId }: MatchIdParamDto): Promise<MatchDetail> { … }

// apps/web/src/lol/matches/use-match-detail.ts
async function fetchMatchDetail(matchId: string): Promise<MatchDetail> { … }
```

A local mirror in `apps/web` is the trap this rule exists to prevent — it type-checks perfectly while describing a response the api no longer sends. Exporting the type from `apps/api` instead is also wrong: it inverts the package boundary (`apps/*` depending on `apps/*`) and drags Nest internals into web's typecheck graph.

Note the limit of the guarantee: this is compile-time only. `class-validator` covers **request** params; nothing validates a response body at runtime, by decision (see the parked entry in [working-notes/parked.md](./working-notes/parked.md)).

**How to apply:** when adding an endpoint, define its response type in `packages/shared/src/<domain>/` first, export it from the barrel, then annotate both ends against it. When touching an existing endpoint whose handler has no return type, add one in the same change rather than leaving it. If you are about to write a `type Foo = { … }` in a web hook to describe a response, the type belongs in shared instead.

**This is unlinted** — `biome.jsonc` sets no `useExplicitType` and `apps/api/src/conventions.spec.ts` carries no controller assertion — so it holds by review, not by tooling. A 2026-07-26 audit measured the actual posture at 58 of 61 web fetch sites and 62 of 65 JSON-returning handlers already conforming, with the 6 stragglers tracked in [open-work.md](./working-notes/open-work.md). If that ratio ever slips, add the lint rather than re-auditing.

### Centralise domain invariants that must apply to every aggregation in a feature

If a predicate or filter must hold for *every* stat computation, rollup, or display in a feature domain, define it as a named helper in `packages/shared/src/<domain>/` — never inline it at each call site. An inlined filter can be silently omitted when a new aggregation is added under time pressure; a named helper cannot.

The LoL instance is the remake flag. Remakes are **persisted** as `remake: true` at ingest, detected by `isRemakeMatch()` in `packages/shared/src/lol/remake.ts` as `gameEndedInEarlySurrender && gameDuration < REMAKE_DURATION_S` (210 s). The duration bound is what separates a true remake from the Season 2 2026 inting-surrender mechanic, a mid-game surrender that happens after 3.5 min and does affect LP — so a shorter or longer threshold changes win rates, not just a label. Every stat (win rate, KDA, streaks, habits, champion aggregation, recent-form pips) filters remakes out; the match card shows "Remake" instead of Win/Loss.

**How to apply:** When writing a new LoL aggregation, call `excludeRemakes()` from `@vyoh/shared` before computing stats — never re-derive `!m.remake` inline. For other feature domains, check whether must-hold preconditions exist and define a named helper in `packages/shared/src/<domain>/` the same way. If the helper doesn't exist yet, create it in the same change.

**Iterate the helper, don't guard inside the loop.** `for (const m of excludeRemakes(matches))` is the shape; `for (const m of matches) { if (m.remake) continue; … }` is not. The two behave identically, which is exactly the problem: the second one hides from review and from tooling. Ten of them survived a dedicated sweep in 2026-07 because the structural lint only understood `.filter(…)` call shapes. Both forms are now linted in `apps/api/src/conventions.spec.ts`, and each lint carries fixtures asserting what it must *not* flag — the `continue` scoping is what spares `match-hero`'s single-match display guard and the backfill script.

Two failures reached production through the gap this rule closes, both in code that never spelled `remake` at a filter site: `buildOutcomeSignal` walked an unfiltered history so a remake could pad a streak, and `getChampionExtras` counted remade games into item and matchup win rates. If an aggregation reads a match list and you cannot point at the `excludeRemakes()` call, assume it is wrong.

The Steam session floor is the third instance: `SESSION_MIN_MINUTES`, `isBlipSession()` and `excludeBlipSessions()` in `packages/shared/src/steam/sessions/beats.ts` drop a closed `SteamPlaySession` row the poller saw on a single tick (it closes at its own `startedAt` and reads as zero minutes). Every reader of that table iterates the helper — the sessions page, the `home-*` services, `steam-moments` and the portrait. It takes a row with a null `endedAt` and keeps it, since a live sitting is not a flicker, so a reader that includes in-progress rows needs no second filter. Skipping it was visible in two places: the portrait counted a flicker as a second launch day, enough to rescue a short game into the meaningful cohort, and the recap's first-time receipt could name a flicker as the first sit-down. A new aggregation over that table iterates the helper. Unlinted, like the api response types; it holds by review.

The Steam curation overlay is the second instance of this rule, and a stricter one: `excludeHiddenGames()`, `excludeUnfeaturedGames()`, `isHiddenGame()` and `visibleAppidFilter()` in `packages/shared/src/steam/curation.ts` are the *only* legitimate readers of a `SteamCurationSets`. Unlike `.remake` — a real field that display code legitimately reads for one match — a curation Set has no second use, so `conventions.spec.ts` bans `.hidden.has(…)` / `.unfeatured.has(…)` outright anywhere else, which covers the `.filter()` and the `if (…) continue` shapes in one lint instead of two.

### A response that varies by viewer is scoped on both sides

Some api responses depend on who is asking — today that means every Steam route that names a game, because the owner sees their hidden games and nobody else does. Getting one of these right takes four pieces, and any one of them missing produces a wrong answer that looks correct:

1. **The api route declares `@WithViewer()`** and takes `@ViewerIsOwner() isOwner: boolean`. Linted: `@ViewerIsOwner()` without `@WithViewer()` on the same handler always resolves to `false`.
2. **The service takes the curation sets as a required argument** rather than injecting `SteamGameCurationService` and fetching them itself. A new read path then cannot compile until it has answered "whose view is this?", where injection would let it quietly default to the owner's.
3. **The web query key carries `viewerScope(isOwner)`** as its last segment (`"owner"` / `"public"`), so the two projections never share a cache entry and prefix invalidation still matches. It goes last for that second reason.
4. **The fetch sends `credentials: "include"`.** This is the piece that fails silently: without it the api sees an anonymous request and answers the public projection, which then sits in the owner-scoped entry looking entirely correct.

**How to apply:** SSR primes the *public* key and must keep doing so — a route loader runs on the server where the visitor's cookie is out of scope — so `isOwner` defaults to `false` everywhere it is optional, and the loaders pass nothing. Prefetches are the exception that has to ask: a hover prefetch on the public key warms an entry the destination never reads for the owner, which is a prefetch that silently stops prefetching. Spread `viewerScopedQuery` into the options so the key flip after hydration doesn't drop the surface back to its skeleton. In tests, `seedViewer(client)` puts the viewer in the cache instead of letting it reach the fetch mock — one mocked `Response` has one readable body, and the viewer query will drink it.

### A migration is one transaction, and fits the version before it

A new `migration.sql` starts with `BEGIN;` and ends with `COMMIT;`, because Prisma adds no transaction of its own. One that cannot run in a transaction, such as `CREATE INDEX CONCURRENTLY`, says so in its first line: `-- no transaction: <why>`. When that one fails, someone repairs it by hand. `apps/api/prisma/own-transaction.spec.ts` holds this. The 72 files from before the rule stay as they are, because they ran already.

It also leaves alone what the code before it reads and writes, because that code runs on the new tables after a rollback. So removing something takes two merges: first the schema and the code go without the column, and once that is live a migration drops it. A new required column needs a default. The `Migrations` job in CI refuses the rest.

**How to apply:** `prisma migrate dev` runs a file before you can put the two lines around it, so write it with `--create-only`, add them, and run it with `pnpm --filter @vyoh/api db:deploy`. Then `pnpm --filter @vyoh/api db:check` asks what CI will ask. It does not see a new `unique` on a column that was there, or a change of meaning.

### swc builds the api, without the Nest CLI

The scripts in `apps/api/package.json` call `swc` with the settings that the Nest CLI gave it (`apps/api/swc.build.json`). It copies every file under `src` that is not code beside the compiled one, and it does not look at types: only `pnpm -r typecheck` does.

**How to apply:** in `start:dev` the first build ends with `;` and not `&&`, so that a syntax error at the start is only waited for. `chokidar` is a dependency because `swc --watch` needs it and only names it as optional. It names version 5, and 6 works too (tried with 0.8.2 on 2026-12-28), so `pnpm peers check` shows it. The flags are written out three times, for a faster start. Change them together.

### Committed generated files must be documented here

Generated files (codegen output, router manifests, OpenAPI clients, Prisma artefacts) default to gitignored. Commit a generated file only when there is a deliberate reason (e.g. zero-cold-start dev, diff-as-audit-log), and record that reason in this section so the next reviewer doesn't raise it as a defect.

**Currently committed generated files:**

- `apps/web/src/routeTree.gen.ts` — TanStack Router file-based route manifest. Kept tracked so `pnpm dev` works immediately after `pnpm install` without a generate step; the diff also serves as a readable audit log when routes change.
- `packages/shared/src/lol/champion-assets.gen.ts` — champion accent colors + blurhashes precomputed from wiki art by `tools/champion-assets` (full rationale: [build-time-champion-assets.md](case-studies/build-time-champion-assets.md)). Committed because regeneration needs ~500 wiki fetches and the alphabetical diff doubles as the review artifact. Emitted as TS rather than JSON so it flows through the api's SWC build and the web's Vite build identically; typechecked against the handwritten `ChampionAssetsFile` shape, ignored by Biome via the `**/*.gen.ts` pattern.
- `apps/web/src/assets/orb-*.avif` and `apps/web/public/vyoh-orb-*.png` — the orb at the sizes in use, made by `pnpm --filter @vyoh/tools-champion-assets orb` from `apps/api/src/og/assets/orb-mark.svg`. Committed because the original only changes by hand, and making them takes sharp and several seconds that a build should not need.

**How to apply:** When introducing a new codegen plugin, decide commit-vs-ignore intentionally and add a line here if committing. When reviewing a PR, a committed generated file without an entry here is a finding.

## Testing

### New interactive surfaces get a test in the same commit

When adding a component that has any of the following, include a test file in the same commit — not as a follow-up:

- Routing (TanStack Router `Link`, `useRouterState`, `useNavigate`)
- Keyboard interaction (keyboard shortcut handlers, `onKeyDown`)
- Custom ARIA roles or `aria-*` attributes beyond simple `aria-label`
- Context providers that drive visible state (e.g. `SplashProvider`, `CommandPaletteProvider`)

**How to apply:** Write the test file alongside the component, not in a separate "add tests" commit. Use the patterns established in `apps/web/src/components/command-palette-dialog.test.tsx` (keyboard shortcut + filter behavior), `apps/web/src/steam/library/library-controls.test.tsx` (selected state on a custom control, via `aria-pressed`), `apps/web/src/lib/use-scroll-reset-on-nav.test.ts` (hook with `renderHook`), and `apps/web/src/components/accessibility.test.tsx` (axe scan). For routing, mock `@tanstack/react-router` per the pattern in `apps/web/src/lol/matches/match-list.test.tsx`. The app carries no `role="tablist"` surface as of 2026-08-11 — the wishlist's tab pair became two routes — so a new one needs the WAI-ARIA APG pattern read fresh rather than copied from here.

### Axe-scan new interactive components

When adding a component with interactive elements (buttons, links, dialogs, tabs, custom roles), include an axe scan in the test. Add it to `apps/web/src/components/accessibility.test.tsx` or colocate it in the component's own test file.

**How to apply:** Use `configureAxe` from `jest-axe` with `color-contrast` disabled (requires real computed styles) and `aria-hidden-focus` disabled (Radix Dialog false positive in happy-dom). Assert `results.violations` has length 0 so failures print the violation list. See `apps/web/src/components/accessibility.test.tsx` for the canonical setup.

### Never point a browser sweep or load test at the live api

Anything that opens many pages or fires many requests (Playwright sweeps, load tests, before/after page comparisons) runs against a local api or recorded answers, never `api.vyoh.gg` or `vyoh.gg`. A proxy in front of the live api counts as the live api: until its cache is filled, every request goes through. Opening a few pages by hand after a deploy is fine.

**How to apply:** use the local api with the seeded database (`pnpm bootstrap`). A production build talks to the live api by itself, so build it with `VITE_API_URL=http://localhost:2010`. When only production data shows the problem, record the answers first, one request at a time, then run the sweep with a proxy that answers from the recording and fails on a miss instead of forwarding it.

## Environment

### Owner timezone: Brussels

Owner lives near Brussels, Belgium. Use `Europe/Brussels` for any owner-local time bucketing (chronotype hour buckets, daily streak boundaries, "today/yesterday" framing) — not Berlin or UTC.

### `Permission denied (publickey)` means the ssh agent is empty

When git over SSH stops working, the cause is almost always that the agent has
no key loaded, not the remote or the repo.

```sh
ssh-add -l               # "The agent has no identities" is the tell
ssh -T git@github.com    # should greet you by username
```

The fix is `ssh-add --apple-use-keychain ~/.ssh/id_ed25519`, plus
`AddKeysToAgent`/`UseKeychain` under `Host github.com` in `~/.ssh/config` so it
survives a reboot.

**Do not "fix" this by switching the remote to HTTPS.** It is attractive at the
moment of failure and it is worse: it trades an agent key for a stored
credential.

## Workflow

### `main` is protected; changes land through a PR

Enabled 2026-09-17, when the site went live and the 2026-07-26 deferral's
trigger fired. The ruleset on the default branch requires a pull request at **0
approvals** — a solo repo cannot approve its own PR — requires the check
`verify`, blocks force-pushes and deletions, and carries an empty bypass list so
the owner is not silently exempt. A second one, `main-writers`, lets only the
owner update `main`, so an App with write access can open a pull request and
nothing more. GitHub deletes a branch after its merge.

This scopes the cross-project "owner handles pushes personally" rule rather than
contradicting it. A feature branch is reversible and gated by CI; `main` was
neither, which is what that rule existed to protect.

**How to apply:** branch as `type/short-description` matching the commit type,
push it, open the PR with `gh pr create --fill`, and let auto-merge land it.
Never push `main`. Queueing the merge is the owner's call per PR — an agent that
both opens and merges holds the key to the gate it is standing at.

Use `--rebase`, never `--squash`. One logical change per commit is the point
here, and squash flattens it, for the same reason the stacked-branch rule warns
against squashing onto the wrong branch.

**`Build and push container images` must never become a required check.** It is
`if: github.event_name == 'push'`, so it never starts on a pull request, and
requiring it would leave every PR waiting on a check that cannot run.

**Neither must the jobs behind `verify`.** That check is an aggregator over every
job that a pull request runs, the audit and the size budget included, which is
what lets the matrix be reshaped freely: a required leg whose id later changes
leaves every PR waiting on a check name that no longer exists. `verify` in
`pipeline.yml` is also the name that the update bot's judge looks for, as in the
owner's other repos.

Worth knowing so the protection is not mistaken for more than it is: **this was
never what protected the deploy.** The `images` job needs every test job, so a
red commit publishes nothing, and `scripts/deploy.sh` refuses a tag GHCR does
not hold. What the ruleset adds is a floor under irreversible mistakes and a
public history that reads as deliberate.

The `merge-request-description` skill is `glab`-specific and does not apply —
this repo is GitHub, and `--fill` taking the commit message as the PR body is
the right shape for the single-commit PRs that dominate here.

### `portfolio/` is public on another site

`portfolio/` is what Prism, the owner's portfolio, shows of this app. All of it is public after the merge, with its history.

**How to apply:**

- Before a merge that changes it, `pnpm --dir ../prism check-entry "$PWD"` passes, and the owner looks at the pictures and says yes, every time.
- The pictures are taken by hand from the live site, signed out, because the server draws the pages and made-up answers in the browser do not reach it. They show only the owner's own accounts, and no other player's name, picture or rank. A match, and the lower part of a League profile or recap, names others.
- The League and Steam logos in the menu are hidden in the browser before a picture is taken, and on a phone, where they stand alone, the two menu items go as a whole. Riot allows its logos on no website without a [written licence](https://www.riotgames.com/en/legal), and Valve licenses its own only for [pages with its data](https://steamcommunity.com/dev/apiterms).

### vyoh.gg is one tenant on a shared box — load the `shared-vps` skill

Production is a VPS the owner also hosts other projects on. The conventions that
belong to the **machine** rather than to this project — loopback binds, one nginx
vhost file per project, project-prefixed `conf.d/` zone names, the Postgres
model, per-project backup units, and the commands that interrogate the box's live
state instead of trusting a written list of ports — live in the `shared-vps`
skill at `~/.claude/skills/`, not in this repo. They were moved out on 2026-09-17
because a machine's operating manual living inside one tenant's repo is
unreachable from every other tenant, and would be archived along with that repo.

**How to apply:** load `shared-vps` before allocating a port, adding an nginx
vhost, provisioning a database on the box, or arguing about its sizing. This
repo's own hosting detail — the launch runbook, the box bootstrap, the seed
procedure, the sizing argument — stays in
[working-notes/ops/hosting.md](working-notes/ops/hosting.md), and day-to-day
operations in [post-launch-ops.md](working-notes/ops/post-launch-ops.md). If the
skill and a note here disagree, the note wins: it is closer to the box.

### Simulating network hangs for timeout verification

Use `10.255.255.1` (RFC1918 black-hole address — TCP SYN goes nowhere, packets drop silently) when verifying that a timeout actually fires. Do not use `.invalid` TLDs (DNS resolves instantly to failure — different code path) or DevTools request blocking (also different code path). Only `10.255.255.1` reproduces a true network-level hang.

### Ask for a dev server restart instead of routing around stale state

When a non-reloaded API/web blocks live verification (Nest cold-start, new env var not picked up, Vite plugin change not HMR'd), ask the owner to restart the relevant dev server immediately. Do not invent workarounds that produce false positives — the cost of asking is a few seconds; the cost of debugging stale state is much higher.

### `git blame` skips the commits that only changed the format

`.git-blame-ignore-revs` names them. GitHub reads that file by itself, and `pnpm bootstrap` tells git on this machine to.

**How to apply:** a commit that changes only the format of many files goes in alone, and its hash is added in the next pull request, because a merge gives it a new one. A commit with anything else in it stays out of the list, or blame points to the wrong author of a line. `git blame` stops with an error in a checkout from before the file existed. `git config --unset blame.ignoreRevsFile` ends that, until the next `pnpm bootstrap`.

### Verify "file is tracked" claims with `git ls-files` before acting

When an audit or automated tool claims a file is committed to the repo (e.g. "secrets in source", "generated file tracked"), verify with `git ls-files <path>` before raising the alarm or taking remediation steps. Working-tree presence does not imply tracked state — `.gitignore` rules are not always obvious, and acting on a false positive (e.g. rotating API keys that were never committed) wastes time and creates unnecessary churn.
