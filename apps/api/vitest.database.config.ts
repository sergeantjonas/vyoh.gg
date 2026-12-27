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
  },
});
