import { beforeAll, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

beforeAll(() => {
  vi.stubEnv("PGLITE_DIR", "memory://");
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("APP_PASSWORD", "");
});

it("сервер: партии с тренером и с ботом хранятся вместе, а продолжаются и считаются отдельно", async () => {
  const { GET } = await import("@/app/api/games/route");
  const { DELETE, PUT } = await import("@/app/api/games/[id]/route");
  const move = { uci: "e2e4", san: "e4", by: "coach", fen: "f", white: 0.5, score: "0.0", arrows: [{ from: "e4", to: "d5", kind: "idea" }] };
  const put = (id: string, bot: string | null | undefined, outcome: string | null) =>
    PUT(new Request("http://local", {
      method: "PUT",
      body: JSON.stringify({
        playerColor: "w", level: 250, ...(bot !== undefined && { bot }), startFen: "start", moves: [move], outcome, reason: null, opening: null, accuracy: null,
        chat: [{ id: "1", from: "coach", text: "Привет!", at: 1 }],
      }),
    }), { params: Promise.resolve({ id }) });
  const get = async (query: string) => (await GET(new Request(`http://local/api/games?${query}`), undefined)).json();

  expect((await put("coach-now", null, null)).status).toBe(200);
  // Вкладка со старой версией сайта о ботах не знает: это партия с тренером.
  await put("coach-old", undefined, "loss");
  await put("gosha-won", "gosha", "win");
  await put("sonya-draw", "sonya", "draw");
  await put("gosha-now", "gosha", null);
  expect((await put("wrong-bot", "../x", null)).status).toBe(400);

  expect(await get("active=1")).toMatchObject({ id: "coach-now", bot: null, moves: [move], chat: [{ at: 1 }] });
  expect(await get("active=bot")).toMatchObject({ id: "gosha-now", bot: "gosha" });
  expect(await get("score=1")).toEqual({ player: 0, coach: 1 });
  expect(await get("score=1&bot=gosha")).toEqual({ player: 1, coach: 0 });
  expect(await get("score=1&bot=gosha&except=gosha-won")).toEqual({ player: 0, coach: 0 });
  expect(await get("score=1&bot=sonya")).toEqual({ player: 0.5, coach: 0.5 });
  expect((await get("")).find(({ id }: { id: string }) => id === "gosha-won")).toMatchObject({ bot: "gosha", plies: 1 });

  // Вторая вкладка с той же партией не отменяет итог, а отчёт дополнить его может.
  await put("gosha-won", "gosha", null);
  expect(await get("score=1&bot=gosha")).toEqual({ player: 1, coach: 0 });
  await put("gosha-won", "gosha", "draw");
  expect(await get("score=1&bot=gosha")).toEqual({ player: 0.5, coach: 0.5 });

  // Партия с другом приходит законченной и со своим временем. Ни продолжению, ни счёту она не мешает.
  const friend = { id: "tag-0002", name: "KnightRun", myRating: 850, time: { base: 600, inc: 5 } };
  const report = { good: "Хорошо.", mistake: "Ошибка.", practice: "Совет." };
  const game = { playerColor: "b", level: 1010, friend, startFen: "start", moves: [move], chat: [], outcome: "win", reason: "Мат.", opening: null, accuracy: 80, updatedAt: "2026-12-20T18:30:00.000Z" };
  const save = (body: object) => PUT(new Request("http://local", { method: "PUT", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "friend-won" }) });
  expect((await save(game)).status).toBe(200);
  expect((await save({ ...game, summary: report })).status).toBe(200);
  expect((await save({ ...game, accuracy: 81, updatedAt: "2026-12-25T10:00:00.000Z" })).status).toBe(200);
  expect((await save({ ...game, friend: { name: "Без id" } })).status).toBe(400);
  const { GET: read } = await import("@/app/api/games/[id]/route");
  expect(await (await read(new Request("http://local"), { params: Promise.resolve({ id: "friend-won" }) })).json()).toMatchObject({ friend, summary: report, accuracy: 81, updatedAt: game.updatedAt });
  expect((await get("")).find(({ id }: { id: string }) => id === "friend-won")).toMatchObject({ friend, bot: null, level: 1010, updatedAt: game.updatedAt });
  expect(await get("score=1")).toEqual({ player: 0, coach: 1 });
  expect(await get("active=1")).toMatchObject({ id: "coach-now", friend: null });

  // Отчёт дополняет партию по частям: остальное, и дата тоже, остаётся как было.
  const { PATCH } = await import("@/app/api/games/[id]/route");
  const patch = (id: string, body: object) => PATCH(new Request("http://local", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  const one = async (id: string) => (await read(new Request("http://local"), { params: Promise.resolve({ id }) })).json();
  const was = await one("sonya-draw");
  expect((await patch("sonya-draw", { summary: report })).status).toBe(200);
  expect((await patch("sonya-draw", { moves: [{ ...move, cls: "best", loss: 0 }], accuracy: 77.5, outcome: "win", chat: [] })).status).toBe(200);
  expect(await one("sonya-draw")).toEqual({ ...was, summary: report, moves: [{ ...move, cls: "best", loss: 0 }], accuracy: 77.5 });
  // Отчёт считал партию, которую в другой вкладке доиграли: её новые ходы не пропадают.
  expect((await patch("sonya-draw", { moves: [], accuracy: 1 })).status).toBe(200);
  expect(await one("sonya-draw")).toMatchObject({ moves: [{ ...move, cls: "best", loss: 0 }], accuracy: 77.5 });
  expect((await patch("no-such-game", { accuracy: 1 })).status).toBe(404);
  expect((await patch("sonya-draw", { accuracy: "много" })).status).toBe(400);

  expect((await DELETE(new Request("http://local", { method: "DELETE" }), { params: Promise.resolve({ id: "gosha-now" }) })).status).toBe(200);
  expect(await get("active=bot")).toBeNull();
});
