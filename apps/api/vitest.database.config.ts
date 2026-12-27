import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// Apart from the other tests, because these need Docker.
export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  oxc: false,
  test: {
    include: ["test/database/**/*.spec.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    maxConcurrency: 10,
    // Every test starts processes of its own. With all files at once, some took 76
    // of their 120 seconds on GitHub's machine.
    fileParallelism: false,
  },
});
