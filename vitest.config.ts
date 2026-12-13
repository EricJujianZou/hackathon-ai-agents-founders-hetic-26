import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  // tsconfig.json sets jsx "preserve" for Next; the UI tests in tests/ui/ need JSX compiled.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Every test file gets an in-memory SQLite database and the default provider.
    setupFiles: ["tests/server/setup.ts"],
    exclude: ["e2e/**", "node_modules/**"],
  },
});
