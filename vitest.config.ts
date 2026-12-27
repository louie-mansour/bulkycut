import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: ["src/**/*.db.test.ts"],
        },
      },
      {
        test: {
          name: "db",
          include: ["src/**/*.db.test.ts"],
          globalSetup: ["src/functional-tests/support/setupTestDatabase.ts"],
          // Every file empties the same tables, so two files running at once would wipe each other's rows.
          fileParallelism: false,
        },
      },
    ],
  },
});
