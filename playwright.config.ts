import { defineConfig, devices } from "@playwright/test";

// Группы тестов можно запускать одновременно: у каждой свои порты и своя база в памяти.
const PORT = Number(process.env.E2E_PORT ?? 3210);
const FAKE_PORT = PORT + 1000;
process.env.FAKE_URL = `http://localhost:${FAKE_PORT}`;
const env = {
  APP_PASSWORD: "test-password",
  SESSION_SECRET: "test-secret-test-secret-test-secret",
  PGLITE_DIR: "memory://",
  DEEPSEEK_API_KEY: "test",
  DEEPSEEK_BASE_URL: `http://localhost:${FAKE_PORT}`,
  AI_DAILY_BUDGET_USD: "5",
  DATABASE_URL: "",
  NEXT_DIST_DIR: ".next-e2e",
};

/** Проверяется готовая сборка: сначала `npm run build:e2e`, затем `npm run test:e2e`. */
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: `test-results/${PORT}`,
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 12_000 },
  use: { baseURL: `http://localhost:${PORT}`, locale: "ru-RU", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "iphone", use: { ...devices["iPhone 15"] }, testMatch: "game.spec.ts" },
  ],
  webServer: [
    { command: "npx tsx tests/e2e/fake-deepseek.mts", url: `http://localhost:${FAKE_PORT}/health`, env: { FAKE_PORT: String(FAKE_PORT) }, reuseExistingServer: false },
    { command: `npx next start -p ${PORT}`, url: `http://localhost:${PORT}/login`, env, reuseExistingServer: false },
  ],
});
