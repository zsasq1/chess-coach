import { Chess, type Square } from "chess.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UciEngine } from "@/lib/engine/uci";
import { lookAt, refute } from "@/lib/game/refute";
import { nodeEngine } from "@/scripts/node-engine";

let engine: UciEngine;
beforeAll(async () => {
  engine = await nodeEngine();
});
afterAll(() => engine.close());

const answer = async (fen: string | undefined, san: string, secret = false) => {
  const move = new Chess(fen).move(san);
  return refute({ engine, move, before: await lookAt(engine, move.before), secret });
};

describe("тренер сразу отвечает на ошибку", () => {
  it("забирает подставленную фигуру и говорит об этом как о сделанном", async () => {
    const seen = await answer("rnbqkbnr/pppppp1p/6p1/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", "Qh5");
    expect(seen).toMatchObject({ bad: true, cls: "blunder", arrows: [] });
    expect(seen!.reply.san).toBe("gxh5");
    expect(seen!.notes[0]).toBe("Ферзь h5 попадает под бой: забираю его пешкой.");
  });

  it("вилка: стрелки показывают, на что напали", async () => {
    const seen = await answer("r3k3/5ppp/8/1N6/8/8/5PPP/6K1 b - - 0 1", "h6");
    expect(seen!.reply.san).toBe("Nc7+");
    expect(seen!.arrows.map(({ from, to, kind }) => `${kind} ${from}${to}`).sort()).toEqual(["idea c7a8", "idea c7e8"]);
    expect(seen!.notes[0]).toMatch(/^Это вилка: конь на c7 нападает сразу на /);
  });

  it("мат: ответ назван, и о нём сказано как о сделанном", async () => {
    const once = await answer("rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2", "g4");
    expect(once!.notes[0]).toBe("Мой ответ: ферзь h4. Это мат.");
    // Две ладьи загоняют короля на край.
    const twice = await answer("7k/8/8/8/r7/1r6/8/4K1N1 w - - 0 1", "Nh3");
    expect(twice!.notes[0]).toMatch(/^Мой ответ: ладья .+\. Дальше мат в \d+ ход/);
  });

  it("стрелка не ведёт на пустое поле", async () => {
    // Дальше в варианте d4 и взятие на d4, но пешки там ещё нет.
    const seen = await answer("rnb1kbnr/pppp1ppp/8/4p1q1/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3", "h3");
    const board = new Chess(seen!.reply.after);
    for (const { to } of seen!.arrows) expect(board.get(to as Square)).toBeDefined();
  });

  it("превращение не в ту фигуру: тренер не говорит, что пешка могла пройти в ферзи", async () => {
    // Ловушка Ласкера: новый конь даёт шах, а новый ферзь нет.
    const seen = await answer("rnbqk1nr/ppp2ppp/8/4P3/1BP5/8/PP2KpPP/RN1Q1BNR b kq - 1 7", "fxg1=Q");
    expect(seen!.bad).toBe(true);
    expect(seen!.notes).toContain("Превращать пешку стоило в другую фигуру.");
    expect(seen!.notes.join(" ")).not.toContain("в ферзи");
  });

  it("обычный ход ошибкой не считается", async () => {
    expect((await answer(undefined, "e4"))!.bad).toBe(false);
  });

  it("задача: ответ назван, а упущенное не выдаётся", async () => {
    // Здесь был мат на последней линии.
    const fen = "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1";
    const open = await answer(fen, "h3");
    expect(open!.notes.join(" ")).toMatch(/В этой позиции был мат/);
    const secret = await answer(fen, "h3", true);
    expect(secret!.notes.join(" ")).not.toMatch(/мат|можно было|был ход/);
    expect(secret!.notes.join(" ")).toMatch(/^Мой ответ: /);
  });

  it("после мата отвечать нечем", async () => {
    expect(await answer("6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", "Rd8#")).toBeNull();
  });
});
