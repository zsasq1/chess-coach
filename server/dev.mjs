import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

/**
 * Сервер игр с друзьями на этом компьютере: npm run server:dev
 * FRIENDS_PORT — порт, FRIENDS_DATA — папка с данными, FRIENDS_VARS — свои сроки и ограничения из src/config.ts,
 * например FRIENDS_VARS="CLAIM_AFTER_MS:3000 MIN_BASE:1".
 */
const { FRIENDS_PORT = "8787", FRIENDS_DATA = ".data/friends", FRIENDS_VARS = "" } = process.env;
const data = path.resolve(FRIENDS_DATA);
// Все тестовые игроки приходят с одного адреса.
const vars = ["REGISTER_LIMIT:1000000", "LOGIN_LIMIT:1000000", "SOCKET_LIMIT:1000", ...FRIENDS_VARS.split(" ").filter(Boolean)];

const child = spawn(process.execPath, [
  path.join(path.dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin/wrangler.js"),
  "dev", "--local", "--config", path.join(import.meta.dirname, "wrangler.jsonc"),
  "--ip", "127.0.0.1", "--port", FRIENDS_PORT, "--inspector-port", "0",
  "--persist-to", data, "--show-interactive-dev-session=false",
  ...vars.flatMap((one) => ["--var", one]),
], {
  stdio: "inherit",
  // Свои настройки wrangler: ключ от Cloudflare здесь не нужен, и запуск его даже не видит. Наружу тоже ничего не отправляется.
  env: {
    ...process.env, XDG_CONFIG_HOME: path.join(data, "config"), WRANGLER_REGISTRY_PATH: path.join(data, "registry"), WRANGLER_LOG_PATH: path.join(data, "logs"),
    WRANGLER_SEND_METRICS: "false", WRANGLER_SEND_ERROR_REPORTS: "false", WRANGLER_HIDE_BANNER: "true", CLOUDFLARE_CF_FETCH_ENABLED: "false",
  },
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 0));
