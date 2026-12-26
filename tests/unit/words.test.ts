import { Chess } from "chess.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import data from "@/data/openings-book.json";
import { moveFromUci } from "@/lib/chess/notation";
import { createBook } from "@/lib/chess/openings";
import { moveMotifs } from "@/lib/chess/tactics";
import { buildFacts, moveNotes, type Known } from "@/lib/coach/facts";
import { buildHints } from "@/lib/coach/hints";
import { ROOM, templateComment } from "@/lib/coach/templates";
import type { UciEngine } from "@/lib/engine/uci";
import { judgeMove } from "@/lib/game/judge";
import type { Style } from "@/lib/game/styles";
import { nodeEngine } from "@/scripts/node-engine";

/** Позиции из целых партий с тренером: здесь он говорил неправду или молчал о главном. */

let engine: UciEngine;
beforeAll(async () => { engine = await nodeEngine(); });
afterAll(() => engine.close());

const book = createBook(data as never);
const look = (fen: string) => engine.analyse(fen, { multiPv: 3, depth: 12 });
const notes = (fen: string, uci: string, known?: Known) => moveNotes(moveMotifs(fen, uci)!, known).join(" ");

/** Реплика после хода ученика uci и ответа тренера reply. */
async function said(fen: string, uci: string, reply: string): Promise<{ cls: string; text: string }> {
  const move = moveFromUci(fen, uci)!;
  const before = await look(fen);
  const { cls, after, mistake } = await judgeMove({ engine, fenBefore: fen, move, before, book, position: new Chess(move.after), previous: null, previousPoints: null });
  const facts = buildFacts({
    fen: moveFromUci(move.after, reply)!.after, playerColor: move.color, opening: null, playerPoints: after, paused: false,
    player: { fenBefore: fen, uci, cls, before, mistake }, coach: { fenBefore: move.after, uci: reply, threat: null, loss: 0 },
  });
  return { cls, text: templateComment(facts) };
}

describe("неточность объясняется", () => {
  it.each([
    ["упущен мат", "1k3b1r/p4p2/1PQ4p/4r3/5Pp1/1P1pP1KP/1B4N1/2R2BNR w - - 1 34", "c6a4", "e5d5", "В этой позиции был мат в 1 ход."],
    ["не взята фигура", "1k6/1bp1BN2/1p1b2p1/p2Q4/4PP1p/3PK3/PPp3PP/4RB1R b - - 1 33", "d6b4", "e7h4", "Моего ферзя d5 можно было выгодно забрать."],
    ["отдана фигура", "rnb1kb1r/3pnppp/2p2q2/p3p3/pPPPP1P1/8/P3KP1P/RNB2BNR b kq - 0 8", "f6h6", "c1h6", "Ферзь h6 попадает под бой: я могу забрать его слоном."],
  ])("%s", async (_, fen, uci, reply, reason) => {
    const { cls, text } = await said(fen, uci, reply);
    expect(cls).toBe("inaccuracy");
    expect(text.startsWith(reason), text).toBe(true);
    expect(text).toContain("Мой ответ: ");
    expect(text).not.toContain("Ничего страшного");
    expect(text.length).toBeLessThanOrEqual(ROOM);
  });
});

describe("о ходе не говорится лишнего", () => {
  it("сквозной удар только там, где под боем правда что-то останется", () => {
    expect(notes("r4bnr/pp1npkp1/2pq4/7p/P2Pp3/2P4P/1P2BP1P/R1BQ1RK1 w - - 0 1", "d1b3")).toBe("Шах заставляет отвечать сразу.");
  });
  it("ход с шахом не спасает другую фигуру: шах закончится, а она останется под боем", () => {
    const text = notes("rnbqkbnr/pp2pppp/3p4/8/3pP3/2N5/PPP2PPP/R1BQKBNR w KQkq - 0 4", "f1b5");
    expect(text).toBe("Слон выходит в игру.");
  });
  it("«забрать обратно нельзя» — только если правда нельзя", () => {
    // Ферзь f6 защищён королём, но пешка дешевле: взятие выгодно, хотя забрать её можно.
    expect(notes("4k3/6p1/5q2/4P3/8/8/8/4K3 w - - 0 1", "e5f6")).not.toContain("забрать обратно нельзя");
    expect(notes("4k3/8/5q2/4P3/8/8/8/4K3 w - - 0 1", "e5f6")).toBe("Взятие выигрывает ферзя: забрать обратно нельзя.");
  });
  it("ответное взятие — не выигрыш фигуры", () => {
    const fen = "4k3/8/2b5/3P4/8/8/8/4K3 w - - 0 1";
    expect(notes(fen, "d5c6")).toContain("Взятие выигрывает слона");
    expect(notes(fen, "d5c6", { lost: "n" })).toBe("Это ответное взятие.");
  });
});

describe("отданная фигура", () => {
  // Слон бьёт на f7 с шахом, король его забирает.
  const GIVE = "rnbqkb1r/pppp1ppp/5n2/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3";
  const own = (loss: number | undefined, playerPoints: number, style?: Style, fenBefore = GIVE, uci = "c4f7") =>
    templateComment(buildFacts({ fen: moveFromUci(fenBefore, uci)!.after, playerColor: "b", opening: null, playerPoints, paused: false, style, coach: { fenBefore, uci, threat: null, loss } }));
  it("жертвой названа, только если оценка не упала и терять ещё есть что", () => {
    expect(own(0.02, 0.5)).toContain("Это жертва");
    expect(own(0.3, 0.8), "свой зевок").not.toContain("жертва");
    expect(own(undefined, 0.5), "оценки ещё нет").not.toContain("жертва");
    expect(own(0, 0.95), "партия и так проиграна").not.toContain("жертва");
  });
  it("зевок ученика жертвой не назван", () => {
    expect(notes(GIVE, "c4f7")).not.toContain("жертва");
  });
  it("пешку «ради быстрой игры» гамбитёр отдаёт только в начале партии", () => {
    const open = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
    expect(own(0.05, 0.5, "gambit", open, "f2f4")).toContain("Отдаю пешку ради быстрой игры.");
    expect(own(0.05, 0.5, "gambit", open.replace(/2$/, "20"), "f2f4")).not.toContain("Отдаю пешку");
  });
});

describe("подсказки", () => {
  const hints = async (fen: string) => buildHints(fen, await look(fen)).map(({ text }) => text);
  it("под шахом первым делом сказано о шахе", async () => {
    expect((await hints("5Q2/p7/4p2k/p1p5/2P2P2/b7/5K2/3r2r1 b - - 0 52"))[0]).toMatch(/^Тебе шах\. Подумай, /);
    expect((await hints("r4b2/5k2/2b1p3/B7/P1p5/K1P2PP1/n4r1N/4R3 w - - 5 52"))[0]).toBe("Тебе шах, и ход здесь только один. Найди его.");
  });
  it("в безнадёжной позиции отданная фигура не названа жертвой ради атаки", async () => {
    expect((await hints("r7/PQ5p/2p1b3/k7/P3p1p1/6N1/5P1P/2RB2RK b - - 0 42")).join(" ")).not.toContain("жертва");
  });
  it("мат дальше трёх ходов не обещан: новичок его не найдёт", () => {
    const fen = "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1";
    const mateIn = (mate: number) => buildHints(fen, { fen, best: "d1d8", lines: [{ multipv: 1, depth: 12, cp: null, mate, pv: ["d1d8"] }] } as never)[0].text;
    expect(mateIn(3)).toBe("Здесь есть мат в 3 хода. Начни с ходов, на которые трудно ответить.");
    expect(mateIn(7)).not.toContain("мат");
  });
});
