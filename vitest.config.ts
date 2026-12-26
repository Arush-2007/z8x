import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  test: {
    include: ["{packages,apps,tests}/**/*.test.ts"],
    // Longer than `until` in `tests/engine/setup.ts` waits, so that a test fails
    // with its own words. Tests of speed measure the time themselves.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
