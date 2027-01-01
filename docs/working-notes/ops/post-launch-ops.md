# Post-launch operations

**Status:** Active — opened 2026-09-17, the day vyoh.gg went live, from what the launch itself exposed. Four chunks, each independently landable, **chunks 1, 3 and 4 shipped the same evening**, plus a routine-operations reference that did not exist before. **The image proxy's cache poisoning, measured 2026-09-18, was fixed 2026-09-25** — see § Image-proxy failures. **Three faults of the api were fixed on 2026-12-27 and are live since that evening (`09d761e`)**: it reached its memory limit, image requests timed out behind image conversions, and a failed migration stayed half done — see the last three sections before § Not in scope. The launch runbook in [hosting.md](hosting.md#launch-runbook--added-2026-08-20) is deliberately a one-time document; **this is the one that applies every day after it**. Read this before touching `scripts/deploy.sh`.

The runbook covered getting to production and covered it well. What no document covered was what happens on the two hundred days after — deploying a change, rolling one back, and noticing that something has quietly stopped working. Each chunk below traces to something that actually happened on 2026-09-17 rather than to a general sense that operations deserve attention.

## Routine operations

The reference half of this note. Nothing here is planned work.

### Deploy a change

```sh
VYOH_DEPLOY_HOST=vyoh scripts/deploy.sh
```

One command, from the repo root on the laptop. It refuses before touching the box if `sha-<7>` of HEAD is not published, ships the ops files, pulls both images, brings the stack up with `--no-build`, smoke-checks the loopback endpoints, and then smoke-checks the public URLs from your machine. `main` is protected, so the commit has to be merged and its `images` job green first — the refusal is what tells you it is not.

Nothing needs doing on the box afterwards. `up -d` recreates whatever changed and blocks on the healthchecks. It also picks up `/srv/vyoh/.env` edits, because compose re-resolves configuration on every `up` — the only time a manual `up` is needed is editing `.env` *without* deploying, and then the image tag has to be passed explicitly or it falls back to the `main` default and quietly moves off the pinned build.

**But the deploy does not touch nginx or systemd.** It rsyncs `deploy/` to `/srv/vyoh/deploy/` and stops. `/etc/nginx/` and `/etc/systemd/system/` hold *copies*, not symlinks, so a changed vhost, a changed `vyoh-cache.conf` or a changed unit file lands on the box while the running configuration stays stale — and the deploy reports success either way. Installing is manual and needs `sudo`, which `deploy.sh` deliberately does not have:

```sh
sudo cp /srv/vyoh/deploy/nginx/vyoh-cache.conf /etc/nginx/conf.d/
sudo nano /etc/nginx/sites-available/vyoh.gg.conf    # or api.vyoh.gg.conf
sudo nginx -t && sudo systemctl reload nginx
```

Only `vyoh-cache.conf` can be copied. Certbot added the certificate and the redirect to the two installed vhosts, so make the same change in those by hand: copying the repo's version over them drops TLS.

Chunk 4 makes that drift loud rather than automating it away.

### Roll back

```sh
VYOH_IMAGE_TAG=sha-<old> scripts/deploy.sh
```

A tag, not a rebuild, which is the whole point of the registry pipeline: recovery under incident pressure costs a pull rather than a Vite SSR build on a box that is already unhappy. `/srv/vyoh/.image-tag` records what is running and is the answer to "what is live", not "what was last known good". **A tag from before `sha-fe5668b` (2026-12-28) needs the Compose file of its own commit too,** because its api does not start without the settings that are in the code now: run the script from a checkout of that commit. The old names have to be in the box's `.env` for it. **Untested as of writing — that is chunk 2.**

A rollback moves images only. It does not undo a migration, so the old code then runs on the new tables. Ask first whether it can, from a checkout of what is live, with Docker running:

```sh
pnpm --filter @vyoh/api db:check <old>
```

When that names something, rolling back needs the restore procedure in [hosting.md § 6](hosting.md#restoring-prod-after-an-incident) instead.

### A migration failed

The api's container runs `prisma/migrate.mts` before the api, at every start. When that fails the container ends, and Docker's restart tries again, so the api is away until it succeeds. `docker compose -f compose.prod.yaml logs api` mostly ends with one of three. Anything else is a lost connection or an error of Prisma itself:

- **"A table stayed in use"** (exit code 75). Something held a table for longer than about 30 seconds, such as the nightly dump. The next restart tries again.
- **"… failed with …"** (exit code 1). Nothing of that migration stayed. CI runs every migration on an empty Postgres, so one that fails here mostly fails on the data, such as an empty value in a column that becomes required (a full disk has a code too). Roll back first. Then write a migration that repairs the data, dated before the one that failed: they run in the order of their names. It also has to work where the other one did run, such as on the laptop and in CI. The one that failed stays as it is, because CI refuses a change to a migration that is on `main`.
- **"… did not finish"** (exit code 1). Either that migration has no transaction of its own and failed halfway, or the run was killed, and then Postgres can have completed it. Look whether its changes are there, undo a part or complete it, and tell Prisma which of the two it is:

```sh
ssh vyoh 'cd /srv/vyoh && VYOH_IMAGE_TAG=$(cat .image-tag) docker compose -f compose.prod.yaml run --rm --entrypoint ./node_modules/.bin/prisma api migrate resolve --rolled-back <name>'   # or --applied
```

### Notice something is wrong

```sh
ssh vyoh 'cd /srv/vyoh && docker compose -f compose.prod.yaml ps'
systemctl list-timers vyoh-backup --all    # last run, next run
ls -lh /var/backups/vyoh                   # newest recent, size plausible
```

A backup timer fails silently by nature, and a dump that halves in size is more alarming than one that fails outright — the failure is loud and the shrink is not. Sentry covers the application tiers now that both DSNs are set; it does not watch the box, the timer, or the certificate. The backup timer is watched by healthchecks.io since 2026-09-30, which emails when a night fails or never reports ([deploy/systemd/README.md](../../../deploy/systemd/README.md)); the box and the certificate still are not.

## Before the second tenant

The box was always meant to host more than vyoh.gg — the machine-level conventions live in the `shared-vps` skill, and the launch followed them: host-installed nginx with one vhost file per project, every container bound to `127.0.0.1` so nginx is the only ingress, overridable ports, `/srv/<project>` and `/var/backups/<project>`, log caps so one noisy tenant cannot fill a shared disk. The 8 GB sizing only holds because builds moved off-box, and that headroom *is* the tenant budget.

Four items were raised here on 2026-09-17. **Three are closed the same day and the fourth is now a decision rather than a gap.** A fifth surfaced on 2026-09-21, the day the second tenant started deploying, and is closed below.

**Postgres: per-project clusters, decided 2026-09-17 — the plan was amended, not the box.** The old target shape said one cluster with a database and role per project, on the grounds that a cluster each wastes a few hundred MB. Measured on the live box that day: web 155 MiB, api 339 MiB, postgres 254 MiB, 748 MiB total against 7.9 GB, with 6.6 GB available. So a second cluster costs roughly 250 MiB out of 6.6 GB spare, and consolidating would buy about 4% of RAM at three tenants in exchange for coupling independent projects into one failure domain, one upgrade schedule, and a `compose.prod.yaml` that no longer stands its own database up. The counter-argument is real and was weighed: one cluster with a role per project is the better ops story for a portfolio box. It lost on the arithmetic. **Revisit past roughly five tenants, or on a smaller VPS, where the numbers actually change.** What still matters is the port convention — ask the box before picking one, so a second database does not collide on 5432.

**Port allocation: closed as a convention, not a file.** A registry drifts the first time someone forgets it. `ssh vyoh 'ss -lntp'` before picking a port cannot.

**Resource limits: shipped 2026-09-17.** Memory ceilings at roughly 3x measured — postgres 1g, api 1536m, web 768m — so a runaway query or a leaking backfill hits its own container rather than the box, where the OOM killer picks by score rather than by blame. No CPU limits: on 4 vCPU, throttling a legitimate sync tick costs more than it protects, and CPU starvation degrades where memory starvation kills.

**Daemon-wide image prune: scoped 2026-09-21.** `deploy.sh` ended with `docker image prune -f`. One Docker daemon serves every `/srv/<project>`, so that prune reached across tenants: it would have removed every other project's orphaned `:main` image — their local rollback target — and succeeded silently, with nothing tying the loss to a vyoh deploy. It now filters on `label=org.opencontainers.image.source=https://github.com/sergeantjonas/vyoh.gg`, which `docker/metadata-action` stamps on every image the pipeline builds; the value was verified against the deployed `:main` images before the change. Same shape as the zone-name collision: with one tenant the scoped and unscoped forms behave identically, so the bug is unobservable until the box is shared and the script already reads as proven.

**nginx zone names: shipped 2026-09-17.** `api_general`, `api_img` and `api_conn` became `vyoh_api_*`, joining `vyoh_img`. `conf.d/` is one global namespace and a second project declaring `zone=api_general` would have made nginx refuse to load, with an error naming neither file.

**Installing that rename has a trap worth reading before you do it.** The two files must change together — `vyoh-cache.conf` declares the zones and `api.vyoh.gg.conf` references them, and nginx refuses to load a vhost naming a zone that does not exist. But **you cannot `sudo cp` the repo's `api.vyoh.gg.conf` over the installed one**: certbot rewrote that copy in place to add the `listen 443 ssl` block, the certificate paths and the `:80` redirect, none of which are in the repo version by decision. Copying it over drops TLS. Edit the installed file in place instead, then install the cache file, then test once:

```sh
sudo cp /srv/vyoh/deploy/nginx/vyoh-cache.conf /etc/nginx/conf.d/
sudo sed -i 's/zone=api_general/zone=vyoh_api_general/g; s/zone=api_img/zone=vyoh_api_img/g; s/limit_conn api_conn/limit_conn vyoh_api_conn/g' /etc/nginx/sites-available/api.vyoh.gg.conf
sudo nginx -t && sudo systemctl reload nginx
```

This is the general shape of the problem chunk 4 warns about, not a one-off: **any vhost certbot has touched can never be installed by copying.** Worth remembering the next time a vhost changes in the repo.

## Chunk 1 — smoke the public URL, not just loopback — SHIPPED 2026-09-17

Landed the same evening it was scoped. `deploy.sh` now runs a second smoke from the laptop after the loopback one passes, against `VYOH_PUBLIC_WEB_URL` (default `https://vyoh.gg`), its `/robots.txt`, and `VYOH_PUBLIC_API_URL/health` (default `https://api.vyoh.gg`), and exits non-zero with a message that points at DNS, nginx, TLS or the firewall rather than at the containers.

One deviation from the shape below: **`www` is not checked.** It resolved and answered 200 directly at the time rather than redirecting, so it would have worked — but the public web URL is a single overridable variable, and deriving `www.` from it would break for a tenant that does not have that name. Two overridable origins beat three with one of them inferred. Since 2026-10-01 `www` answers 301 to the apex instead, so a 200 check against it would now fail outright.

The original scoping follows.

`deploy.sh` curls `127.0.0.1:2009` and `127.0.0.1:2010` **from the box**, then prints `Deployed sha-… to vyoh.` On 2026-09-17 it printed exactly that while `vyoh.gg` was unreachable from the internet, because the A records pointed at netcup's gateway instead of the server. Every layer that was actually broken — DNS, nginx, TLS, the firewall — sits above the loopback the smoke was testing.

The loopback check earns its place: it isolates "the containers came up" from "the world can reach them", and that distinction is worth having when something *is* wrong. The gap is that only the first half is tested, while the success message speaks for both.

**Shape:** after the existing loopback smoke passes, curl `https://vyoh.gg/`, `https://www.vyoh.gg/` and `https://api.vyoh.gg/health` **from the laptop**, and fail the deploy if any does not answer 200. From the laptop specifically — a curl run on the box can be satisfied by a hosts entry or a loopback route and prove nothing about what a visitor gets.

Two details worth getting right rather than discovering later. The public origins have to be overridable (`VYOH_PUBLIC_WEB_URL` / `VYOH_PUBLIC_API_URL`) or the script becomes unusable for a second tenant on the same box, which [hosting.md § Multi-site target shape](hosting.md#multi-site-target-shape-single-vps-n-projects) expects. And the failure message should distinguish itself from the loopback one: "containers are up but the site is unreachable" points at DNS, nginx or the firewall, where the existing message points at the stack.

## Chunk 2 — rehearse the rollback

Rollback is documented, plausible, and has never been run. That is the same position backups were in before 2026-09-17, and the drill that day is the argument for this one: rehearsing recovery while nothing is on fire is what turns a documented procedure into a known one. There are now two real tags to do it with.

**Shape:** roll back to the previous `sha-`, confirm the site still serves and `/srv/vyoh/.image-tag` names the old tag, then roll forward again. Record what actually happens, particularly around the api's migrations on start — the two tags in question have no migration between them, which makes this a clean first rehearsal rather than a compound one.

Worth finding out and writing down: how long the round trip takes, and whether anything in the web bundle's baked `__BUILD_COMMIT__` reads oddly afterwards. The prune question is settled without a drill: `docker image prune` only takes untagged images, and every deployed tag is a `sha-` that stays tagged, so no rollback target has ever been eligible — see [image-pipeline.md § Risks carried](image-pipeline.md#risks-carried-not-solved).

## Chunk 3 — say when error reporting is off — SHIPPED 2026-09-17

`deploy.sh` reads both DSNs from `/srv/vyoh/.env` after the smoke and names any that is empty, as a warning. Values are never printed, only variable names. It reads the file rather than asking the container because an *empty* value is the thing being looked for, and `printenv` cannot distinguish unset from empty once the compose `:-` default has been applied. The original scoping follows.

*(Since 2026-12-28 only the api's is left there. The site's is in the code.)* `SENTRY_DSN` and `SENTRY_WEB_DSN` carry `:-` defaults rather than `:?` guards, deliberately: an absent DSN disables the SDK, which is correct in dev and must not fail a boot. The cost is that an empty one is indistinguishable at runtime from a healthy one with nothing to report. Between first deploy and the evening of 2026-09-17, production reported nothing and looked exactly like production reporting nothing because nothing had gone wrong.

**Shape:** have `deploy.sh` read the two values from `/srv/vyoh/.env` and print a warning — not a failure — when either is empty. A failure would be wrong: a deploy with error tracking off is a legitimate state, it just should not be a silent one.

The smallest of the four and the least interesting, which is exactly why it is written down instead of remembered.

## Chunk 4 — warn when the shipped ops config is not the installed one — SHIPPED 2026-09-17

**The shape below was wrong, and running it against the box is what showed that.** A content `diff` reports both vhosts as differing on every deploy, permanently: certbot rewrote the installed copies in place to add the TLS blocks and the `:80` redirect, while the repo keeps them plain HTTP by decision. A check that fires every time is noise, and noise is what the deploy already had too much of.

**What shipped compares mtimes instead — shipped newer than installed.** That stays silent through certbot's edits, which make the *installed* copy newer, and speaks up for the case that actually matters: a file edited in the repo, shipped by the rsync, never installed. `rsync -a` preserves mtimes, which is what makes it work. A fresh clone resets them and earns one spurious warning, at a moment when "check whether the box matches" is the right instinct anyway. It also reports `absent` for a file never installed at all.

First real run, 2026-09-17, caught drift correctly on both nginx files with no false positives — and exposed a defect in its own output. The warning printed a generic `sudo cp <file> /etc/nginx/sites-available/` hint, which is the wrong destination for `vyoh-cache.conf` and actively dangerous for `api.vyoh.gg.conf`: copying over a certbot-rewritten vhost drops the TLS block. **A hint that is right for one path and catastrophic for another is worse than no hint**, so it now points at the destination the check already computed and names the certbot constraint instead of guessing a command.

The round trip is verified end to end: the check fired on real drift, the rename was installed (`vyoh-cache.conf` copied, `api.vyoh.gg.conf` edited in place to preserve certbot's TLS block), and the next deploy reported `notices: none`. Firing was easy to test; clearing was the half that needed real drift to resolve.

Settled the open question the scoping left: **a warning, not a non-zero exit.** The counter-argument was that this drift persists across later deploys where an absent DSN does not — true, but the answer to a persistent warning is to install the file, and failing the deploy would punish a legitimate intermediate state.

The original scoping follows.

The third member of the family chunks 1 and 3 belong to: a deploy that reports success while something it shipped is not in effect. A changed nginx vhost or systemd unit reaches `/srv/vyoh/deploy/` and goes no further, and nothing says so.

**Do not automate the install.** Copying into `/etc/nginx/` and reloading needs `sudo`, and `deploy.sh` runs as `deploy` over ssh specifically so it does not have it — the `docker` group is the one privilege it was given. Granting a sudoers rule to save two commands would trade a deliberate boundary for convenience, and an automatic `systemctl reload nginx` inside a deploy is a good way to take the site down on a config that `nginx -t` would have caught.

**Shape:** after the rsync, `diff` each file under `/srv/vyoh/deploy/nginx/` against its counterpart in `/etc/nginx/`, and each unit against `/etc/systemd/system/`. Print the list of files that differ, with the `sudo cp` line needed to install them. No sudo required to read either location, so this stays inside the privileges the script already has.

Worth deciding when writing it: whether drift should be a warning or a non-zero exit. A warning matches chunk 3's reasoning — shipping a config change you have not installed yet is a legitimate intermediate state. The counter-argument is that unlike an absent Sentry DSN, this one silently persists across every later deploy, since each one re-ships the same already-diverged file.

## Image-proxy failures went out under the success cache header — FIXED 2026-09-25

Measured against production 2026-09-18. Nest applies a route's `@Header` before the handler runs, so every failure the image proxy answered carried the success response's `public, max-age=31536000, immutable`, and nginx honours an upstream `max-age` over its own `proxy_cache_valid` list (verified: `MISS` then `HIT` on a fresh URL answering 502). One transient upstream blip poisoned that URL in the shared cache and in every browser that saw it, for a year. The same answer made a missing asset and a CDN outage indistinguishable, and because the 502 was answered in the handler rather than thrown, `FallbackExceptionFilter` never saw it and nothing reported it.

What shipped:

- **`UpstreamError` carries the upstream status**, and `isMissingAsset()` names what means "does not exist": 404 and 410 anywhere, and **403 from DDragon only**, which is S3-backed and answers a missing key that way (probed 2026-09-25; CommunityDragon, both Steam CDNs and the wiki all say 404). Only there because Akamai also answers a WAF or IP block with 403, and reading that as missing would blank every Steam image behind cached 404s with nothing reported.
- **A missing asset is a 404 with `max-age=3600`**, matching nginx's `proxy_cache_valid 404 1h`, so an asset published after the first request appears within the hour. The resolver misses (`ability`, `map`, both achievement icons, and unknown rune and spell ids) answer the same way; they were 404s under the year-long header. Each resolver throws `NotFoundException` for a miss, and only that is caught, so a database failure behind one reaches the filter as a reported 5xx instead of passing for a missing icon.
- **Anything else is a 502 with `no-store`, reported to Sentry**, tagged `upstreamHost`, at most once per host per ten minutes: an outage fails every image on every page, and one page asks for dozens.
- **A fallback chain is missing only when every candidate said so.** A hashed URL that timed out ahead of a legacy URL that 404'd may well exist, and a cached 404 there would outlive the outage.
- **The rune and spell manifests fail the same way.** Both resolvers depend on one CommunityDragon JSON file each, fetched with a plain `fetch` that threw a plain `Error`, so a manifest outage reached the filter as a 500 per icon, reported every time. It is an `UpstreamError` now, deliberately without a status so even a 404 on the manifest reads as an outage rather than a missing icon, with the same five-second budget and redirect refusal as an asset fetch, and a miss refetches the manifest at most once an hour so a keystone shipped mid-patch resolves without a restart. The six resolver-backed routes share one `resolveOrAnswer` helper (fixed 2026-09-25).
- **Both exception filters mark a 5xx or a 429 `no-store` and label the body as JSON**, through one `sendErrorBody` in `error-response.ts`. That covers the throws the handler does not catch (a sharp decode failure) under the same pre-applied header, and the Riot filter, which set neither: the OG match card calls Riot on a cache miss under `s-maxage=2592000`, so a Riot outage or rate limit would have sat in nginx for thirty days labelled `image/png`. A deliberate 4xx keeps the route's caching.

**One-time cleanup on the box after the deploy that carries this:** entries cached before it keep their year. List them, then remove what the list shows:

```sh
sudo grep -rlaE '^HTTP/1\.1 (404|429|5[0-9]{2})' /var/cache/nginx/vyoh-img
```

Browsers that already hold a poisoned response keep it; only a URL change reaches them.

## The api reached its memory limit — LIVE 2026-12-27

The kernel killed the api at its 1536 MB limit at 12:29 on 2026-12-27, 41 hours after its last start. Docker restarted it, so visitors saw a short outage. The likely trigger was a Playwright sweep that a Claude session had started against the live api 15 seconds earlier; [repo-conventions.md](../../repo-conventions.md#never-point-a-browser-sweep-or-load-test-at-the-live-api) now rules that out.

**Most likely cause: memory glibc keeps after image conversions, not memory in use.** glibc gives threads their own heap and returns little of it. Reproduced in the production Dockerfile's image (arm64, four cores) with stand-in upstreams serving generated images at real sizes. Four large conversions at once need about 170 MB, yet after bursts of them the process held about 1 GB of native memory while the JS heap stayed near 150 MB. `sharp.cache` made no difference, and sharp already ran one thread per image. The kill itself was not reproduced: the old image reached 1155-1329 MB in about a minute of mixed load, and the limit was hit after 41 hours.

**Fix: the api image preloads jemalloc**, tuned to hand freed pages back after a second, and `sharp.concurrency(1)` is now set in code because sharp raises it by itself when it sees jemalloc. More threads per image bought nothing: one large image at a time had a p50 of 210 ms with a thread per core and 212 ms with one.

| Same burst, before → after | Peak MB | 5 s after MB | p50 ms | p95 ms |
|---|---|---|---|---|
| Page mix, 270 requests, 128 at once | 977 → 646 | 930 → 274 | 1794 → 1806 | 2462 → 2572 |
| Large images only, 128 at once | 1238 → 836 | 1194 → 236 | 2190 → 2179 | 4961 → 4971 |
| Large images only, 256 at once, 1536 MB limit | 1289 → 885 | 1180 → 214 | 4807 → 4896 | 9892 → 9819 |
| Pages, large images and share cards, 1536 MB limit | 1167 → 773 | 1113 → 304 | 2553 → 2919 | 5010 → 4197 |

Peaks are the process's own memory (RssAnon). All of it was measured on arm64, while production is amd64, where only the preload itself was checked: compare the api's memory on the box after the deploy. The last row's latency is one run and noisy: three repeats gave a p50 of 2845-3157 before and 2842-3085 after.

**A cap on image bodies held in memory was tried and dropped.** It took another 200-300 MB off the peak, but a body left unread on its socket ties up the connection: later fetches then reused closed connections or timed out opening new ones, and up to 43 of 512 images failed. Do not add one without solving that first.

## Image requests timed out behind image conversions — LIVE 2026-12-27

Found while measuring the memory fix above. DNS lookups and image work share Node's libuv threadpool, four threads by default. A burst fills it, and a fetch that needs a new connection then waits for its lookup behind the conversions until the 5 s budget runs out and the image answers 502. With the upstream addressed by IP the failures all but vanished (1 of 7290, against 306 with the lookup), which is what pinned the cause.

**Fix: image work gets at most four slots, and the pool has eight threads** (`UV_THREADPOOL_SIZE` in the api Dockerfile), so image work no longer fills it. sharp, resvg and face detection all go through `src/img/image-work.ts`, and visitors' images go ahead of the enrichment job.

| Same load, before → after | 502s | p50 ms | p95 ms | Slowest ms | First burst ms | Peak MB |
|---|---|---|---|---|---|---|
| Enrichment job running | 97 of 4860 → 0 of 9720 | 2821 → 2967 | 4524 → 4044 | 9789 → 4972 | 9933 → 7392 | 802 → 858 |
| No enrichment job | 14 of 7290 → 0 of 7290 | 2963 → 2981 | 3954 → 3940 | 4412 → 4358 | 6772 → 6811 | 784 → 824 |

Medians over 6 to 12 runs of 810 requests each, same local setup as above. The cost, with the enrichment job running: p50 up about 5%, peak memory up 56 MB, and the job itself took 70.0 s instead of 65.7 (one run).

Three things to keep:

- **New native image work must go through `image-work.ts`.** The larger pool alone made it worse: with enrichment outside the slots, a burst took 39 s instead of 9.
- **The slots hand over directly rather than through Bottleneck**, whose timers between jobs cost about 8% on a burst.
- **Caching DNS answers also removed the 502s**, but left the slowest requests at 9 s, and an expired or first lookup would still have had to queue.

## A migration that failed halfway stayed half done — LIVE 2026-12-27

`prisma migrate deploy` puts no transaction around a file. When the second of two statements failed, the first one stayed, and Prisma refused every later migration until someone repaired it by hand. It also waited for a table without end. None of the 72 files has a transaction, and it has not gone wrong on the box so far.

**Fix:** `apps/api/prisma/migrate.mts` runs Prisma's migrations, waits two seconds for a table and tries five times, and clears a failed migration when its file is one transaction. After a run that was killed it clears nothing and says what to do. New files have to be, and have to fit the version before them ([repo-conventions.md](../../repo-conventions.md#a-migration-is-one-transaction-and-fits-the-version-before-it)). The tests run against a real Postgres (`pnpm --filter @vyoh/api test --project database`).

Two things to keep:

- **The reason of a failure is read from Prisma's engine log.** Prisma writes it to its own list, and the transaction that just failed refuses that, so the normal output only says "current transaction is aborted". An update of Prisma can change that log; the tests notice.
- **A run that is killed is not one that failed.** Prisma can send the whole file at once, and Postgres then completes it with nobody listening. Killed while it waited for a table that came free 0.1 seconds later, it did so every time (2026-12-27). Clearing that would run the migration twice.

The check in CI compares with the previous commit on `main`. Deploys are by hand, so the live version can be older: `db:check <live tag's commit>` answers for that one.

## Not in scope

- **The off-box backup copy.** Tracked as the open half of the backup gate in [hosting.md § 6](hosting.md#6-backups--added-2026-08-01); it is a decision about a storage target, not an operations improvement.
- **E3, sourcemaps and releases.** Owned by [error-tracking.md](error-tracking.md); the last launch gate, closed once its upload ran.
- **Uptime monitoring.** No external check watches the box today. Deliberately left out until there is a reason beyond completeness — the site is a portfolio surface, not a service with an SLA, and the honest first question is who would be woken up.
