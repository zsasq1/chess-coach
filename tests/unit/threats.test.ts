import { Chess, type Color, type Square } from "chess.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadThreats, THREAT_STEPS, type Threat } from "@/data/threats";
import { moveFromUci } from "@/lib/chess/notation";
import { other } from "@/lib/chess/pieces";
import { gamePhase, withTurn } from "@/lib/chess/tactics";
import { mentions, possibleMentions } from "@/lib/coach/validate";
import { expectedPoints } from "@/lib/engine/score";
import type { EngineLine, UciEngine } from "@/lib/engine/uci";
import { LESSON_GOAL } from "@/lib/game/levels";
import { NO_THREATS, solveThreat, suggestThreats, threatsNote } from "@/lib/training/threats";
import { answerMistake, explainAnswer, explainMiss, explainThreat, parseLine, threatKind } from "@/lib/training/threatWords";
import { nodeEngine } from "@/scripts/node-engine";

const steps = await Promise.all(THREAT_STEPS.map((_, step) => loadThreats(step)));
const first = (line: string): string => line.split(" ")[0];
const value = ({ cp, mate }: EngineLine): number => (mate === null ? cp! : mate > 0 ? 10_000 - mate : -10_000 - mate);

/** Позиция, где ходит ученик, и она же, если бы он пропустил ход. */
function open({ fen, move }: Threat) {
  const setup = moveFromUci(fen, move)!;
  return { setup, fen: setup.after, passed: withTurn(setup.after, setup.color)!.fen(), side: other(setup.color) };
}
const attacker = (threat: Threat): string => new Chess(open(threat).passed).get(parseLine(threat.threats[0]).pv[0].slice(0, 2) as Square)!.type;

describe("прогресс", () => {
  it("решённая позиция попадает в свою ступень один раз", () => {
    const once = solveThreat(NO_THREATS, 2, "a");
    expect(once).toEqual({ solved: [[], [], ["a"]] });
    expect(solveThreat(solveThreat(once, 0, "b"), 2, "a")).toEqual({ solved: [["b"], [], ["a"]] });
  });
  it("в списке уроков — сколько решено", () => {
    expect(threatsNote(NO_THREATS)).toBeNull();
    expect(threatsNote({ solved: [["a", "b"], [], ["c"]] })).toBe("Решено: 3");
  });
  it("открывается самая высокая начатая ступень, а пройденная уступает следующей", () => {
    expect(suggestThreats([0, 0, 0, 0])).toBe(0);
    expect(suggestThreats([3, 0, 1, 0])).toBe(2);
    expect(suggestThreats([LESSON_GOAL, 0, 0, 0])).toBe(1);
    expect(suggestThreats([0, 0, 0, LESSON_GOAL])).toBe(3);
  });
});

describe("позиции", () => {
  it("на каждой ступени их хватает, они разные и идут от простых к трудным", () => {
    const ids = steps.flat().map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    const average = (list: Threat[]) => list.reduce((sum, { rating }) => sum + rating, 0) / list.length;
    steps.forEach((list, step) => {
      const name = `ступень ${step + 1}`;
      expect(list.length, name).toBeGreaterThanOrEqual(24);
      expect(list.map(({ rating }) => rating), name).toEqual(list.map(({ rating }) => rating).sort((a, b) => a - b));
      const white = list.filter((threat) => open(threat).side === "w").length;
      expect(Math.abs(white - list.length / 2), `${name}: белыми ${white}`).toBeLessThanOrEqual(2);
      expect(new Set(list.map(attacker)).size, `${name}: чем бьёт тренер`).toBeGreaterThanOrEqual(4);
      expect(new Set(list.map((threat) => gamePhase(new Chess(open(threat).fen)))).size, `${name}: стадии партии`).toBe(3);
    });
    expect(average(steps[3])).toBeGreaterThan(Math.max(...steps.slice(0, 3).map(average)) + 100);
  });

  it("угроза та, что обещает ступень", () => {
    const kinds = steps.map((list) => new Set(list.map((threat) => threatKind(open(threat).passed, threat.threats[0]))));
    expect([...kinds[0]]).toEqual(["take"]);
    expect([...kinds[1]]).toEqual(["mate"]);
    expect(kinds[2].has("fork") && kinds[2].size > 1 && !kinds[2].has("take") && !kinds[2].has("mate")).toBe(true);
    expect(kinds[3].has("take") && kinds[3].has("mate") && kinds[3].size > 2).toBe(true);
  });

  it("каждый ход ученика записан ровно один раз, все ходы возможны", () => {
    for (const threat of steps.flat()) {
      const { fen, passed } = open(threat);
      expect(new Chess(fen).isCheck(), threat.id).toBe(false);
      const known = [...threat.answers.map(first), ...threat.passable, ...threat.mistakes.map(first)].sort();
      expect(known, threat.id).toEqual(new Chess(fen).moves({ verbose: true }).map(({ lan }) => lan).sort());
      expect(threat.mistakes.length, threat.id).toBeGreaterThanOrEqual(5);
      const coach = new Chess(passed).moves({ verbose: true }).map(({ lan }) => lan);
      const strong = [...threat.threats.map((line) => parseLine(line).pv[0]), ...threat.weaker];
      expect(new Set(strong).size, threat.id).toBe(strong.length);
      for (const uci of strong) expect(coach, threat.id).toContain(uci);
    }
  });
});

describe("слова тренера", () => {
  /** Все реплики позиции и доски, о которых они говорят. */
  function* sayings(threat: Threat): Generator<[string, string[]]> {
    const { fen, passed } = open(threat);
    for (const line of threat.threats) {
      const uci = parseLine(line).pv[0];
      yield [explainThreat(passed, line), [passed, moveFromUci(passed, uci)!.after]];
      for (const [answer, next] of threat.answers.map((text) => text.split(" "))) {
        const after = moveFromUci(fen, answer)!.after;
        const carried = moveFromUci(after, uci)?.after;
        yield [explainAnswer(fen, answer, passed, line, line === threat.threats[0] ? next : undefined), [fen, after, ...(carried ? [carried] : [])]];
      }
    }
    const strong = threat.threats.map((line) => parseLine(line).pv[0]);
    for (const { lan } of new Chess(passed).moves({ verbose: true })) {
      if (!strong.includes(lan)) yield [explainMiss(passed, lan, threat.weaker.includes(lan)), [passed]];
    }
    for (const mistake of threat.mistakes) {
      const uci = first(mistake);
      const { reply, notes } = answerMistake(fen, uci, mistake.slice(uci.length + 1));
      yield [notes.slice(0, 2).join(" "), [fen, reply.before, reply.after]];
    }
  }

  steps.forEach((list, step) =>
    it(`ступень ${step + 1}: каждая фигура стоит там, где сказано`, () => {
      for (const threat of list) {
        for (const [text, fens] of sayings(threat)) {
          expect(text, threat.id).toMatch(/^[А-ЯЁ][^«»]*[.!]$/);
          expect(text, threat.id).not.toMatch(/undefined|null|NaN| {2}|Большого выигрыша/);
          const boards = fens.map((fen) => new Chess(fen));
          // Обычно фигура уже стоит на этом поле. Если нет, она должна уметь туда пойти.
          const moving = mentions(text).filter(({ piece, square }) => boards.every((board) => board.get(square as Square)?.type !== piece));
          if (moving.length) expect([...possibleMentions(fens)], `${threat.id}: ${text}`).toEqual(expect.arrayContaining(moving.map(({ piece, square }) => piece + square)));
        }
      }
    }, 60_000),
  );

  it("вилка и сквозной удар называют то, что тренер потом заберёт", () => {
    for (const threat of steps.flat()) {
      const { passed } = open(threat);
      for (const line of threat.threats) {
        const kind = threatKind(passed, line);
        expect(kind, threat.id).not.toBeNull();
        if (kind !== "fork" && kind !== "skewer") continue;
        expect(explainThreat(passed, line), threat.id).toContain(parseLine(line).pv[2].slice(2, 4));
      }
    }
  });
});

describe("проверка движком", () => {
  let engine: UciEngine;
  beforeAll(async () => { engine = await nodeEngine(); });
  afterAll(() => engine.close());
  const look = async (fen: string, depth: number, multiPv = 1) => (await engine.analyse(fen, { depth, multiPv })).lines;

  steps.forEach((list, step) =>
    it(`ступень ${step + 1}: угроза настоящая, верные ответы её отражают, неверные нет`, async () => {
      for (const threat of list) {
        const { setup, fen, passed, side } = open(threat);
        const [best] = await look(fen, 12);
        expect(best.mate, threat.id).toBeNull();
        expect(expectedPoints(best), `${threat.id}: позиция не проиграна`).toBeGreaterThan(0.33);

        // Если пропустить ход, тренер многое выигрывает, и остальные его ходы заметно слабее.
        const strong = threat.threats.map((line) => parseLine(line).pv[0]);
        const lead = (lines: EngineLine[]): number => {
          const rest = lines.find(({ pv }) => !strong.includes(pv[0]));
          return rest ? value(lines[0]) - value(rest) : Infinity;
        };
        let lines = await look(passed, 10, strong.length + 1);
        // Мат сильнее любого другого хода, даже если тот тоже ведёт к мату, но позже.
        const margin = lines[0].mate === null ? 50 : 0;
        if (lead(lines) <= margin) lines = await look(passed, 14, strong.length + 1);
        expect(value(lines[0]) + value(best), `${threat.id}: угроза`).toBeGreaterThan(150);
        expect(strong, threat.id).toContain(lines[0].pv[0]);
        expect(lead(lines), `${threat.id}: другой ход не хуже`).toBeGreaterThan(margin);

        // До последнего хода тренера этого удара не было или он давал меньше.
        const early = moveFromUci(withTurn(setup.before, setup.color as Color)!.fen(), strong[0]);
        if (early) expect(early.san, threat.id).not.toContain("#");

        /** Сколько шансов теряет ход. Беглая оценка неточна, поэтому всё сомнительное смотрим глубже. */
        const loss = async (uci: string, clear: (loss: number) => boolean): Promise<number> => {
          const after = new Chess(moveFromUci(fen, uci)!.after);
          if (after.isCheckmate()) return 0;
          const quick = expectedPoints(best) + expectedPoints((await look(after.fen(), 10))[0]) - 1;
          return clear(quick) ? quick : expectedPoints((await look(fen, 19))[0]) + expectedPoints((await look(after.fen(), 19))[0]) - 1;
        };
        for (const uci of threat.answers.map(first)) {
          expect(await loss(uci, (now) => now < 0.12), `${threat.id}: верный ответ ${uci} за ${side}`).toBeLessThan(0.16);
        }
        // Ошибок много, проверяем три из разных мест списка.
        for (const part of [0, 0.4, 0.8]) {
          const uci = first(threat.mistakes[Math.floor(threat.mistakes.length * part)]);
          expect(await loss(uci, (now) => now > 0.12), `${threat.id}: неверный ответ ${uci} за ${side}`).toBeGreaterThan(0.08);
        }
      }
    }, 120_000),
  );
});
