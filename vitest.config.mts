import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: {
      "@": path.resolve(import.meta.dirname),
      // Вне Next.js этот пакет намеренно бросает ошибку.
      "server-only": path.resolve(import.meta.dirname, "node_modules/server-only/empty.js"),
    },
  },
  test: { include: ["tests/unit/**/*.test.ts"], testTimeout: 30_000 },
});
