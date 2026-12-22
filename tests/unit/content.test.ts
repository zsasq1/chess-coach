import { Chess, type Square } from "chess.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LESSONS, loadPuzzles } from "@/data/lessons";
import { COURSES } from "@/data/openings";
import { possibleMentions, mentions } from "@/lib/coach/validate";
import { expectedPoints } from "@/lib/engine/score";
import type { UciEngine } from "@/lib/engine/uci";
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
    it(`${lesson.name}: задачи загружаются`, async () => {
      const puzzles = await loadPuzzles(lesson.id);
      expect(puzzles.length).toBeGreaterThanOrEqual(60);
      expect(new Set(puzzles.map((p) => p.id)).size).toBe(puzzles.length);
      expect(puzzles.every((p) => p.moves.split(" ").length % 2 === 0)).toBe(true);
    });
  }
});
