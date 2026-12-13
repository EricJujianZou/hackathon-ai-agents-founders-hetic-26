import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Every test file gets an in-memory SQLite database and the default provider.
    setupFiles: ["tests/server/setup.ts"],
    exclude: ["e2e/**", "node_modules/**"],
  },
});
