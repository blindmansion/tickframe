import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Only run .test-d.ts files for type testing
    typecheck: {
      enabled: true,
      include: ["tests/types/**/*.test-d.ts"],
    },
    // Don't run runtime tests - we use bun:test for those
    include: [],
  },
  resolve: {
    alias: {
      tickframe: "./tickframe/index.ts",
      "tickframe/testing": "./tickframe/testing/index.ts",
    },
  },
});
