import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3610);
const FAKE_PORT = PORT + 1000;
process.env.FAKE_URL = `http://localhost:${FAKE_PORT}`;
// Адрес опубликованного сайта, если проверяем его, а не папку на диске.
const site = process.env.PAGES_URL ?? `http://localhost:${PORT}/chess-coach/`;

/** Версия для GitHub Pages: сначала `npm run build:pages`, затем `npm run test:pages`. */
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: `test-results/${PORT}`,
  testMatch: "*.pages.ts",
  workers: 2,
  fullyParallel: true,
  timeout: 45_000,
  expect: { timeout: 12_000 },
  use: { baseURL: site, locale: "ru-RU", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "iphone", use: { ...devices["iPhone 15"] } },
  ],
  webServer: [
    { command: "npx tsx tests/e2e/fake-deepseek.mts", url: `${process.env.FAKE_URL}/health`, env: { FAKE_PORT: String(FAKE_PORT) } },
    ...(process.env.PAGES_URL ? [] : [{ command: "npx tsx tests/e2e/pages-server.mts", url: site, env: { PORT: String(PORT) } }]),
  ],
});
