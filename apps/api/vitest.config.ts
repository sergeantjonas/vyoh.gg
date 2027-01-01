import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    swc.vite({
      module: { type: 'es6' },
    }),
  ],
  oxc: false,
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.{test,spec}.ts', 'prisma/**/*.spec.ts'],
          setupFiles: ['test/setup.ts'],
        },
      },
      {
        // These start a Postgres in Docker. `--project unit` leaves them out.
        extends: true,
        test: {
          name: 'database',
          include: ['test/database/**/*.spec.ts'],
          testTimeout: 120_000,
          hookTimeout: 120_000,
          maxConcurrency: 10,
          // Every test starts processes of its own. With all files at once, some took 76
          // of their 120 seconds on GitHub's machine.
          fileParallelism: false,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'lcov'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/**/*.d.ts', 'src/main.ts', 'src/scripts/**'],
      thresholds: { statements: 92, branches: 82, functions: 94, lines: 94 },
    },
  },
});
