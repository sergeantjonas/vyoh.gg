import { execSync } from 'node:child_process';
import path from 'node:path';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { readRelease } from '@vyoh/shared';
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
  const given = readRelease(process.env);
  if (given) return given;
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
})();
const buildTime = new Date().toISOString();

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
    // Sentry fetches these from the site to make a browser's stack readable, and
    // finds them by the line that `server/static-assets.ts` adds to a script. The
    // repo is public, so they show nothing new.
    //
    // `'hidden'` and not `true`, which would name the map in every script: 1.2 kB
    // in the first one, measured. Browsers' devtools do not find a map by
    // themselves this way.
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
