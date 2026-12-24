# Nginx configuration

Host-installed Nginx is the only ingress on the VPS. Both containers bind
`127.0.0.1` and are unreachable from outside the box, so everything below is
about getting requests from :443 to a loopback port.

Layout follows the shared-box convention — one file per project in
`sites-available/`, symlinked into `sites-enabled/`, with every `http`-context
name project-prefixed because `conf.d/` is one global namespace. The machine-level
conventions live in the `shared-vps` skill rather than in this repo; the
vyoh-specific reasoning is in
[hosting.md](../../docs/working-notes/ops/hosting.md#multi-site-target-shape-single-vps-n-projects).

```
deploy/nginx/vyoh-cache.conf   → /etc/nginx/conf.d/vyoh-cache.conf
deploy/nginx/vyoh.gg.conf      → /etc/nginx/sites-available/vyoh.gg.conf
deploy/nginx/api.vyoh.gg.conf  → /etc/nginx/sites-available/api.vyoh.gg.conf
```

`vyoh-cache.conf` is separate because `proxy_cache_path` is an `http`-context
directive and cannot live inside a `server` block.

## Install

`http2 on;` needs nginx 1.25.1 or later; an older one refuses the file.

These files reach the box in `deploy.sh`'s rsync, so on a box that has never
been deployed to they are not there yet. Send them up first, from the repo root
on the laptop:

```sh
rsync -az deploy/ vyoh:/srv/vyoh/deploy/
```

Then, on the box:

```sh
# nginx's mkdir() for a proxy_cache_path goes one level deep, so an absent
# /var/cache/nginx fails `nginx -t` with ENOENT before it reads a single vhost.
# Workers write the cache, hence the ownership.
sudo mkdir -p /var/cache/nginx/vyoh-img
sudo chown -R www-data:www-data /var/cache/nginx

sudo cp /srv/vyoh/deploy/nginx/vyoh-cache.conf /etc/nginx/conf.d/
sudo cp /srv/vyoh/deploy/nginx/vyoh.gg.conf /srv/vyoh/deploy/nginx/api.vyoh.gg.conf /etc/nginx/sites-available/
sudo ln -sf /etc/nginx/sites-available/vyoh.gg.conf /etc/nginx/sites-enabled/
sudo ln -sf /etc/nginx/sites-available/api.vyoh.gg.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

## TLS

**These files are plain HTTP on purpose.** A config that references
`/etc/letsencrypt/live/vyoh.gg/fullchain.pem` before the certificate exists
makes `nginx -t` fail and `systemctl reload` refuse, which is a bad state to
discover during a first deploy. Install them as-is, point DNS at the box, then:

```sh
sudo certbot --nginx -d vyoh.gg -d www.vyoh.gg -d api.vyoh.gg
```

Certbot rewrites both files in place: it adds the `listen 443 ssl` blocks, the
`ssl_certificate` lines, and a permanent redirect from :80. Renewal runs from
the bundled `certbot.timer`; no cron entry is needed.

After that, `X-Forwarded-Proto` starts arriving as `https`, which is what the
web tier builds its request URLs from (`requestOrigin` in
[node-adapter.ts](../../apps/web/server/node-adapter.ts)).

## Why `vyoh.gg` is a proxy and not a static root

It used to be a static root, and hosting.md still describes that shape for
genuinely static sites on the same box. It stopped applying to vyoh.gg when the
TanStack Start migration landed: the document is rendered per request by a Node
process, so there is no directory of HTML to serve. `dist/client` lives inside
the web image and is served by the same process — see the "deliberately absent"
note in [node-adapter.ts](../../apps/web/server/node-adapter.ts) for the split
of responsibilities between it and Nginx.
