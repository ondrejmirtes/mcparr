import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // E2E tests talk to real Docker containers and need a generous timeout;
    // individual e2e tests may still raise it further.
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
