import { beforeAll, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@/lib/game/types";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

beforeAll(() => {
  vi.stubEnv("PGLITE_DIR", "memory://");
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("APP_PASSWORD", "");
});

it("вкладка со старой версией сайта не затирает новые настройки", async () => {
  const { GET, PUT } = await import("@/app/api/settings/route");
  const send = (json: object) => PUT(new Request("http://local/api/settings", { method: "PUT", body: JSON.stringify(json) }), undefined);
  const saved = async () => (await GET(new Request("http://local/api/settings"), undefined)).json();
  expect(await saved()).toEqual({ ...DEFAULT_SETTINGS, canLogout: false });

  expect((await send({ ...DEFAULT_SETTINGS, premove: "one", hideLevel: true })).status).toBe(200);
  // Так сохраняла прежняя версия: шесть полей и ничего о новых.
  const old = { coachName: "Иван", voice: false, evalBar: true, arrows: true, badges: true, level: 900 };
  expect((await send(old)).status).toBe(200);
  expect(await saved()).toEqual({ ...DEFAULT_SETTINGS, ...old, premove: "one", hideLevel: true, canLogout: false });
  expect((await send({ premove: "всегда" })).status).toBe(400);
});
