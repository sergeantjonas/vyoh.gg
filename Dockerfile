# check=skip=InvalidDefaultArgInFrom
#
# One image for the page server and the api, which the platform starts twice.
# `pnpm platform verify build` builds it, and passes the version of Node and the
# commit. The two images that are live now have a Dockerfile of their own in `apps/`.
# What is not explained here is explained there.

ARG NODE_VERSION
FROM node:${NODE_VERSION}-bookworm-slim AS tools

# Prisma looks for openssl to pick its engine.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# The base image already is the Node that package.json names, so pnpm must not
# fetch it again, and must not reinstall when a script runs.
ENV CI=1 \
    pnpm_config_runtime=false \
    pnpm_config_verify_deps_before_run=false
COPY package.json ./
RUN npm install --global --no-fund --no-update-notifier \
    "$(node -p "require('./package.json').packageManager.split('+')[0]")"

# pnpm compares the lockfile with every package of the workspace, also with those
# that it does not install.
COPY pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY tools/champion-assets/package.json tools/champion-assets/
COPY tools/perf-probe/package.json tools/perf-probe/
# The install generates Prisma's client from it.
COPY apps/api/prisma/schema.prisma apps/api/prisma/
COPY apps/api/prisma.config.ts apps/api/

# ---------------------------------------------------------------------------

# What runs live, for both programs.
FROM tools AS libraries

RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm install --prod --frozen-lockfile --store-dir /pnpm-store \
      --filter @vyoh/api... --filter @vyoh/web...

# The model for faces needs the runtime of one processor, and its library brings
# those of every system, 203 of its 259 MB. Keeping the wrong one only fails at the
# first picture, so an unknown processor ends the build.
ARG TARGETARCH
RUN set -eu; \
    case "${TARGETARCH}" in \
      amd64) keep=x64 ;; \
      arm64) keep=arm64 ;; \
      *) echo "no runtime for faces on '${TARGETARCH}'" >&2; exit 1 ;; \
    esac; \
    found=0; \
    for napi in node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v*; do \
      test -d "${napi}/linux/${keep}" || continue; \
      found=1; \
      find "${napi}" -mindepth 1 -maxdepth 1 ! -name linux -exec rm -rf {} +; \
      find "${napi}/linux" -mindepth 1 -maxdepth 1 ! -name "${keep}" -exec rm -rf {} +; \
    done; \
    test "${found}" = 1

# Build tools that TanStack Start and Prisma name as their libraries, and that
# neither program loads. A name that is gone one day does no harm here.
RUN set -eu; \
    for pkg in esbuild '@esbuild+*' rolldown '@rolldown+*' tsx prettier \
               '@electric-sql+pglite' 'lightningcss*'; do \
      find node_modules/.pnpm -maxdepth 1 -type d -name "${pkg}@*" -exec rm -rf {} +; \
    done; \
    find apps/*/node_modules/.bin -maxdepth 1 ! -type d ! -name prisma -delete

# ---------------------------------------------------------------------------

FROM tools AS built

RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store \
      --filter @vyoh/api... --filter @vyoh/web...
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @vyoh/api build
COPY apps/web apps/web

# For a trial on the laptop, which has other addresses. Empty means the live ones.
ARG VITE_API_URL
ARG VITE_SITE_URL
ARG VITE_SENTRY_DSN
ARG COMMIT
ENV VITE_API_URL=${VITE_API_URL} \
    VITE_SITE_URL=${VITE_SITE_URL} \
    VITE_SENTRY_DSN=${VITE_SENTRY_DSN} \
    COMMIT=${COMMIT}
# A page above its size limit ends the build.
RUN pnpm --filter @vyoh/web build && pnpm --filter @vyoh/web size

# ---------------------------------------------------------------------------

FROM node:${NODE_VERSION}-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl libjemalloc2 \
    && rm -rf /var/lib/apt/lists/*

# For the api, which converts pictures: glibc keeps the memory of every burst, and
# jemalloc gives it back after a second. The project file cannot give a variable to
# one container, so the page server has it too.
ENV LD_PRELOAD=libjemalloc.so.2 \
    MALLOC_CONF=background_thread:true,narenas:4,dirty_decay_ms:1000,muzzy_decay_ms:0
# A library that cannot be loaded is only a warning, and a wrong option too.
RUN MALLOC_CONF="abort_conf:true,${MALLOC_CONF}" grep -q jemalloc /proc/self/maps

# Pictures can fill four threads, and the rest stay free for DNS. The zone is the
# owner's, because the dates are. `api` is the name of the other container.
ENV NODE_ENV=production \
    TZ=Europe/Brussels \
    UV_THREADPOOL_SIZE=8 \
    PORT=3000 \
    API_INTERNAL_URL=http://api:3000
WORKDIR /app

# The files stay root's, so neither program can change its own code.
COPY --from=libraries /app/ ./
COPY src/server src/server
# Run as TypeScript by Node, from outside `node_modules`, where it refuses to.
COPY packages/shared packages/shared
COPY --from=built /app/apps/api/dist apps/api/dist
COPY apps/api/prisma apps/api/prisma
COPY --from=built /app/apps/web/dist apps/web/dist
COPY apps/web/server apps/web/server
# Only for Sentry, which shows the lines around an error of the page server.
COPY apps/web/src apps/web/src

USER node
EXPOSE 3000

# Last, so a new commit rebuilds nothing above.
ARG COMMIT
ENV COMMIT=${COMMIT}

CMD ["node", "apps/web/server/index.ts"]
