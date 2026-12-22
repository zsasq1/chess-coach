import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { UciEngine } from "@/lib/engine/uci";
import { currentFen, replay, useGame } from "@/lib/game/store";
import { nodeEngine } from "@/scripts/node-engine";

const shared = vi.hoisted(() => ({ engine: null as UciEngine | null }));
vi.mock("@/lib/engine/browser", () => ({ getEngine: () => shared.engine, resetEngine: () => {} }));

beforeAll(async () => {
  shared.engine = await nodeEngine();
  // Сервер не нужен: тренер говорит готовыми фразами.
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ text: null, ok: true }), { status: 200 }));
});
afterAll(() => {
  shared.engine?.close();
  vi.unstubAllGlobals();
});

const game = () => useGame.getState();
const settled = () => vi.waitFor(() => expect(["player", "mistake", "over"]).toContain(game().phase), { timeout: 15_000, interval: 20 });

async function playAndTakeBack(startFen: string, from: string, to: string, promotion?: string): Promise<string> {
  game().start({ color: "w", level: 700, startFen });
  expect(game().play(from, to, promotion)).toBe(true);
  const after = game().moves[0].fen;
  await settled();
  expect(replay(game()).fen()).toBe(currentFen(game()));
  game().takeBack();
  expect(currentFen(game())).toBe(startFen);
  expect(game().moves).toEqual([]);
  // После возврата тот же ход снова разрешён.
  expect(game().play(from, to, promotion)).toBe(true);
  expect(game().moves[0].fen).toBe(after);
  await settled();
  return after;
}

it("рокировка возвращается вместе с ладьёй и правом рокировки", async () => {
  const after = await playAndTakeBack("r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4", "e1", "g1");
  expect(after.split(" ")[0].endsWith("RNBQ1RK1")).toBe(true);
});

it("взятие на проходе возвращает обе пешки", async () => {
  const after = await playAndTakeBack("rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3", "e5", "d6");
  expect(after.split(" ")[0]).toBe("rnbqkbnr/ppp1pppp/3P4/8/8/8/PPPP1PPP/RNBQKBNR");
});

it("превращение возвращает пешку, фигуру можно выбрать", async () => {
  const start = "8/P5k1/8/8/8/8/6K1/8 w - - 0 1";
  expect((await playAndTakeBack(start, "a7", "a8", "q")).startsWith("Q7/")).toBe(true);
  expect((await playAndTakeBack(start, "a7", "a8", "r")).startsWith("R7/")).toBe(true);
});
