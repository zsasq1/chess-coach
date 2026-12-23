import { Chess, type Square } from "chess.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LESSONS, loadPuzzles } from "@/data/lessons";
import { COURSES } from "@/data/openings";
import { loadPlacement, loadRank } from "@/data/puzzles";
import { THEMES } from "@/data/puzzles/themes";
import { possibleMentions, mentions } from "@/lib/coach/validate";
import { expectedPoints } from "@/lib/engine/score";
import type { UciEngine } from "@/lib/engine/uci";
import { LAST_LEVEL, LESSON_GOAL, LESSON_STEPS, lessonStep, levelRange, RANK_LEVELS, RANKS, rankOf } from "@/lib/game/levels";
import { nodeEngine } from "@/scripts/node-engine";

let engine: UciEngine;
beforeAll(async () => { engine = await nodeEngine(); });
afterAll(() => engine.close());

describe("дебюты", () => {
  for (const course of COURSES) {
    for (const line of course.lines) {
      it(`${course.name}: ${line.name}`, async () => {
        const chess = new Chess();
        for (const move of line.moves) {
          const before = chess.fen();
          const mine = chess.turn() === course.side;
          chess.move(move.san); // бросает ошибку, если ход невозможен
          expect(Boolean(move.note), `пояснение к ${move.san}`).toBe(mine);
          if (!mine) continue;
          const possible = possibleMentions([before, chess.fen()]);
          for (const m of mentions(move.note!)) expect(possible, move.note).toContain(m.piece + m.square);
          const [best] = (await engine.analyse(before, { depth: 12 })).lines;
          const [reply] = (await engine.analyse(chess.fen(), { depth: 12 })).lines;
          const loss = expectedPoints(best) - (1 - expectedPoints(reply));
          expect(loss, `${move.san} слишком слабый ход`).toBeLessThan(0.1);
        }
        expect(chess.history().length % 2 === (course.side === "w" ? 1 : 0), "линия кончается ходом ученика").toBe(true);
      });
    }
  }
});

describe("уроки", () => {
  for (const lesson of LESSONS) {
    it(`${lesson.name}: пример верный`, async () => {
      const { fen, arrows, side } = lesson.example;
      const chess = new Chess(fen);
      expect(chess.turn()).toBe(side);
      const hint = arrows.find((a) => a.kind === "hint") ?? arrows[0];
      const move = chess.moves({ square: hint.from as Square, verbose: true }).find((m) => m.to === hint.to);
      expect(move, `ход ${hint.from}${hint.to}`).toBeDefined();
      const [best] = (await engine.analyse(fen, { depth: 14 })).lines;
      const after = new Chess(move!.after);
      if (after.isCheckmate()) return;
      const [reply] = (await engine.analyse(move!.after, { depth: 14 })).lines;
      expect(expectedPoints(best) - (1 - expectedPoints(reply))).toBeLessThan(0.06);
      expect(1 - expectedPoints(reply)).toBeGreaterThan(0.6);
    });
    it(`${lesson.name}: у каждой ступени хватает задач`, async () => {
      const puzzles = await loadPuzzles(lesson.id);
      LESSON_STEPS.forEach((_, step) => {
        const items = puzzles.filter(({ rating }) => lessonStep(rating) === step);
        expect(items.length, `ступень ${step + 1}`).toBeGreaterThanOrEqual(LESSON_GOAL);
      });
      expect(puzzles.every(({ rating }) => rating >= 600 && rating <= 2200)).toBe(true);
    });
  }
});

describe("задачи", () => {
  const all = async () => {
    const lessons = (await Promise.all(LESSONS.map(({ id }) => loadPuzzles(id)))).flat();
    const ranks = (await Promise.all(RANKS.map((_, rank) => loadRank(rank)))).flat(2);
    return [...lessons, ...ranks, ...(await loadPlacement())];
  };

  it("ни одна не повторяется, и все решения возможны", async () => {
    const puzzles = await all();
    expect(new Set(puzzles.map(({ id }) => id)).size).toBe(puzzles.length);
    for (const { id, fen, moves } of puzzles) {
      const chess = new Chess(fen);
      const list = moves.split(" ");
      expect(list.length % 2, id).toBe(0);
      for (const uci of list) chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); // бросает ошибку
    }
  });

  it("лестница: по 20 задач, рейтинг растёт с каждым уровнем, темы разные и названы", async () => {
    const average = (list: { rating: number }[]) => list.reduce((sum, { rating }) => sum + rating, 0) / list.length;
    let before = 0;
    for (let level = 0; level <= LAST_LEVEL; level++) {
      const puzzles = (await loadRank(rankOf(level)))[level % RANK_LEVELS];
      const { from, to } = levelRange(level);
      expect(puzzles).toHaveLength(20);
      expect(puzzles.every(({ rating }) => rating >= from && rating < to), `уровень ${level}`).toBe(true);
      expect(average(puzzles)).toBeGreaterThan(before);
      before = average(puzzles);
      // Второй подход берёт вторую половину: она не должна быть труднее первой.
      expect(Math.abs(average(puzzles.slice(0, 10)) - average(puzzles.slice(10)))).toBeLessThan(10);
      expect(new Set(puzzles.map(({ theme }) => theme)).size).toBeGreaterThanOrEqual(7);
      expect(puzzles.every(({ theme }) => THEMES[theme])).toBe(true);
    }
  });

  it("для подбора есть задачи любого рейтинга", async () => {
    const ratings = (await loadPlacement()).map(({ rating }) => rating);
    for (let rating = 600; rating < 2600; rating += 50) expect(ratings.filter((r) => r >= rating && r < rating + 50)).toHaveLength(4);
  });
});
