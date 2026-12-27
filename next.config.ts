import type { NextConfig } from "next";

const shared: NextConfig = {
  // Сервер игр с друзьями (папка server/). Адрес не секрет: его видит каждый, кто открыл сайт.
  env: { NEXT_PUBLIC_FRIENDS_URL: process.env.FRIENDS_URL ?? "" },
  // Тесты и сборка для GitHub лежат отдельно и не мешают обычному запуску.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  outputFileTracingRoot: import.meta.dirname,
  turbopack: {
    root: import.meta.dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

/** Папка сайта на GitHub, например /chess-coach. Задана — собираем версию без сервера. */
const pagesPath = process.env.PAGES_PATH;

const withServer: NextConfig = {
  ...shared,
  turbopack: { ...shared.turbopack, resolveAlias: { "./local/entry": "./lib/local/stub.ts" } },
  serverExternalPackages: ["@electric-sql/pglite"],
  async headers() {
    return [
      {
        // Нужны живому голосу, чтобы работать в несколько потоков.
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
        ],
      },
      {
        source: "/engine/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/board/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800" }],
      },
    ];
  },
};

const withoutServer: NextConfig = {
  ...shared,
  turbopack: { ...shared.turbopack, resolveAlias: { "./local/entry": "./lib/local/backend.ts" } },
  output: "export",
  basePath: pagesPath,
  trailingSlash: true,
  // Маршруты сервера и proxy написаны в .ts и в эту сборку не попадают.
  pageExtensions: ["tsx"],
  // Разделы одинаковы для всех и меняются только с новой версией. Обычные пять минут короче одной партии: после неё меню снова ждало бы загрузку.
  experimental: { staleTimes: { static: 3600 } },
  env: { ...shared.env, NEXT_PUBLIC_STATIC: "1", NEXT_PUBLIC_BASE_PATH: pagesPath ?? "" },
};

export default pagesPath ? withoutServer : withServer;
