import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3710);
const FRIENDS_PORT = PORT + 2000;
const NARROW_PORT = PORT + 3000;
const site = process.env.PAGES_URL ?? `http://localhost:${PORT}/chess-coach/`;
// Свой сервер можно указать заранее. Пусто — страница пойдёт на тот, с которым собрана.
process.env.DUO_SERVER ??= process.env.PAGES_URL ? "" : `ws://localhost:${FRIENDS_PORT}/`;
process.env.DUO_NARROW = `ws://localhost:${NARROW_PORT}/`;

/** Двое играют друг с другом через настоящий сервер: сначала `npm run build:pages`, затем `npm run test:duo`. */
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: `test-results/${PORT}`,
  testMatch: "*.duo.ts",
  workers: 2,
  fullyParallel: true,
  timeout: 60_000,
  expect: { timeout: 12_000 },
  use: { baseURL: site, locale: "ru-RU", screenshot: "only-on-failure" },
  // Первый игрок с телефона, второй с компьютера.
  projects: [{ name: "duo", use: { ...devices["iPhone 15"] } }],
  webServer: process.env.PAGES_URL ? [] : [
    { command: "npx tsx tests/e2e/narrow-net.mts", port: NARROW_PORT, stdout: "pipe", env: { PORT: String(NARROW_PORT), TARGET_PORT: String(FRIENDS_PORT) } },
    { command: "npx tsx tests/e2e/pages-server.mts", url: site, env: { PORT: String(PORT) } },
    {
      command: "npm run server:dev",
      url: `http://localhost:${FRIENDS_PORT}/health`,
      env: { FRIENDS_PORT: String(FRIENDS_PORT), FRIENDS_DATA: `test-results/${PORT}-friends`, FRIENDS_VARS: "MIN_BASE:1" },
      gracefulShutdown: { signal: "SIGTERM", timeout: 3000 },
    },
  ],
});
