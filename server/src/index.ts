import type { Env } from "./config";

export { Hall } from "./hall";

function allowed(origin: string | null, origins: string[]): boolean {
  return origin !== null && origins.some((one) =>
    one.endsWith(":*") ? origin.startsWith(one.slice(0, -1)) && /^\d+$/.test(origin.slice(one.length - 1)) : origin === one);
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === "/health") return new Response("ok");
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Нужен WebSocket", { status: 426 });
    if (!allowed(request.headers.get("Origin"), env.ORIGINS)) return new Response("Чужой сайт", { status: 403 });
    // Все игроки — в одном объекте: ход доходит до друга без лишних пересылок. Место выбирается один раз, при первом запуске.
    return env.HALL.get(env.HALL.idFromName("all"), { locationHint: "eeur" }).fetch(request);
  },
} satisfies ExportedHandler<Env>;
