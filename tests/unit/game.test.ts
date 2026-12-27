import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { UciEngine } from "@/lib/engine/uci";
import { replay } from "@/lib/game/review";
import { currentFen, useGame } from "@/lib/game/store";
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

it("после возврата хода тренер не говорит о том, чего на доске уже нет", async () => {
  game().start({ color: "w", level: 700 });
  const answered = () => vi.waitFor(() => expect(game().chat.at(-1)!.text).toContain("Мой ответ"), { timeout: 15_000, interval: 20 });
  game().play("e2", "e4");
  await answered();
  expect(game().chat.at(-1)!.cls).toBe("book");
  game().takeBack();
  expect(game().moves).toEqual([]);
  expect(game().chat.at(-1)!.text).toBe("Ход вернули. Попробуй другую идею.");
  expect(game().chat.at(-1)!.cls).toBeUndefined();

  // После зевка остаётся причина, но без оценки другого хода.
  game().start({ color: "w", level: 700, startFen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2" });
  game().play("f1", "a6");
  await vi.waitFor(() => expect(game().chat.at(-1)!.cls).toBe("blunder"), { timeout: 15_000, interval: 20 });
  game().takeBack();
  expect(game().chat.at(-1)!.text).toMatch(/^Ход вернули, .*«слон a6»\? Слон a6 попадает под бой/);
  expect(game().chat.at(-1)!.cls).toBeUndefined();

  // Подсказка вместо возврата: говорит только подсказка.
  game().play("f1", "a6");
  await vi.waitFor(() => expect(game().chat.at(-1)!.cls).toBe("blunder"), { timeout: 15_000, interval: 20 });
  const said = game().chat.length;
  await game().hint();
  expect(game().chat.length).toBe(said + 1);
});

async function faceAfter(startFen: string, from: string, to: string): Promise<string | undefined> {
  game().start({ color: "w", level: 700, startFen });
  const greeting = game().chat.length;
  expect(game().play(from, to)).toBe(true);
  await vi.waitFor(() => expect(game().chat.length).toBeGreaterThan(greeting), { timeout: 15_000, interval: 20 });
  return game().chat.at(-1)!.mood;
}

it("тренер плачет о потерянном ферзе, но не о размене", async () => {
  expect(await faceAfter("r1b1kbnr/pppp1ppp/2n5/4p1q1/4P3/5N2/PPPPQPPP/RNB1KB1R w KQkq - 4 4", "f3", "g5")).toBe("cry");
  expect(await faceAfter("rnbqkb1r/ppp2ppp/5n2/8/8/5N2/PPP2PPP/RNBQKB1R w KQkq - 0 6", "d1", "d8")).not.toMatch(/cry|check/);
});

it("мат в пользу ученика — кубок, сдача — благодарность за партию", async () => {
  expect(await faceAfter("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", "a1", "a8")).toBe("champion");
  game().start({ color: "w", level: 700 });
  game().play("e2", "e4");
  await settled();
  game().resign();
  // Последние слова ждут отчёта, чтобы голос и окно итога говорили одно, поэтому приходят не в тот же миг.
  await vi.waitFor(() => expect(game().chat.at(-1)!.text).toMatch(/^Партия закончилась сдачей\. /), { timeout: 5000, interval: 20 });
  expect(game().chat.at(-1)!.mood).toBe("love");
});
