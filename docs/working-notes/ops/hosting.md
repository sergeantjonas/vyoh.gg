# Hosting plan and pre-deploy checklist

**Status:** Active — **Option C (VPS + Docker Compose) chosen 2026-07-26, on a netcup VPS 1000 G12 ordered 2026-09-16**, and **the machinery is written and verified as of 2026-07-27** ([Start migration](../cross-cutting/tanstack-start-migration.md) chunk 6). Nginx routes `vyoh.gg` and `api.vyoh.gg` as separate vhosts on the one VM; "same-origin" in the earlier drafts meant one machine, not one origin. **The runbook was executed end to end on 2026-09-17 and vyoh.gg serves real traffic.** Every checklist item is closed: 1–3 were already code, the box was provisioned and bootstrapped ([§ 9](#9-box-bootstrap--added-2026-09-17)), DNS and TLS are live for all three names on one ECDSA certificate, the first deploy pulled `sha-9f02168` from GHCR, prod was seeded from the dev dump, and the backup timer is installed with its drill passed — 30 tables, 0 missing or empty, 0 drifted, against real data rather than an empty schema. **The off-box copy of the archives has run since 2026-09-29** (§ 6), the one item that stayed open outside the gate list. Each nightly dump goes to Backblaze B2, `age`-encrypted, under an upload-only key and a 30-day lock, and a drill from the B2 copy restored all 30 tables. A failed night is reported through healthchecks.io since 2026-09-30. Item 7 (seeding prod from the dev database) is why launch was never the same thing as an empty database — the box served correctly for an hour before it held any data, and that ordering is deliberate. The full gate list lives in [pre-launch-sweep.md](pre-launch-sweep.md), where all thirteen gates are closed.

**Read the [launch runbook](#launch-runbook--added-2026-08-20) first on the night.** The numbered items below it are reference detail on individual topics, not an order of operations, and three of them carry ordering constraints that only make sense once seen together — DNS before the first build because `VITE_API_URL` is baked in, `.env` on the box before the first deploy because compose refuses to start without it, and the backup drill after seeding rather than before so it tests a dump of real data. A 2026-08-20 audit of exactly this question found that every piece of the deploy was documented and the sequence was not, plus one hole that would have failed the first deploy outright (`compose.prod.yaml` never passed the owner-auth env vars).

**What exists in-repo now:** [`apps/api/Dockerfile`](../../../apps/api/Dockerfile), [`apps/web/Dockerfile`](../../../apps/web/Dockerfile), [`compose.prod.yaml`](../../../compose.prod.yaml), [`deploy/nginx/`](../../../deploy/nginx/) (two vhosts + the `proxy_cache_path` file + install/TLS instructions), [`deploy/systemd/`](../../../deploy/systemd/) (the nightly backup timer + install instructions), [`scripts/deploy.sh`](../../../scripts/deploy.sh), and [`scripts/backup.sh`](../../../scripts/backup.sh) + [`scripts/restore.sh`](../../../scripts/restore.sh). The whole stack was brought up locally on shifted ports and probed end to end: 60 migrations applied from empty, 12 routes hydrating clean, CORS answering for the configured origin and refusing another. What has *not* been exercised is anything that needs the real box — TLS, DNS, certbot, and the Steam CM egress question below.

## Options under consideration

### Option A — Vercel + Railway + Neon (lowest ops overhead)

| Part     | Service  | Notes                                                  |
| -------- | -------- | ------------------------------------------------------ |
| Frontend | Vercel   | Deploys on push, edge CDN, custom domain via dashboard |
| Backend  | Railway  | Persistent Node process — no serverless timeout issues |
| Postgres | Neon     | Managed serverless Postgres, generous free tier        |
| Redis    | Upstash  | Add when BullMQ backfill workers are wired             |

Cost: ~$0–5/mo on free tiers, ~$15–20/mo if limits are hit. Multi-vendor but
each service is best-in-class for its role. Fastest path to a live URL.

### Option B — Fly.io (unified platform)

Everything on Fly: NestJS as a Docker container, Fly Postgres, Upstash for Redis.
Write a `fly.toml`, manage machines, choose regions. Stronger ops portfolio
signal than Option A. Cost: ~$5–10/mo (1 shared CPU machine + DB).

### Option C — VPS + Docker Compose (full control, cheapest)

Single VPS — sizing, what was bought, and the price tables live in [§ Sizing implications](#sizing-implications). Docker Compose for NestJS + Postgres + Nginx + Certbot.
Strongest "I can ship to production" ops signal. Most maintenance burden:
SSL renewal, OS updates, no auto-deploys without extra setup (e.g. Watchtower
or a simple deploy script triggered by CI).

---

## Steam network protocol (outbound TCP)

`SteamPicsService` (added in S5.5.A) talks to Steam's Connection Managers via the
Steam network protobuf protocol over **TCP**, not HTTPS. This is the only
outbound non-HTTPS dependency in the API; everything else (Riot, the
`api.steampowered.com` Web API, image CDNs) is HTTPS-only.

**What it needs:** outbound TCP to Steam CMs on a rotating port range (the
`steam-user` library handles CM discovery automatically; ports observed in the
wild span 27015-27050 plus 443 fallbacks). No inbound port needed — connections
are client-initiated, short-lived, and torn down per PICS fetch.

**Per-option implications:**

- **A (Vercel + Railway):** Railway permits arbitrary outbound TCP by default. No
  config needed.
- **B (Fly.io):** Same — Fly machines permit arbitrary outbound TCP.
- **C (Hetzner VPS + Nginx):** Nginx is reverse-proxy only and never touches
  outbound traffic from the Node process, so the proxy config is unaffected.
  **But:** if a host-level firewall is set up (UFW, nftables, or Hetzner's
  Cloud Firewall product), the egress policy must allow outbound TCP to
  Steam CM IP ranges. Don't lock egress to 80/443 only — that would silently
  break PICS enrichment with no error visible until a logo refresh runs.
  The simplest policy: allow all outbound (which is the OS default) and only
  filter ingress at the firewall.

**Failure mode if blocked:** `steam-user` retries CM discovery and eventually
times out. The enrichment tick will log the timeout and skip the logo hash for
that pass; capsule/hero/header (HTTPS-only) still resolve. So a misconfigured
firewall is graceful but silent — worth a smoke test post-deploy.

---

## SSE compatibility across all options

SSE (`/lol/summoners/:region/:gameName/:tagLine/matches/events`) works on all
three options. Railway (A), Fly (B), and a VPS process (C) are all persistent
long-running processes — no serverless timeout that would kill open connections.
The browser opens an `EventSource` directly to the API host; the frontend CDN
never proxies the stream.

## Launch runbook — added 2026-08-20

The ordered sequence, for the night it actually happens. Everything it refers to
is documented in full elsewhere; this exists because the *order* was not written
down anywhere, and several of these steps have hard constraints that are only
discoverable by having read all of them. Follow it top to bottom.

The numbered sections below this one are reference detail, not a sequence —
1 through 3 are already shipped code, and 4 through 9 are topics rather than
steps.

**This runbook is one-time by design.** Deploying a change, rolling one back,
and noticing that something has quietly stopped working all live in
[post-launch-ops.md](post-launch-ops.md), opened the day this ran.

**0. The box — bought 2026-09-16.** A **netcup VPS 1000 G12**: 4 vCPU / 8 GB / 256 GB NVMe, Nuremberg, x86, hourly billing. Not the Hetzner CX43 this step named until then — Hetzner has had every CX and CAX plan unavailable since early September with no restock date, and the 16 GB argument stopped applying once builds moved off the box ([§ Sizing implications](#sizing-implications)). Provisioned 2026-09-17 with Debian 13 pre-installed; the bootstrap it needs before step 1 — deploy user, Docker, nginx, certbot, SSH hardening and the netcup panel firewall — is [§ 9](#9-box-bootstrap--added-2026-09-17). Nothing below works without it, and nothing above it in the repo is still blocking.

**1. DNS first, before any image is built.** Point `vyoh.gg`, `www.vyoh.gg` and `api.vyoh.gg` at the box ([§ 4](#4-custom-domain)), then verify with `dig +short` against the address SCP → Network lists for the *server* — the gateway sits beside it on that page, and an A record pointing there still issues a certificate over IPv6 while serving nothing over v4 ([§ 9 IPv6](#ipv6)). This has to precede the first build rather than follow it: `VITE_API_URL` is a **build argument** baked into the bundle and into the markup `head()` emits, so changing the api hostname later means rebuilding the web image, not editing a file. The prod OAuth app in step 3 also needs the final api hostname before it can be registered.

*(Since 2026-12-28 these three are in the code, and there are no variables to set.)* Same ordering, same reason, one layer out: **set the `VITE_API_URL`, `VITE_SITE_URL` and `VITE_SENTRY_DSN` repository variables in GitHub before the first push to `main` that should produce a deployable image** ([image-pipeline.md](image-pipeline.md)). A push to `main` is now what builds the web image, so the hostname has to be settled before that push rather than before a deploy. The job refuses to build without both, which makes forgetting loud rather than silent. These do **not** replace the `.env` line in step 2: `compose.prod.yaml` keeps its `build:` block, and compose interpolates `build.args` at config load even under `up --no-build`, so `VITE_API_URL` is required on the box too (until 2026-12-28).

**2. Write `/srv/vyoh/.env` on the box, by hand.** `scripts/deploy.sh` excludes `.env` from its rsync — production secrets have no local counterpart — so it has to exist there before the first deploy, not after. `mkdir -p /srv/vyoh` and `scp` a filled-in copy of [`.env.example`](../../../.env.example), then `chmod 600 /srv/vyoh/.env` as deploy. Whatever mode it arrives with, it holds every production secret; the live copy sat at 0664, readable by every account on the box, until 2026-09-29.

Compose now refuses to bring anything up when a required var is missing, naming
it. That is deliberate and it means an incomplete `.env` fails in a legible way
rather than as a restarting container — but it also means **step 5 cannot
succeed until this file is complete**, including the four owner-auth values from
step 3.

**3. Register the production GitHub OAuth app.** A **separate** app from the dev one: the client secret is shared across every redirect URI on a registration, so reusing dev's makes a laptop leak a production credential. Callback URL is `https://api.vyoh.gg/auth/github/callback`. Put the secret and a fresh `SESSION_SECRET` (`openssl rand -hex 32`) into the `.env` from step 2. The app's id and the owner's are in `apps/api/src/auth/auth.config.ts` since 2026-12-28. Detail in [owner-auth.md](owner-auth.md).

**4. Install nginx config, then TLS.** [`deploy/nginx/README.md`](../../../deploy/nginx/README.md). Three traps inside it, all of which fail a first install specifically. The configs arrive on the box in step 5's rsync, so this step has to send them up by hand first (`rsync -az deploy/ vyoh:/srv/vyoh/deploy/`) — it reads their files before the thing that delivers them has run. `/var/cache/nginx` must exist, because nginx's `mkdir()` for the image-proxy `proxy_cache_path` goes one level deep and `nginx -t` fails with ENOENT before it parses a vhost. And `vyoh-cache.conf` goes into `conf.d/` **before** enabling the vhosts, because they reference the `limit_req_zone` it declares and nginx will refuse to load a vhost naming a zone that does not exist yet.

Then TLS. Run it against staging first if the AAAA records from step 1 exist — `certbot certonly --nginx --dry-run -d vyoh.gg -d www.vyoh.gg -d api.vyoh.gg`. Let's Encrypt prefers IPv6 when an AAAA is published, so a v4-only firewall rule set fails the real issuance in a way that names nothing about IPv6, and the dry run costs no rate limit. Then `certbot --nginx -d vyoh.gg -d www.vyoh.gg -d api.vyoh.gg`.

**5. First deploy — against an empty database.** `VYOH_DEPLOY_HOST=vyoh scripts/deploy.sh`. It refuses if the tag is not published, ships the ops files, **pulls both images from GHCR** and brings the stack up with `--no-build`, then smoke-checks the loopback endpoints and exits non-zero if they do not answer. The box never builds ([image-pipeline.md](image-pipeline.md)). The api's entrypoint applies all migrations on start, so this is also what creates the schema.

**Precondition: a green `images` job for the commit being deployed.** `deploy.sh` checks it with `docker manifest inspect` before touching the box, so a commit that was never pushed, or one of whose tests is red, fails locally rather than half-way through. No registry credential is needed — both packages are anonymously pullable, verified 2026-09-16. Rollback is a tag, not a rebuild: `VYOH_IMAGE_TAG=sha-<old> scripts/deploy.sh`. `/srv/vyoh/.image-tag` records what is running.

On a box that ever ran the pre-2026-09-16 deploy, delete the stale source tree under `/srv/vyoh` once: the narrowed rsync no longer removes it, and a leftover `apps/` reads as the deployed code while the containers are running something else.

Confirm the empty stack serves before putting data in it. [§ 7](#7-seed-production-from-the-dev-database--added-2026-08-16)
is explicit about why: seeding first gives you two variables at once when
something is wrong.

**6. Seed from the dev database.** The six steps in [§ 7](#7-seed-production-from-the-dev-database--added-2026-08-16), which end with clearing the `Session` table. Check its three preconditions first — the `TZ` match is the one that silently corrupts every historical timestamp if it ever stops holding.

**7. Install the backup timer and drill it.** [`deploy/systemd/README.md`](../../../deploy/systemd/README.md) and [§ 6](#6-backups--added-2026-08-01). Run the service once by hand rather than waiting for 03:30, then restore that dump into a scratch database. Doing this *after* step 6 is what makes the drill meaningful: it proves a dump of the real database restores, which is the thing actually reached for during an incident. A drill against an empty schema proves the script runs.

**8. Verify SSE through nginx.** [§ 5](#5-verify-sse-in-production). Trigger a sync, watch for `EventStream` traffic. The symptom of a regression here is specific: the stream connects, stays open, and delivers nothing until a buffer flushes.

**9. Enable branch protection on `main`.** A GitHub settings page, and the point at which direct-push stops being appropriate. Recorded as a decision rather than a gap in [pre-launch-sweep.md](pre-launch-sweep.md); this is where it flips.

Things that are *not* in this list because they need no action: nginx rate
limiting, the `/og` cache block and the image-proxy cache all ship with step 4;
CORS and the api's env contract are enforced by the code rather than configured
at deploy; the off-box backup copy was left open at launch, and step 7 left the
archives on the same disk as the volume they protect until it closed on
2026-09-29 (§ 6).

## Pre-deploy checklist (applies to all options)

### 1. Replace hardcoded API_URL with an env var — SHIPPED 2026-07-26

Landed as chunk 2 of the [Start migration](../cross-cutting/tanstack-start-migration.md). The literal now lives in exactly one place, [`apps/web/src/lib/api-url.ts`](../../../apps/web/src/lib/api-url.ts), and a structural lint in `apps/api/src/conventions.spec.ts` fails the build if a second copy appears.

The audit found **65** re-declared sites, not the 20+ estimated here. They split two ways, and the split is the part worth remembering:

- **58 fetch-side** (`fetch`, the SSE `EventSource`) import `API_URL`, which resolves to `API_INTERNAL_URL` when the module runs on a server and to the public origin in a browser.
- **7 render-side** (`champion-icon`, `summoner-icon`, `steam-image`, `match-og`, 3 route `head()`s) import `API_PUBLIC_URL`, a build-time constant. Anything that lands in markup has to be identical on both sides of a server render, so it cannot read the server origin.

Two predictions in the original plan did not survive contact:

- **Tests needed no changes.** The helper falls back to `http://localhost:2010` when `VITE_API_URL` is unset, so all 116 assertions still compare against the same literal. The step-4 "parallel updates" never materialised.
- **The Vite dev proxy (step 5) is dead work.** It assumed Option C means same-origin. It does not — the topology (now in the `shared-vps` skill) routes `vyoh.gg` and `api.vyoh.gg` as separate vhosts even on a single VPS, so the public base is an absolute origin under every option. A path prefix could not work here regardless: the api serves `/lol/summoners/…` while the web app owns `/lol/$accountSlug/…`, and no prefix rule separates an account slug from a literal route segment.

What that leaves for the deploy: set `VITE_API_URL=https://api.vyoh.gg` at **build** time (it is baked into the bundle and into `index.html`'s `og:image`, not read at runtime), and `API_INTERNAL_URL` at **runtime** once SSR lands. Both are documented in `.env.example`.

The `og:image` breakage this section flagged as the most user-visible symptom — broken social previews on every shared match URL — is fixed by the same change, since `head()` now emits the absolute public origin.

### 2. Configure CORS on the NestJS side — SHIPPED 2026-07-27

`WEB_ORIGIN` is a comma-separated allowlist, resolved by `resolveCorsOrigin()`
in [`apps/api/src/env.ts`](../../../apps/api/src/env.ts). Apex and `www` are two
origins to a browser even when Nginx serves them as one site, hence the list.
Since 2026-10-01 Nginx answers `www` with a 301 to the apex, so no page loads
from `www` and its entry in the list is inert.

Unset, it falls back to the dev pattern (any `http://localhost:<port>`), which
is why `bootstrap` **requires** the var under `NODE_ENV=production`. Without
that gate a deploy that forgot to set it comes up looking perfectly healthy and
only fails once a browser makes the first cross-origin request — which, since
SSR fetches server-side and carry no `Origin`, would be after the page had
already rendered. `EventSource` goes through CORS the same as regular fetch.

Nginx deliberately does **not** add CORS headers: a doubled
`Access-Control-Allow-Origin` is treated by browsers as none at all.

### 3. Set backend env vars — SHIPPED 2026-07-27

Wired through [`compose.prod.yaml`](../../../compose.prod.yaml) and documented in
`.env.example`. Compose fails to start rather than defaulting on
`POSTGRES_PASSWORD`, the keys of Riot and Steam, and the two secrets of the
sign-in. The addresses are in the code since 2026-12-28.

- `DATABASE_URL` — **built by compose**, not read from `.env`: inside the stack
  the host is the `postgres` service, not the `localhost` the dev URL names.
- `RIOT_API_KEY`, `STEAM_API_KEY`, `STEAM_GRIDDB_API_KEY` — from `.env` on the VPS,
  which `deploy.sh` deliberately does not rsync.
- `PORT` — set explicitly per service (2010 api, 2009 web); the published ports
  are `WEB_PORT`/`API_PORT` and bind loopback only.
- `TZ` — `Europe/Brussels`, in both Dockerfiles since 2026-12-28. Not hygiene: containers are UTC, and any
  `Intl.DateTimeFormat` without an explicit `timeZone` resolves to the process
  zone, so a UTC server renders a date one day off from the browser and React
  throws away the server tree. Caught on `/steam/achievements` in chunk 6.

#### Why `/srv/vyoh/.env` is hand-written — decided 2026-09-17

The runbook has said "write it by hand" since 2026-08-20 without ever arguing
it, so this records the choice rather than leaving the next reader to
re-litigate it. **Manual stays, for launch.**

What it buys: no third party in the boot path, nothing else to secure, and
runtime secrets that never touch CI — which matters more now that CI builds the
images ([image-pipeline.md](image-pipeline.md)). The usual objection to
hand-written env files is silent drift, and that one does not apply here:
compose's `:?` guards refuse to start and name the missing variable, so an
incomplete file is loud.

**The real weakness is recovery, not security.** `.env` is the only artefact in
the stack with no rebuild path. Images come from a tag, code from git, the
database from a dump — `.env` exists on the box and nowhere else, and § 6
already notes the archives share that disk. Losing the box therefore means
re-deriving prod's secrets by hand at the same moment you are restoring from a
dev dump. **So the password manager is the system of record and the box holds a
copy**, not the other way round. That is the whole mitigation, and it costs
nothing.

The proportionate upgrade, if this is ever worth more effort, is **SOPS + age**:
an encrypted `.env` committed to the repo, decrypted on the box with a key held
only there. It buys versioning, a diff that shows which secret rotated and when,
and recovery that is `git clone` plus one key. It costs a tool to remember and,
on a public repo, ciphertext that is world-readable forever if the key ever
leaks. Parked rather than rejected — see [parked.md](../parked.md).

Two alternatives rejected outright. **A secrets manager** (Vault, Infisical,
Doppler) is either a third party in the boot path or another service on an 8 GB
box, which is the same argument § Sizing implications and
[error-tracking.md](error-tracking.md) already used against self-hosting the
error tracker. **CI-injected secrets** — GitHub secrets written into `.env` by
the deploy — would be a straight downgrade: the deploy runs from the owner's
laptop rather than from CI, and it would put every production credential into an
Actions context that today holds only public build args, contradicting the
pipeline's "the pipeline never sees runtime secrets" decision.

### 4. Custom domain

Point `vyoh.gg` DNS to wherever the frontend is hosted. Point `api.vyoh.gg`
(or similar) to the backend host. Update `VITE_API_URL` to the custom
subdomain once DNS propagates.

### 5. Verify SSE in production

Open DevTools → Network → filter `EventStream`. After triggering a sync, you
should see events flowing on the `matches/events` connection. If you see a
CORS error instead, step 2 is incomplete.

The Nginx side of this is already written:
[`api.vyoh.gg.conf`](../../../deploy/nginx/api.vyoh.gg.conf) sets
`proxy_buffering off` for the whole vhost with an hour-long read timeout. It is
vhost-wide rather than per-location because the three SSE endpoints sit under a
dynamic prefix — `/status/stream`, and
`/lol/summoners/:region/:gameName/:tagLine/{matches,live}/events` — so no static
`location` covers them without a regex that rots the next time a route moves.
Buffering goes back on inside `location /img/`, where `proxy_cache` needs it.

The symptom to recognise if this is ever undone: the stream connects, stays
open, and delivers nothing until enough bytes accumulate to flush a buffer.

### 6. Backups — added 2026-08-01

Until the docs survey's prod-risk pass, no backup/restore story existed anywhere
in the notes (it was a one-word ★ idea in vnext-ideas). It gates launch because
the Postgres volume is the only irreplaceable artefact in the stack: LP-history
snapshots, Steam playtime snapshots, and every match older than Riot's retention
window cannot be re-fetched from any upstream — a lost volume is lost history,
not a re-sync. Everything else (images, containers, code) rebuilds from the repo
and the upstreams.

Minimum shape before the site is public:

- ~~Nightly `pg_dump` (custom format), ~14 days retained, reading through
  `docker compose exec postgres pg_dump`.~~ **`scripts/backup.sh` +
  `deploy/systemd/vyoh-backup.{service,timer}`, 2026-08-15.** Installing the
  timer is a box-side step; the units and their instructions are in-repo.
- ~~A copy **off the box** (Hetzner Storage Box or object storage) — a backup on
  the same disk it protects is not one.~~ **Installed and drilled 2026-09-29**
  (below). **Deferred 2026-08-15**, decided rather than forgotten: nothing
  about the target could be tested before the VPS existed, and guessing at one
  produces a script whose only real test is the incident.
  **Target set 2026-09-29:** Backblaze B2, one upload-only key per tenant, each
  dump `age`-encrypted before it leaves the box, retention by B2's lifecycle
  rules rather than a script. B2 is not owner-controlled, which is the case the
  unencrypted-archives decision below reserved for revisiting.
  **Built and installed 2026-09-29:** `scripts/offsite.sh`, a second
  `ExecStart` in `vyoh-backup.service`, so it runs only after a dump succeeded
  and sends that one. It seals the archive with `age`, then makes the three
  B2 calls an upload needs through curl. It refuses a key holding anything
  but `writeFiles`, or one that reaches past the one bucket and the `vyoh/`
  prefix, and it checks that on every run. The bucket, `vyoh-gg-backup`,
  carries a 30-day compliance-mode Object Lock. That lock is what makes
  "upload-only" hold: `b2_hide_file` needs only `writeFiles`, and a lifecycle
  rule deletes hidden files, so without a lock the upload key could empty the
  bucket. Three things are specific to a 172 MB archive. The sealed copy goes
  beside the archives because `/tmp` on the box is tmpfs. The upload streams,
  where `--data-binary @file` would hold the whole archive in memory; measured
  at 15 MB peak for a 58 MB file. And the unit's timeout rose to an hour,
  since it now covers the dump and three upload attempts. The drill is
  `scripts/offsite-drill.sh`, run from the laptop because the age private key
  never goes on the box. It fetches the newest copy with a laptop-held read
  key, checks the SHA-1 and reads back the lock, decrypts, and hands the
  archive to `restore.sh`'s drill on the box, so it is judged by the same exact
  row counts. Both scripts were tested against a fake of B2's calls in a Debian
  13 container first. Then, against B2 that evening, the first run dumped and
  verified 164 MB in 54 s and sealed and uploaded it in 5 s. The drill from
  that copy read its lock back as compliance until 2026-10-29 and restored all
  30 tables, 0 missing or empty. Two drifted upward, the Steam pollers writing
  after the dump. The first unattended night, 2026-09-30, sent its copy at
  03:31, three seconds after the dump. The owner's age key is the one engram's copy uses; a second
  key would share the first's password manager and paper, and so its fate. The
  install steps are in
  [deploy/systemd/README.md](../../../deploy/systemd/README.md) § The off-box
  copy.
- ~~One restore drill against a scratch database before launch, so the first
  restore is not performed during an incident.~~ **`scripts/restore.sh`,
  2026-08-15** — rehearsed against the dev database, 29 tables at exact
  row-count parity. The drill still has to run once on the box itself.

The archives are unencrypted, decided 2026-08-15. They hold this project's own
data, the owner's GitHub id, and `Session` rows whose tokens are already hashed
— and the Riot IDs and statistics of the other players in each match, which come
from Riot's API (corrected 2026-12-30, this said "no third-party PII"). On
storage the owner controls, a passphrase is mostly one more thing to lose, and
losing it converts a recoverable incident into an unrecoverable one. Revisit if
this database ever holds something about others that is not public already, and
revisit alongside the off-box target if that target is not owner-controlled.

`backup.sh` writes `vyoh-<UTC stamp>.dump` to `/var/backups/vyoh`, verifies it,
then prunes to the newest `VYOH_BACKUP_KEEP` (default 14). `restore.sh` defaults
to restoring into a scratch database and diffing exact per-table row counts
against the live one; going over a real database needs `--into`, the name typed
back, and no clients connected.

**The unit runs as `deploy`, not root — decided 2026-09-29.** Run as root, it
wrote into a root-owned mode-700 directory that deploy could not list, and
deploy is what the off-box copy will run as. Nothing in either script needs
more: the docker group covers `compose exec`, deploy owns `/srv/vyoh`,
`backup.sh` writes only into `/var/backups/vyoh`, and `restore.sh` only reads
from it (its scratch files go to `mktemp`). `/var/backups` itself stays root's,
so the install creates that directory owned by deploy. The same pass pinned the timer to `03:30:00 Europe/Brussels`: its
comment had claimed the box ran UTC, which it never did (§ 9 sets the zone),
and a named zone keeps the schedule from depending on the host's. Measured the
same day: the newest dump ~172 MB (custom format, already compressed), 14
kept, 2.1 GB on disk in all.

#### Restoring prod after an incident

Three different operations get confused with each other. The **drill** proves a
dump restores, into a scratch database, changing nothing. **Seeding**
([§ 7](#7-seed-production-from-the-dev-database--added-2026-08-16)) fills an
*empty* prod from a dev dump. Neither is what you do when prod is populated and
wrong, so that path is written out here.

```sh
# 1. Pick the dump. Runs as deploy from /srv/vyoh throughout; deploy owns the
#    checkout and /var/backups/vyoh both.
cd /srv/vyoh && ls -1 /var/backups/vyoh | tail -3

# 2. Stop the api. restore.sh refuses while anything holds a connection, and it
#    does not kill sessions — the api would just reconnect and race the restore.
docker compose -f compose.prod.yaml stop api

# 3. Drop and rebuild. Asks for the database name typed back; -y skips that.
scripts/restore.sh --into vyoh /var/backups/vyoh/<chosen>.dump

# 4. Start the api. Its entrypoint runs the migrations against what was restored.
docker compose -f compose.prod.yaml start api
```

Five things that only matter on this path:

- **Step 4 is not a formality.** The dump carries `_prisma_migrations` and
  replaces prod's. If it predates migrations the running image has, the
  entrypoint applies them forward on start — which is why restoring an old dump
  does not leave you stranded on an old schema. The reverse starts too: a dump
  *newer* than the deployed code names migrations with no files in the image,
  and Prisma leaves those alone (tested 2026-12-27 in `migrate.spec.ts`; this
  note used to say that it refuses). So nothing stops old code on a schema that
  it cannot live with. If the code has been rolled back, roll the dump back with
  it, or ask `db:check` first (post-launch-ops.md, "Roll back"). **`/srv/vyoh/.image-tag` is what answers "which code
  is running"** — written by every deploy since 2026-09-16, and the thing to
  read before picking a dump. Note also what a rollback does *not* do: a tag
  rolls the code back, never the schema. The migrations have already run by
  then and there are no down-migrations here, so undoing a destructive
  migration is this procedure, not `VYOH_IMAGE_TAG`.
  → [image-pipeline.md](image-pipeline.md)
- **Do not reach for `docker compose up` on this path.** Steps 2 and 4 are
  `stop api` and `start api` deliberately: those reuse the container as it
  stands, so the stack keeps the exact tag it was pinned to and needs no
  registry — an incident restore works with GHCR unreachable. A bare
  `docker compose up -d`, with no `VYOH_IMAGE_TAG` in the environment,
  **recreates both containers onto `:main`** instead, because that is the
  default in `compose.prod.yaml`. Verified 2026-09-16. Recovering from a bad
  deploy by restoring the database and then typing `up` would quietly put the
  bad code back on top of the good data.
- **`Session` rows travel with the dump.** An old one can reinstate an expired
  session (harmless — reaped on use) or remove the one you are currently
  holding, which logs you out mid-incident. Nothing breaks; it is just worth
  recognising rather than debugging.
- **A failed restore leaves the database empty, not partial.**
  `--single-transaction` buys that deliberately: an empty database is obviously
  broken, where a convincingly half-restored one is the thing you discover a
  week later.
- **If the box is gone, the archive comes from B2.** The first half of
  `scripts/offsite-drill.sh` is the recovery path: list, fetch and check the
  newest copy with the laptop's read key, then decrypt it with the owner's age
  key. Copy the decrypted archive to the new box and restore it with `--into`
  as above. Until 2026-09-29 the dev database was the only off-site replica.
  It worked only while dev kept syncing, and would have silently stopped being
  true the first fortnight the dev stack went unrun.

Two things the rehearsal settled, both of which produce a check that passes
without checking anything:

- **`pg_restore --list` is not a verification.** A custom-format archive keeps
  its table of contents in the header, so `--list` accepts a file truncated to
  3% of its length. `backup.sh` decodes the whole archive to `/dev/null`
  instead — ~2s against 130 MB, and it does reject the truncated file.
- **`n_live_tup` is not a row count.** It is an estimate autovacuum maintains,
  and a freshly restored database has not been analysed, so it reads zero
  everywhere — a comparison built on it would pass by agreeing that both sides
  are empty. The drill counts exactly, via `query_to_xml`.

`deploy.sh` is backup-agnostic. It used to carry an `--exclude 'backups/'`
against its whole-tree `rsync --delete`; since 2026-09-16 it syncs only a
handful of named ops files and deletes nothing at that level, so neither the
default `/var/backups/vyoh` nor an overridden `VYOH_BACKUP_DIR` inside the
checkout is reachable by a deploy.

**Backup health is reported to healthchecks.io — installed and drilled
2026-09-30.** A timer that has quietly stopped firing looks identical to one
that is working, and a failed upload leaves the local archive looking like a
good night. So the unit's `ExecStopPost` runs `scripts/heartbeat.sh`. That sends
a success, or a failure carrying the run's last journal lines, which are
archive names, sizes and B2's errors. The `vyoh-backup` check alerts at once
on a failure, and also when nothing has arrived by 05:30 Brussels, 03:30 plus
two hours' grace. That is why an external service and not an `OnFailure=`
mail on the box: silence also covers the timer that never fired and the box
that is down. The ping key belongs to a healthchecks.io project of vyoh's own,
so engram's key cannot speak for this check, and it reaches curl on stdin,
since anyone holding it can report a false success. The script always exits
0; a missing key or an unreachable service just means no check-in, which
alerts. A private age key pasted in place of the recipient is refused by
`offsite.sh` before `age` can print it back into the journal, and redacted by
`heartbeat.sh` as a second line, since that key opens every off-box copy. It
was tested in a Debian 13 container against a fake of the ping endpoint: a
success, a failure and a timeout each carrying their result line and 30
journal lines, and a missing key and a bad slug each exiting 0. The checks in
[deploy/systemd/README.md](../../../deploy/systemd/README.md) stay for when
you are on the box. Dump freshness on `/status` is not needed for this.
Installed 2026-09-30: the check got its first check-in at 15:28 from a run
started by hand, once the updated unit was in place. The key file first held
a stray trailing space, which would have sent every check-in to a key that
does not exist; `awk -F= '{ print $1, length($2) }'` over the file, which
reveals only lengths, caught it. The alert was drilled the same hour through
the real script and key file. A failure sent for `vyoh-backup` brought a DOWN
email, and the success after it an UP email, both to the owner's inbox.

This also unblocks the parked destructive data arcs: match-cache tiers 1B/2/3
and the Tier-5 TTL eviction ([match-cache-storage.md](../lol/match-cache-storage.md))
are irreversible transforms whose trigger (DB size pressure) will fire on prod —
none of them should run without a verified restore.

### 7. Seed production from the dev database — added 2026-08-16

Production does not start empty. It starts as a restore of the dev database,
using the same `restore.sh --into` path the backups already depend on.

The reason is that most of what makes this site worth looking at cannot be
re-fetched from anywhere. Roughly 25,000 rows are manufactured by the poller
running over months, and no upstream will return them:

| Table | Rows (2026-08-15) | Why it cannot be re-fetched |
|---|---|---|
| `SteamPlaytimeSnapshot` | 12,705 | Steam returns a current total, not a history |
| `SteamAchievementRarityHistory` | 11,341 | Global rarity is a point-in-time read |
| `RankSnapshot` | 823 | Riot returns current LP, not the curve |
| `SteamPlaySession` | 47 | Derived from playtime deltas between polls |

Match data (6,038 rows plus its two caches) is a weaker case — re-fetchable in
principle, but only inside Riot's retention window and at a quota cost that
runs straight into the standing warning about backfills competing with live
traffic ([pre-launch-sweep.md](pre-launch-sweep.md)). A restore costs zero
upstream calls.

Launching empty would mean shipping the LP curve, the playtime trends and the
rarity history as blank surfaces on a site whose whole premise is an always-on
Wrapped. The data is the product here, not a cache in front of one.

Sequence, and the order matters — seeding before the stack is known-good just
gives you two variables at once:

1. `scripts/deploy.sh`, then confirm the empty stack serves.
2. Dump dev: `VYOH_COMPOSE_FILE=compose.yaml VYOH_BACKUP_DIR=~/dumps scripts/backup.sh`
   — both vars matter: the first would otherwise dump the *prod* stack, the
   second would write to `/var/backups/vyoh` and need root. On macOS the run
   ends with `mapfile: command not found` and a non-zero exit, because the
   retention pass at `backup.sh:93` uses a bash 4 builtin and `/bin/bash` is
   3.2. The archive is already finalised and verified by then, so the dump is
   good — but never chain it as `backup.sh && scp`, and note this is a laptop-only
   failure: the systemd timer runs on Debian with bash 5.
3. `scp` it to the box.
4. `docker compose -f compose.prod.yaml stop api` — `restore.sh` refuses while
   clients are connected, by design.
5. `scripts/restore.sh --into vyoh <dump>`
6. Start the api, verify, then `delete from "Session";`

Three things this depends on:

- **Naive timestamps line up.** All 51 `DateTime` columns are naive
  `timestamp` — zero `@db.Timestamptz` — and Prisma's pg adapter writes and
  reads them as UTC whatever the process `TZ` is. Dev and prod therefore read
  these columns identically and the restore needs no conversion. Only ad-hoc
  `node-pg` clients shift them, because those parse naive values as
  process-local.
- **Migration parity, and the pipeline sharpened this.** The dump carries
  `_prisma_migrations` and replaces prod's, so prod's schema history becomes
  dev's. That used to be soft: `deploy.sh` rsync'd the working tree and built
  it, so the box ran whatever you had and could not be *behind* the dump. Now
  it runs a pinned `sha-<7>`, and a dump taken from a dev database holding a
  migration that tag does not have leaves prod's history describing work the
  running code has never seen. So the order gains a step at the front: push the
  migrations, wait for the `images` job, deploy that tag, and only then dump
  dev. `/srv/vyoh/.image-tag` is what the box is running, which is the answer
  to check against. → [image-pipeline.md](image-pipeline.md)
- **The dev `Session` row.** Harmless — the cookie is scoped to `localhost` and
  is never sent to `vyoh.gg` — but it is stale state with no reason to exist on
  a fresh box.

This is not a substitute for the drill in § 6. Seeding proves a dev dump
restores; the drill proves that *prod's own nightly dumps* restore, which is
the thing actually reached for during an incident. Seeding does de-risk it
substantially, and it happens first.

Anything in the seeded roster that should not be public comes out through the
accounts arc's purge rather than by hand ([accounts-admin.md](accounts-admin.md)).

### 8. Trim the api image — added 2026-08-20

**Complete 2026-08-20: 1.77 GB → 1.14 GB**, in two commits. Chunk A pruned
`onnxruntime-node` from 259 MB to 20 MB; chunk B removed the build and test
toolchain, taking the container's executable surface from thirteen binaries to
one. Chunk C (`pnpm deploy --prod`) is deliberately not done — reasoning at the
end of this section.

**Why the image is 1.77 GB at all**, since the inventory alone doesn't explain
it: the runtime stage does one unpruned `COPY /repo/node_modules`, so it ships a
*development* install. That is the root cause; everything else multiplies it.
The api's own dependencies are unusually heavy because it does image work —
`sharp` (+18 MB libvips), `@resvg/resvg-js`, `satori`, `node-vibrant`,
`smartcrop-sharp`, `onnxruntime-node` — and every native module bundles
prebuilds for every platform it supports rather than the one it runs on, which
is ~380 MB of platform binaries. On top of that sits transitive weight nobody
chose (traced with `pnpm why`, 2026-08-20): `class-validator` →
**`libphonenumber-js` 13 MB, in `dependencies`**, for a validator this project
never calls; `@prisma/config` → `effect` 33 MB; the `prisma` CLI →
`@prisma/studio-core` 43 MB + `@prisma/dev` 19 MB + `pglite` 24 MB. Plus
duplicate resolutions nobody decided — `typescript` 6.0.3 *and* 5.9.3 (47 MB),
`rxjs` 7.8.1 *and* 7.8.2 (24 MB). Roughly half the layer is packaging rather
than payload.

**Chunk A — prune onnxruntime's foreign prebuilds.** Windows DLLs and macOS
dylibs were 203 MB of the package's 259, for a 1.3 MB face-detection model.
Two things about the implementation are load-bearing:

- **It prunes in the build stage (`deps` since 2026-10-17), not the runtime stage.** The obvious place is
  beside the runtime `COPY node_modules`, and a `rm -rf` there deletes the files
  while leaving them in the layer they arrived in — the image measures the same
  and the work reads as done. Deleting before the COPY is what makes them
  absent.
- **It keys off `TARGETARCH`** rather than hardcoding an arch, because the dev
  box is arm64 and the VPS is likely x64, and a wrong guess fails on the first
  Steam artwork request rather than at build time. An unhandled arch, a missing
  `napi-*` directory, or a missing target arch is a hard build error — silently
  keeping nothing would ship a broken image.

Verified 2026-08-20 rather than assumed. The same inference probe run against
the pre-change and post-change images returned **byte-identical output** —
session opens on the real model, `scores`/`boxes` outputs, all four rotations
execute. And the trimmed image's real entrypoint applied **all 67 migrations,
0 unfinished, 29 tables** against a throwaway database, so `migrate deploy` is
unaffected.

**Chunk B shipped 2026-08-20: 1.43 GB → 1.14 GB, and 13 executables → 1.**

**The justification is the executable surface, not the disk, and that only
became clear after reading `deploy.sh`.** Images were built on the VPS at the
time — no registry, `rsync` sent source — so trimming saved neither bandwidth
nor download, and the disk argument was thin either way. (Both halves have since
moved: images are built in CI and pulled, and the box has 256 GB. Neither touches
the conclusion below, which was never about bytes.) What it does fix is that
`node_modules/.bin` held `biome conc concurrently nest playwright prisma spack
swc swcx tsc tsserver tsx vitest`, all invokable in a container serving public
traffic. A language server and a browser launcher in a production runtime is a
finding on its own terms, in the same class as
[api-exposure-audit.md](api-exposure-audit.md), and it is the reason to do this.
The megabytes are a side effect. Anyone re-reading this to justify more
size work should start from that.

Implemented as two mechanisms with deliberately different guarantees. The `.bin`
sweep is an **allowlist** — everything but `prisma` is deleted and the build
asserts the result — so a dependency added next year cannot reintroduce an
executable regardless of what the package list says. The package list is
opportunistic removal of the code behind those binaries; a name that vanishes
upstream is harmless, and drift shows up as image size rather than as a broken
container.

**Three findings, each of which cost a cycle:**

- **`@prisma/studio-core` (43 MB) and `@prisma/dev` (19 MB) cannot be removed.**
  The CLI requires both *eagerly*, even for `migrate deploy` — hiding them fails
  with `Cannot find module '@prisma/studio-core/data/bff'` and
  `'@prisma/dev/internal/state'`. So Prisma Studio's data layer ships to
  production for as long as the api container is the thing that runs migrations.
  The only escape is moving migrations out of it (a one-shot container, or
  `deploy.sh` over ssh), which is a bigger decision than this chunk. `pglite`
  (24 MB) *is* removable; `effect` (33 MB) is not, being reached through
  `@prisma/config` when it reads `prisma.config.ts`.
- **pnpm writes `.bin` entries as ~900-byte shim scripts, not symlinks.** The
  first implementation deleted packages and then swept dangling links with
  `find -xtype l`, which matched nothing — every shim survived, looking
  perfectly runnable while its package was gone. The assert caught it. Sweep by
  name here, not by brokenness.
- **`find -name '@scope/pkg@*'` silently matches nothing in the pnpm store**,
  because the store uses `+` as the scope separator (`@biomejs+biome@1.9.4`) and
  `-name` cannot match a `/` in a basename. An early probe "passed" while
  testing only the ten unscoped candidates. Any future store surgery should
  spell scoped names with `+`.

Also settled: `typescript`, `esbuild` and `tsx` are **not** needed to load
`prisma.config.ts`. `@prisma/config` handles the TS config itself.

**Verified against the built image, not a simulation** — four gates, all green:
`migrate deploy` applied 67 migrations to a throwaway database; the Nest module
graph resolved; onnx inference ran; and the real entrypoint booted to
`/health` 200 in ~14s. That last one earned its place — the module graph
resolving is *not* the same as the server starting, and only the boot gate
exercises `main.ts`'s env validation.

No smoke script was committed, because `deploy.sh` already smoke-checks the
endpoints over ssh and exits non-zero, which is the durable net for exactly this
failure mode. If a dependency change ever warrants re-running the gates by hand,
the shape is: a scratch database, dummy values for the six vars `main.ts`
requires, and `docker run` against the built image.

**Why not restructure onto `pnpm deploy --prod` instead** (the "proper" fix).
The Dockerfile gives two reasons and only one holds. The generated Prisma client
really does live in the pnpm virtual store — verified on disk at
`node_modules/.pnpm/@prisma+client@7.9.0_…/node_modules/.prisma` — and
`pnpm deploy` re-materialises from the content-addressable store, so it would
ship a pristine client with no generated output. But that is a consequence of
`generator client { provider = "prisma-client-js" }` having no `output` path;
Prisma 7's `prisma-client` generator requires one and emits into the source
tree, at which point the client is an ordinary build artifact. The installed
`prisma@7.9.0` build references `"prisma-client"`, and only **4 files** import
`@prisma/client`, so the churn is small. The Dockerfile's second reason — the
prisma CLI is a devDependency needed for `migrate deploy` — is a
misclassification rather than a constraint: something the runtime needs at every
start belongs in `dependencies`, and `--prod` would then keep it. It is there
since 2027-01-01, and the `Dockerfile` in the root installs with `--prod`.

Still not the first move. A is 240 MB for one build-stage `RUN`; C is a
generator migration whose real unknown is what an ESM-first client does to the
SWC build and to `@vyoh/shared` being consumed as raw `.ts`. The honest ordering
is A, then B, then re-ask whether 1.2 GB is worth a migration — and the better
reason to skip C is that ratio, not the one currently written in the Dockerfile.

**Not urgent either way:** 160 GB disk, and layer caching means only changed
layers move on a deploy.

### 9. Box bootstrap — added 2026-09-17

Step 0 names a destination — Docker, nginx, certbot — and not the route. This is
the route.

netcup splits its panels and they take different credentials: **CCP**
(`customercontrolpanel.de`) holds products, invoices and DNS, **SCP**
(`servercontrolpanel.de`) holds the server itself — console, network, rescue
system, firewall. The SCP login arrives in its own provisioning mail. The VPS
1000 G12 ships with Debian 13 already installed, so image installation is not
part of this.

Two recovery paths exist before anything below can lock you out, both in SCP:
the noVNC **Console**, which survives any sshd or firewall mistake, and the
**Rescue system**, which boots a live image with the disk mounted. Root's
password keeps working on the console after `PasswordAuthentication no`, because
that setting belongs to sshd alone.

#### The bootstrap

As root, after `ssh-copy-id root@<ip>`:

```sh
adduser --disabled-password --gecos "" deploy
mkdir -p /home/deploy/.ssh && cp ~/.ssh/authorized_keys /home/deploy/.ssh/
chown -R deploy:deploy /home/deploy/.ssh && chmod 700 /home/deploy/.ssh

apt update && apt install -y sudo ca-certificates curl gnupg nginx certbot python3-certbot-nginx rsync
usermod -aG sudo deploy

install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
  https://download.docker.com/linux/debian $(. /etc/os-release && echo $VERSION_CODENAME) stable" \
  > /etc/apt/sources.list.d/docker.list
apt update && apt install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
usermod -aG docker deploy

mkdir -p /srv/vyoh && chown deploy:deploy /srv/vyoh
timedatectl set-timezone Europe/Brussels
passwd deploy
```

Four of those lines are load-bearing for reasons not visible in them:

- **`usermod -aG docker deploy`** is what lets `deploy.sh` run `docker compose`
  over ssh without `sudo`; without it every remote command in the script fails
  on permissions.
- **`chown deploy:deploy /srv/vyoh`** is what lets the same script rsync into it.
- **`timedatectl set-timezone`** is for the host, not the containers — those take
  `TZ` from compose. It covers journal timestamps; backup filenames are UTC by
  construction and the backup timer names its own zone, so neither leans on it. The
  seeding precondition in [§ 7](#7-seed-production-from-the-dev-database--added-2026-08-16)
  is about the container zone, which compose already sets.
- **`passwd deploy`** is required *because of* `--disabled-password`. sudo
  authenticates the invoking user against their own password and a locked
  account has none, so skipping this leaves the first `sudo` in step 4 with no
  way to succeed while root ssh is already off — a console trip to fix. It does
  not reopen password ssh; that is sshd's setting and stays `no`.

`adduser --disabled-password` prints `usermod: no changes` on Debian 13. It is
cosmetic: adduser applies the flag through usermod, which finds nothing to change
on an account that never had a password. `id deploy` is the check.

#### SSH hardening, and the drop-in that outranks it

```sh
sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin no/; s/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sshd -T | grep -Ei 'permitrootlogin|passwordauthentication'
```

**The second line is the one that matters.** `/etc/ssh/sshd_config.d/` is
`Include`d at the top of the main file and sshd is first-match-wins, so a
cloud-init drop-in carrying `PasswordAuthentication yes` silently beats the edit
above. `sshd -T` prints the resolved config, which is the only honest answer.
Verify `ssh deploy@<ip>` and `sudo -n true` from a second terminal before
closing the root session.

#### The netcup firewall

SCP carries a firewall, and it is the better layer here for two reasons:
**Docker writes iptables rules that are evaluated ahead of ufw's**, so a
published container port stays reachable through a ufw deny, and a lockout is
recoverable from a browser tab rather than from the console.

Its model is not per-server rules. Rules live in **Firewall Policies** —
account-level objects attached to a server as an ordered list, flattened top to
bottom, first match winning. Two netcup defaults ship attached: outgoing SMTP
dropped, ICMP allowed both ways. A third, **`Implicit Rules → Accept all
incoming`**, is appended by the system and is therefore the effective policy
until something above it says otherwise. A fresh box with the firewall toggled
*on* is still fully open inbound.

The policy this box runs, attached **below** both netcup defaults so ICMP still
matches first:

| # | Action | Direction | Protocol | Src port | Dst port |
|---|---|---|---|---|---|
| 1 | ACCEPT | INCOMING | TCP | `*` | 22 |
| 2 | ACCEPT | INCOMING | TCP | `*` | 80 |
| 3 | ACCEPT | INCOMING | TCP | `*` | 443 |
| 4 | ACCEPT | INCOMING | TCP | `*` | 53 |
| 5 | DROP | INCOMING | TCP | `*` | `*` |
| 6 | ACCEPT | INCOMING | UDP | 123 | `*` |
| 7 | ACCEPT | INCOMING | UDP | `*` | 53 |
| 8 | DROP | INCOMING | UDP | `*` | `*` |

Rules 4 and 7 are for the wildcard certificate of the projects under
`*.vyoh.gg`, added on 2026-12-25. Let's Encrypt checks it through DNS, and
certbot answers that check itself, on port 53. Nothing else listens there, and
certbot only does for a few seconds during a renewal. This site has its own
certificate and does not need them. The `infra` repo has the rest.

Four more things that encodes:

- **The protocol dropdown has no ANY** — TCP, UDP, ICMP, ICMPv6 only — so
  default-deny costs two rules rather than one. Other IP protocols (GRE, ESP,
  SCTP) still reach the implicit accept and cannot be closed from this UI.
  Accepted: nothing on the box speaks them.
- **No ICMP or ICMPv6 DROP.** Dropping ICMPv6 takes Neighbour Discovery and Path
  MTU Discovery with it, which removes IPv6 entirely.
- **The outgoing side stays untouched.** `steam-user` reaches Steam CMs on a
  rotating 27015-27050 range (§ Steam network protocol) and that failure is a
  silent timeout rather than an error.
- **Saving spans two screens.** `Apply` in the Edit Policies dialog only stages
  the attachment; the Firewall tab's own `Save` pushes it. A policy that looks
  attached but was never saved leaves the box open, and the tell is a fast
  `Connection refused` on a closed port where a live DROP gives a timeout.

**It is stateful for TCP only.** Verified 2026-09-17: with the TCP drop live, an
outbound HTTPS request from the box still answers 200, so return traffic is not
caught by it. That was the one finding that could have forced ufw and an
`established,related` rule instead.

**UDP is stateless**, as the policy editor itself warns: a reply needs an ACCEPT
rule of its own, matched on its source port. Rule 6 is there for time servers.
Without it no NTP reply arrived, and by 2026-12-24 the clock was 26 seconds
behind, with nothing reporting it. `timedatectl show -p NTPSynchronized` is the
check. DNS works without a rule because the box asks netcup's own resolvers;
public ones such as 1.1.1.1 get no reply through over UDP.

#### IPv6

netcup configures a global v6 address and a `fe80::1` default route on the image,
and the box reaches the v6 internet without intervention, so publishing AAAA
records is safe — both vhosts already carry `listen [::]:80`.

What is *not* verifiable from the laptop is inbound v6, when the laptop's own
connection is v4-only: an immediate "couldn't connect" there is the local stack
declining to route, not the box declining the packet. The certbot staging dry run
in step 4 answers it properly, because Let's Encrypt validates from a network
that does have IPv6.

**Inbound v6 is confirmed reachable, and the proof was an accident.** The first
issuance succeeded while the A records still pointed at netcup's gateway address
rather than the server — `159.195.24.1` instead of `159.195.25.131`, two
adjacent fields on the SCP network page. Let's Encrypt prefers IPv6 when an AAAA
is published, so the HTTP-01 challenge reached the right box over v6 and issued
a certificate for all three names while a browser over v4 was still timing out.
The firewall's TCP ACCEPT rules therefore cover both address families, which the
policy editor gives no way to state and no way to read back.

The trap worth naming: **a wrong A record and a right AAAA record produce a
working certificate and an unreachable site.** Neither `certbot certificates`
nor the deploy smoke says anything about it, because the smoke hits loopback.
`dig +short vyoh.gg` against the address in SCP is the check, and it belongs in
step 1 rather than after the deploy.

---

## Static asset serving

Superseded by [Phase 4 runtime image proxy](../lol/lol-image-pipeline.md#phase-4--runtime-image-proxy-planned-multi-stream).
The bundled `apps/web/public/lol/**` set, the per-option Nginx/Vercel/Fly
`location /lol/` deploy notes, the CSP `img-src` forward-look against
wsrv.nl + CDragon + DDragon, and the `refresh-lol-assets.yml` CI workflow
all become obsolete the moment Phase 4 Chunk 3 lands and deletes the
bundled set. Pre-launch hosting work should treat the `/img/*` proxy as
the only static-image story; the CSP `img-src` reduces to `'self' data:`
once vendor URLs no longer appear in the browser.

---

## Multi-site target shape (single VPS, N projects)

Option C above only describes vyoh.gg on its own box, and the box was always
meant to carry more than one project.

**The machine-level conventions moved out of this note on 2026-09-17, to the
`shared-vps` skill in `~/.claude/skills/`.** They describe a machine rather than
a tenant, and living inside one tenant's repo meant no other project could reach
them — and that they would be archived along with this note one day. The skill
holds the topology, the per-component conventions (host-installed nginx, loopback
binds, one Postgres cluster with a role per project, CI-built images, per-project
backup units), the add-a-tenant sequence, and the commands that interrogate the
box's live state rather than trusting a written list of ports.

What stays here is vyoh-specific: the sizing and cost reasoning below, which is
an argument about *this* tenant's footprint, and everything above about the
launch itself. What has to be settled before a second tenant arrives — the
Postgres divergence, resource limits, and the unprefixed nginx zone names — is
tracked in [post-launch-ops.md](post-launch-ops.md#before-the-second-tenant).

### Sizing implications

**Bought 2026-09-16: a netcup VPS 1000 G12** — 4 vCPU / 8 GB / 256 GB
NVMe, Nuremberg, x86, hourly billing. It replaces the CX43 this section
decided on 2026-09-10, for two independent reasons: Hetzner has had every
CX and CAX plan unavailable since early September with no restock date,
and the 16 GB argument below stopped applying the moment image builds
moved off the box.

**8 GB is valid *because* builds are off-box, and only because of that.**
[image-pipeline.md](image-pipeline.md) moves both image builds to a
GitHub runner and leaves the box pulling. Every bullet under "Why 16 GB"
below still holds except the deploy one — and that one was carrying the
decision by itself. Steady state is 1–1.5 GB; the multi-GB spike the
tier was bought for no longer happens here. **Do not reintroduce an
on-box build under this sizing.** `compose.prod.yaml` keeps its `build:`
blocks as the manual escape hatch for a GHCR outage, and reaching for
one means accepting that spike on 8 GB deliberately and once, not as the
deploy path.

What was actually traded away is multi-tenant headroom, not vyoh's own:
16 GB covered vyoh plus two or three long-lived Node tenants, 8 GB covers
vyoh plus roughly one. netcup bills hourly, which makes a bigger box cheap
to try before committing to it; whether the G-series resizes in place,
rather than needing a migration, is unchecked. Disk went the other way — 256 GB
against CX43's 160 — which absorbs the 2 GB Nginx cache ceiling and a
multi-project Postgres data dir with more room than the plan it replaced.
The 4 vCPU is the real reduction, and it lands on the half of the
workload that just left the box: a pull-and-restart needs almost none of
it.

The Hetzner tier and price table below stays as the record of why the
switch happened, not as a live recommendation.

Hetzner raised prices on 15 June 2026 (new orders and rescales; existing
instances keep their old price). The rise was uneven: CX and CAX went up
~30 %, CPX and CCX 2.2–2.75×. Monthly, EUR ex-VAT, plus ~€0.50 for the
IPv4 address:

| Plan  | Arch          | vCPU / RAM / Disk    | Now   | Was   |
|-------|---------------|----------------------|-------|-------|
| CX33  | x86 shared    | 4 / 8 GB / 80 GB     | 8.49  | 6.49  |
| CAX21 | ARM shared    | 4 / 8 GB / 80 GB     | 10.49 | 7.99  |
| CX43  | x86 shared    | 8 / 16 GB / 160 GB   | 15.99 | 11.99 |
| CAX31 | ARM shared    | 8 / 16 GB / 160 GB   | 20.99 | 15.99 |
| CPX32 | x86 AMD shared| 4 / 8 GB / 160 GB    | 35.49 | 13.99 |
| CCX23 | x86 dedicated | 4 / 16 GB / 160 GB   | 85.99 | 31.49 |

CX and CAX are EU-only (Falkenstein, Nuremberg, Helsinki), which is
where the box belongs anyway.

Why the Hetzner spec asked for 16 GB (superseded, kept for the reasoning):

- vyoh.gg alone is three containers: the api sits in the 200–400 MB RSS
  range with bursty Sharp allocation on top once the Phase 4 image proxy
  lands, the web SSR process is a few hundred MB more, and Postgres
  wants ~500 MB–1 GB depending on `shared_buffers` and the LP history
  table. Call it 1–1.5 GB steady state.
- **Deploys build on the box** (see `deploy.sh` above). A `pnpm install`
  plus the Vite SSR build peaks at several GB while the running stack
  keeps serving. On 8 GB that is swap or an OOM kill on every deploy once
  a second Node-plus-Postgres tenant is resident; on 16 GB it is a
  non-event. **This is the bullet that no longer applies, and it was the
  load-bearing one** — builds moved to a GitHub runner, and the whole 8 GB
  decision rests on their staying there.
  → [image-pipeline.md](image-pipeline.md)
- Static portfolio sites cost nothing beyond Nginx, so the number that
  drives sizing is *long-lived Node processes*, not sites. 16 GB covers
  vyoh plus two or three of those with the Nginx `proxy_cache` working
  set still in page cache.
- 160 GB disk absorbs the 2 GB Nginx cache ceiling plus a multi-project
  Postgres data dir for the foreseeable future.

Why CX43 over CAX31, while both were still available: identical specs,
€5/mo cheaper, and x86 removes the
residual risk on native dependencies (sharp, Prisma engines,
onnxruntime-node). Either arch builds cleanly — the dev box is arm64 and
the api Dockerfile keys its prebuilt-runtime pruning off `TARGETARCH` —
so the fallback costs nothing but the €5. The catch is stock: CX plans
have recurring shortages and hetzner.com intermittently lists
Cost-Optimized as unavailable. Check all three EU locations before
falling back; don't wait on stock.

Why not CPX or CCX: they took the 2.5× rise and buy dedicated or newer
shared cores that a few SSR sites never saturate.

### Cross-references

- The Phase 4 runtime image proxy ([lol-image-pipeline.md §Phase 4](../lol/lol-image-pipeline.md#phase-4--runtime-image-proxy-planned-multi-stream))
  is the single largest change to this shape vs the original Option C
  draft. It adds the `/img/*` Nginx `proxy_cache` layer — written in
  [`vyoh-cache.conf`](../../../deploy/nginx/vyoh-cache.conf) (2 GB ceiling,
  7-day inactive, `proxy_cache_lock` so a miss does not stampede sharp)
  plus the `location /img/` block in the api vhost — and removes the
  bundled `/lol/**` static-asset block in §Static asset serving above.
  The bundled-asset Nginx `location /lol/` config in that section
  becomes obsolete the moment Phase 4 Chunk 3 lands; keep the section
  as historical context until then.
- The Steam outbound TCP block (§Steam network protocol above) applies
  unchanged in the multi-site layout — egress-allow-all stays the
  simplest correct policy.
- Owner auth ([owner-auth.md](owner-auth.md)) gates the same set of
  POST endpoints regardless of how many sites share the box.
