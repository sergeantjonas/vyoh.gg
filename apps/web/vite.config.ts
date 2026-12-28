import { execSync } from 'node:child_process';
import path from 'node:path';
import babel from '@rolldown/plugin-babel';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { Features, transform as transformCss } from 'lightningcss';
import { visualizer } from 'rollup-plugin-visualizer';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const enableVisualizer = process.env.ANALYZE === '1';

// Dev-only: flatten native CSS nesting in served CSS.
//
// Tailwind v4 emits ~426 nested `&`/@supports blocks; Chrome's DevTools Styles
// pane goes pathological rendering that many nested rules and spins forever
// whenever any element is inspected (Firefox/Safari inspectors normalise the
// nesting internally and are unaffected). The prod build already lowers nesting
// to ~63 via `build.target` (baseline-widely-available predates native CSS
// nesting, so the bundler de-nests). This applies the same de-nesting to the dev
// pipeline so Chrome DevTools is usable in dev too.
//
// `apply: "serve"` → prod output is untouched (it already de-nests).
//
// `include: Features.Nesting` with no `targets` is what keeps this surgical:
// nesting is the only feature lowered, so oklch / color-mix / relative-color /
// @property survive exactly as authored and dev visuals are unchanged. Naming
// the feature beats the older approach of picking a `target` old enough to
// predate native nesting, which lowered colour syntax too if the target ever
// slipped. Lightning CSS still renormalises equivalent values (`oklch(0.8 …)` →
// `oklch(80% …)`); that is serialisation, not a different colour.
function devFlattenCssNesting(): Plugin {
  return {
    name: 'vyoh:dev-flatten-css-nesting',
    apply: 'serve',
    transform(code, id) {
      // Only raw CSS modules, and only when there's nesting to flatten. Skip
      // the JS-wrapped form (post css-post) and any non-CSS module.
      if (!/\.css(\?|$)/.test(id)) return null;
      if (/^\s*(import|export)\s/.test(code) || !code.includes('&')) return null;
      try {
        const result = transformCss({
          filename: id,
          code: Buffer.from(code),
          include: Features.Nesting,
          sourceMap: true,
        });
        return {
          code: result.code.toString(),
          map: result.map ? result.map.toString() : null,
        };
      } catch (error) {
        // Never break the dev CSS pipeline over a DevTools ergonomics tweak —
        // but say so, because failing silently here just resurrects the
        // DevTools hang with no indication of why.
        this.warn(`dev CSS de-nesting skipped for ${id}: ${error}`);
        return null;
      }
    },
  };
}

// Two chart libraries bring d3: `@visx/vendor` with exact versions, and
// `victory-vendor` under recharts with the newest. After every patch of d3 the
// page would hold it twice, 15 kB with gzip in the recharts chunk. So recharts
// gets the d3 of visx, which is inside the range that it asks for.
//
// Only in what goes to the browser. On the server recharts stays outside the
// bundle, and draws nothing there because every chart waits for its size.
const SHARED_D3 = /^d3-(array|interpolate|scale|shape|time)$/;

function shareD3(): Plugin {
  let visx: string | undefined;
  return {
    name: 'vyoh:share-d3',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!SHARED_D3.test(source) || !importer?.includes('/victory-vendor/')) return null;
      if (visx === undefined) {
        const scale = await this.resolve('@visx/scale');
        visx = (await this.resolve('@visx/vendor/d3-scale', scale?.id))?.id;
        if (visx === undefined) this.error('the d3 of @visx/vendor was not found');
      }
      return this.resolve(source, visx, { skipSelf: true });
    },
  };
}

const buildCommit = (() => {
  // Docker builds have no repository to ask: `.git` is in .dockerignore, and
  // shipping it would be a large layer to buy one string. deploy.sh passes the
  // SHA it is deploying instead.
  if (process.env.BUILD_COMMIT) return process.env.BUILD_COMMIT;
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
})();
const buildTime = new Date().toISOString();

// Gated on the token so the plugin is inert everywhere except the image build
// that CI runs on a push to `main`. A local `pnpm build`, a PR check and a
// contributor's clone all have no token and must not fail for it. The token is
// the one value in this pipeline that is a repository *secret* rather than a
// public variable, and it reaches the Docker build through a BuildKit secret
// mount — never an ARG, which would write it into the image history of a
// public package.
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN;
const sentryOrg = process.env.SENTRY_ORG;
const sentryProject = process.env.SENTRY_PROJECT ?? 'vyohgg-web';
// Honoured if something in the environment sets it, but deliberately not
// plumbed through the Dockerfile or CI. A DSN host of `ingest.de.sentry.io`
// says where a project's *data* lands, not where its API lives — Sentry's
// control plane is `sentry.io` for every org — so the regional URL this once
// carried was answering a question nobody had asked.
//
// Passing it through the image was worse than useless. `ARG SENTRY_URL` puts
// the variable in the RUN environment even when the build arg is empty, and
// the plugin reads the variable itself, where `""` is not "unset". A `${VAR:+…}`
// guard on the command does not help, because the ARG has already exported it.
//
// `||` rather than `??` for the same empty-string reason.
const sentryUrl = process.env.SENTRY_URL || undefined;
// `telemetry: false` below stops the reports of the plugin. The uploader that it
// runs sends its own to Sentry's makers, and that option does not reach it.
process.env.SENTRY_CLI_NO_TELEMETRY = '1';

export default defineConfig({
  define: {
    __BUILD_TIME__: JSON.stringify(buildTime),
    __BUILD_COMMIT__: JSON.stringify(buildCommit),
    // Tree-shake flags the Sentry SDK reads at build time. Tracing is not
    // configured (see src/instrument.ts), so its whole span/propagation stack
    // is dead weight in the bundle unless it is compiled out here.
    __SENTRY_DEBUG__: 'false',
    __SENTRY_TRACING__: 'false',
  },
  plugins: [
    // Must precede @vitejs/plugin-react: tanstackStart injects the route/server
    // transforms that the react plugin (and the React Compiler babel pass after
    // it) then compile. It subsumes the old TanStackRouterVite entry — the
    // route-tree generation and code splitting come with it.
    // `autoCodeSplitting` is deliberately absent: Start omits it from its
    // router schema and forces it on, so passing it is a type error.
    tanstackStart(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    devFlattenCssNesting(),
    shareD3(),
    // Last in the list on purpose: it reads the emitted bundle and its maps, so
    // it has to run after everything that writes them. `release` is the same
    // string as the deployed image tag — BUILD_COMMIT is github.sha cut to
    // seven in both places — so an issue names a tag that can be deployed and
    // rolled back, rather than an opaque release id.
    sentryAuthToken && sentryOrg
      ? sentryVitePlugin({
          org: sentryOrg,
          project: sentryProject,
          authToken: sentryAuthToken,
          // No commits: the plugin would send the last twenty with the name and
          // mail address of their author, where it finds a Git history.
          release: { name: buildCommit, setCommits: false },
          // Kept rather than deleted after upload: the repo is public, the maps
          // cost image size but no runtime bytes (a browser fetches one only with
          // devtools open), and keeping them means traces resolve outside Sentry
          // too.
          sourcemaps: { delete: false },
          telemetry: false,
          ...(sentryUrl ? { url: sentryUrl } : {}),
          // The plugin logs upload failures and lets the build succeed. That is a
          // reasonable default and the wrong one here: the image would ship,
          // deploy, and serve minified traces while every check reported green —
          // the failure mode this whole chunk exists to remove. A token was
          // supplied, so an upload was intended, so a failure is a build failure.
          errorHandler: (err) => {
            throw err;
          },
        })
      : undefined,
    enableVisualizer &&
      visualizer({
        filename: 'dist/stats.html',
        template: 'treemap',
        gzipSize: true,
        brotliSize: true,
        open: false,
      }),
    enableVisualizer &&
      visualizer({
        filename: 'dist/stats.json',
        template: 'raw-data',
        gzipSize: true,
        brotliSize: true,
      }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: 2009,
    strictPort: true,
  },
  build: {
    target: 'baseline-widely-available',
    // Without this every browser stack trace Sentry shows is minified, which
    // makes the whole browser half of error tracking look like it works while
    // being useless. The usual objection — shipping sourcemaps exposes your
    // source — does not apply here: the repo is public, and the maps ship in
    // the image either way.
    //
    // `"hidden"` rather than `true`, measured rather than assumed: it omits the
    // `//# sourceMappingURL=` comments, which are counted bytes in the initial
    // JS the budget gates on — 252.41 kB against 255 kB, where `true` cost
    // 253.59 kB and left 1.4 kB of headroom. Sentry resolves traces from the
    // upload regardless, and anyone who wants a map can still fetch
    // `<chunk>.js.map`; the only thing given up is devtools resolving them
    // automatically. Raising the budget to buy that was declined once already.
    sourcemap: 'hidden',
    // Emitted for `.size-limit.cjs`, which used to derive the initial-JS set by
    // parsing `dist/index.html`. Start renders the document per request, so
    // there is no build-time HTML left to parse and the manifest is the only
    // remaining description of which chunks load before first paint.
    manifest: true,
  },
  // The page server's own files do name their maps, because Node looks for that
  // line (see `server/instrument.ts`). Nobody downloads those files.
  environments: { ssr: { build: { sourcemap: true } } },
  optimizeDeps: {
    include: ['cmdk'],
  },
  test: {
    environment: 'happy-dom',
    setupFiles: ['./src/test-setup.ts'],
    // `server/` is the production Node entry, outside the Vite build graph. Its
    // tests declare `@vitest-environment node` per-file — happy-dom's fetch
    // primitives cannot carry a streamed request body.
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'server/**/*.{test,spec}.ts'],
    // Vitest hands out every stylesheet empty, `?raw` included, unless it is
    // named here. A test that asserts a rule needs the text.
    css: { include: /\.css\?raw$/ },
    // A worker makes one happy-dom and gives every file a fresh window and fresh
    // modules in it, where the default pool starts a new process for each file.
    // `isolate: false` is faster still with coverage, but then a file that mocks
    // a module fails whenever an earlier file in its worker has loaded it. That
    // depends on the order: eight shuffled runs failed in 52 different files.
    pool: 'vmForks',
    // Much of what a file loaded stays in memory, so a worker is replaced once it
    // holds more than this after a file.
    vmMemoryLimit: '1GB',
    // Vitest defaults `maxWorkers` to the CPU count, and one worker per core ran
    // out of memory on small hosts (ENOMEM during fork()). With 4 the whole suite
    // peaks at 4.4 GB.
    maxWorkers: 4,
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'lcov'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.{test,spec}.{ts,tsx}',
        'src/**/*.d.ts',
        'src/routeTree.gen.ts',
        'src/test-setup.ts',
      ],
      thresholds: { statements: 79, branches: 62, functions: 86, lines: 90 },
    },
  },
});
