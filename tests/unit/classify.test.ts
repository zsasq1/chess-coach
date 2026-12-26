import { describe, expect, it } from "vitest";
import { classifyMove, type ClassifyInput } from "@/lib/engine/classify";
import { pickWeakMove, weaknessFor } from "@/lib/engine/opponent";
import { expectedPoints, flipScore, gameAccuracy } from "@/lib/engine/score";
import { parseInfo } from "@/lib/engine/uci";

const base: ClassifyInput = {
  before: 0.6, after: 0.6, isBest: false, secondBest: 0.58, legalMoves: 30,
  inBook: false, isSacrifice: false, isRecapture: false, opponentLoss: 0,
};
const lose = (loss: number, extra: Partial<ClassifyInput> = {}) => classifyMove({ ...base, before: 0.6, after: 0.6 - loss, ...extra });

describe("значки ходов", () => {
  it("границы из таблицы chess.com", () => {
    expect(lose(0, { isBest: true })).toBe("best");
    expect(lose(0.019)).toBe("excellent");
    expect(lose(0.03)).toBe("good");
    expect(lose(0.07)).toBe("inaccuracy");
    expect(lose(0.11)).toBe("mistake");
    expect(lose(0.19)).toBe("mistake");
    expect(lose(0.21)).toBe("blunder");
  });
  it("лучший ход не штрафуется из-за погрешности движка", () => {
    expect(lose(0.3, { isBest: true })).toBe("best");
  });
  it("единственный сильный ход — замечательный, но не простое взятие назад", () => {
    expect(lose(0, { isBest: true, secondBest: 0.3 })).toBe("great");
    expect(lose(0, { isBest: true, secondBest: 0.3, isRecapture: true })).toBe("best");
  });
  it("сложный ход — почти лучший, но незаметный с первого взгляда", () => {
    expect(lose(0.01, { isHard: true })).toBe("tricky");
    expect(lose(0.03, { isHard: true })).toBe("good");
  });
  it("верная жертва — блестящий ход, в выигранной позиции — нет", () => {
    expect(lose(0, { isBest: true, isSacrifice: true })).toBe("brilliant");
    expect(lose(0, { isBest: true, isSacrifice: true, before: 1, after: 1, secondBest: 0.97 })).toBe("best");
    // Другой ход выигрывал и без жертвы.
    expect(lose(0, { isSacrifice: true, before: 0.98, after: 0.97, secondBest: null })).toBe("excellent");
  });
  it("не наказал ошибку соперника — упущенный шанс", () => {
    expect(classifyMove({ ...base, before: 0.85, after: 0.5, opponentLoss: 0.3 })).toBe("miss");
    expect(classifyMove({ ...base, before: 0.85, after: 0.1, opponentLoss: 0.3 })).toBe("blunder");
  });
  it("отданная фигура — не выше неточности, даже если шансов она уже не меняет", () => {
    const lost = { before: 0.02, after: 0.02, careless: true };
    expect(classifyMove({ ...base, ...lost, careless: false })).toBe("excellent");
    expect(classifyMove({ ...base, ...lost })).toBe("inaccuracy");
    expect(lose(0.25, { careless: true })).toBe("blunder");
    expect(classifyMove({ ...base, ...lost, isBest: true })).toBe("best");
    expect(classifyMove({ ...base, ...lost, legalMoves: 1 })).toBe("forced");
  });
  it("единственный возможный и книжный ход", () => {
    expect(lose(0, { legalMoves: 1 })).toBe("forced");
    expect(lose(0.03, { inBook: true })).toBe("book");
    expect(lose(0.25, { inBook: true })).toBe("blunder");
  });
});

describe("оценка", () => {
  it("переводит сантипешки в шансы", () => {
    expect(expectedPoints({ cp: 0, mate: null })).toBe(0.5);
    expect(expectedPoints({ cp: 100, mate: null })).toBeCloseTo(0.591, 2);
    expect(expectedPoints({ cp: null, mate: 3 })).toBe(1);
    expect(expectedPoints({ cp: null, mate: -2 })).toBe(0);
    expect(flipScore({ cp: 0, mate: null })).toEqual({ cp: 0, mate: null });
  });
  it("точность партии", () => {
    expect(gameAccuracy([])).toBeNull();
    expect(gameAccuracy([0, 0])).toBe(100);
    expect(gameAccuracy([0, 0.3])!).toBeLessThan(70);
    // Девять точных ходов не прячут потерянного ферзя, но и он не обнуляет партию.
    const oneBlunder = gameAccuracy([...Array(9).fill(0), 0.6])!;
    expect(oneBlunder).toBeGreaterThan(55);
    expect(oneBlunder).toBeLessThan(80);
  });
  it("разбирает ответ движка", () => {
    expect(parseInfo("info depth 12 seldepth 18 multipv 2 score cp -35 nodes 1 pv e7e5 g1f3")).toEqual({
      index: 2, depth: 12, cp: -35, mate: null, pv: ["e7e5", "g1f3"],
    });
    expect(parseInfo("info depth 5 score cp 10 lowerbound pv e2e4")).toBeNull();
    expect(parseInfo("info string hello")).toBeNull();
  });
});

describe("слабый соперник", () => {
  const lines = [0, -40, -300].map((cp, i) => ({ depth: 5, cp, mate: null, pv: [["a2a3", "b2b3", "c2c3"][i]] }));
  const share = (level: number) => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let bad = 0;
    for (let i = 0; i < 2000; i++) if (pickWeakMove(lines, weaknessFor(level), random) === "c2c3") bad++;
    return bad / 2000;
  };
  it("чем ниже уровень, тем чаще зевки", () => {
    expect(share(400)).toBeGreaterThan(share(800));
    expect(share(800)).toBeGreaterThan(share(1200));
    expect(share(400)).toBeLessThan(0.35);
  });
});
