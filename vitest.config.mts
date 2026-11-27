import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./apps/web", import.meta.url)),
      "@mikogym/domain": fileURLToPath(new URL("./packages/domain/src/index.ts", import.meta.url)),
      // `server-only` throws outside the Next bundler; tests load server modules through an empty stub.
      "server-only": fileURLToPath(new URL("./tests/support/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      include: ["packages/domain/src/**/*.ts", "apps/web/modules/**/*.ts"],
      exclude: ["**/*.test.ts"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["packages/**/*.test.ts", "apps/web/**/*.test.ts", "tests/scripts/**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          fileParallelism: false,
          testTimeout: 90_000,
          hookTimeout: 30_000,
          globalSetup: ["./tests/integration/support/global-setup.ts"],
          include: ["tests/integration/**/*.int.test.ts", "tests/integration/support/**/*.test.ts"],
        },
      },
    ],
  },
});
