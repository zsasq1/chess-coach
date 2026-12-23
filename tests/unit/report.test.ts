import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lineToMoves, moveFromUci, spokenMove } from "@/lib/chess/notation";
import { explainMistake } from "@/lib/coach/facts";
import { TEXT_LIMIT } from "@/lib/coach/report-words";
import { CLASS_LABEL, isBad } from "@/lib/engine/classify";
import type { UciEngine } from "@/lib/engine/uci";
import { ungraded } from "@/lib/game/grade";
import { isHardToFind } from "@/lib/game/judge";
import { ratingFor } from "@/lib/game/rating";
import { bestLine, buildReport, showLine, signedScore, stepOf } from "@/lib/game/report";
import { fenBefore } from "@/lib/game/review";
import { SKILL_CATEGORY, SKILLS, skillOfMove } from "@/lib/game/skills";
import type { MoveRecord, SavedGame } from "@/lib/game/types";
import { nodeEngine } from "@/scripts/node-engine";

const load = (name: string): SavedGame => JSON.parse(readFileSync(`tests/fixtures/report-${name}.json`, "utf8"));
const GAMES = ["win", "loss", "long"].map(load);
const each = (check: (game: SavedGame, index: number, report: ReturnType<typeof buildReport>) => void) => {
  for (const game of GAMES) {
    const report = buildReport(game);
    game.moves.forEach((_, index) => check(game, index, report));
  }
};

describe("навыки", () => {
  it.each(SKILLS.map((skill) => [skill.id, skill] as const))("пример навыка %s показывает именно его", (id, { example }) => {
    expect(moveFromUci(example.fen, example.uci), "ход по правилам").not.toBeNull();
    expect(skillOfMove(example.fen, example.uci)).toBe(id);
  });
  it("в каждой категории от четырёх до семи навыков, названия не повторяются", () => {
    for (const category of Object.keys(SKILL_CATEGORY)) {
      const count = SKILLS.filter((skill) => skill.category === category).length;
      expect(count, category).toBeGreaterThanOrEqual(4);
      expect(count, category).toBeLessThanOrEqual(7);
    }
    expect(new Set(SKILLS.map((skill) => skill.title)).size).toBe(SKILLS.length);
  });
  it("взятие в ответ — не бесплатная фигура", () => {
    const chess = new Chess("4k3/8/2p5/1b6/8/8/4B3/4K3 b - - 0 1");
    const previous = chess.move("Bxe2");
    expect(skillOfMove(chess.fen(), "e1e2", { previous })).toBeNull();
    expect(skillOfMove(chess.fen(), "e1e2")).toBe("capture");
  });
});

describe("отчёт о партии", () => {
  it("точность совпадает с той, что сохранена в партии", () => {
    for (const game of GAMES) expect(buildReport(game).accuracy.player).toBe(game.accuracy);
  });
  it("точность, числа и рейтинг похожи на правду", () => {
    const [win, loss, long] = GAMES.map(buildReport);
    expect(win.accuracy.player!).toBeGreaterThan(95);
    expect(loss.accuracy.player!).toBeLessThan(90);
    expect(win.rating.player!).toBeGreaterThan(win.rating.coach!);
    expect(win.phases.endgame).toEqual({ player: null, coach: null });
    expect(long.phases.endgame.player).not.toBeNull();
    for (const [game, report] of GAMES.map((game) => [game, buildReport(game)] as const)) {
      const total = [report.counts.player, report.counts.coach].flatMap(Object.values).reduce((sum: number, n) => sum + (n as number), 0);
      expect(total).toBe(game.moves.length);
    }
  });
  it("очки навыков: от трёх до десяти, только за хорошие ходы ученика", () => {
    for (const game of GAMES) {
      const { skills } = buildReport(game);
      expect(skills.length).toBeGreaterThanOrEqual(3);
      expect(skills.length).toBeLessThanOrEqual(10);
      expect(new Set(skills.map((point) => point.index)).size).toBe(skills.length);
      for (const { index } of skills) {
        expect(game.moves[index].by).toBe("player");
        expect(isBad(game.moves[index].cls!) || game.moves[index].cls === "inaccuracy").toBe(false);
      }
    }
  });
  it("ключевые ходы идут по порядку, их не больше пятнадцати, конец книги и конец партии на месте", () => {
    for (const game of GAMES) {
      const { keys } = buildReport(game);
      expect(keys.length).toBeLessThanOrEqual(15);
      expect(keys).toEqual([...new Set(keys)].sort((a, b) => a - b));
      expect(keys).toContain(game.moves.length - 1);
      expect(keys).toContain(game.moves.findLastIndex((move) => move.cls === "book"));
    }
    expect(buildReport(GAMES[0]).keys).toEqual(expect.arrayContaining([24, 30]));
  });
  it("главная мысль зависит от того, как шла партия", () => {
    const [win, loss] = GAMES;
    const said = (game: SavedGame, change: Partial<SavedGame>) => buildReport({ ...game, ...change }).headline;
    const level = win.moves.map((move): MoveRecord => ({ ...move, white: 0.5, cls: "good", loss: 0.03 }));
    const texts = [
      said(win, {}), said(win, { moves: win.moves.slice(0, 13) }), said(win, { moves: level }), said(win, { outcome: null }),
      said(loss, {}), said(loss, { moves: loss.moves.slice(0, 13) }), said(loss, { moves: loss.moves.map((move, i) => (i === 20 ? { ...move, white: 0.1 } : move)) }),
      said(win, { outcome: "draw", moves: level }), said(win, { outcome: "draw" }), said(win, { outcome: "draw", reason: "Пат: ходов нет." }), said(loss, { outcome: "draw" }),
    ];
    expect(new Set(texts).size).toBe(texts.length);
    for (const text of texts) expect(text.length).toBeLessThan(TEXT_LIMIT);
  });
  it("рейтинг растёт вместе с точностью и держится в границах", () => {
    const ratings = Array.from({ length: 101 }, (_, accuracy) => ratingFor(accuracy)!);
    expect(ratings).toEqual([...ratings].sort((a, b) => a - b));
    expect([ratings[0], ratings[100]]).toEqual([100, 2400]);
    expect(ratings.every((rating) => rating % 50 === 0)).toBe(true);
    expect(buildReport({ ...GAMES[0], moves: GAMES[0].moves.slice(0, 12) }).rating).toEqual({ player: null, coach: null });
  });
});

describe("слова о ходах", () => {
  it("помещаются в облачко и не ломаются", () => {
    each((game, index, report) => {
      const { title, text } = stepOf(game, report, index);
      expect(text.length, text).toBeLessThanOrEqual(TEXT_LIMIT);
      expect(title.length, title).toBeLessThanOrEqual(50);
      expect(title).toContain(CLASS_LABEL[game.moves[index].cls!].toLowerCase());
      expect(title + text).not.toMatch(/undefined|null|NaN|[♔-♟]/);
    });
  });
  it("в плохих ходах лучший не назван, а о своих ошибках тренер говорит сам", () => {
    each((game, index, report) => {
      const move = game.moves[index];
      if (!isBad(move.cls!) && move.cls !== "inaccuracy") return;
      const { text, best } = stepOf(game, report, index);
      if (best) expect(text).not.toContain(spokenMove(moveFromUci(fenBefore(game, index), best)!));
      if (move.by === "coach") expect(text, text).not.toMatch(/Я отвечу|я могу забрать|[Мм]ой сильный ответ|у меня появляется/);
      else expect(text, text).not.toMatch(/Ты можешь ответить|Тут я|Я подставил/);
    });
  });
  it("«Показать», «Ещё раз» и «Лучший» доступны, только когда есть зачем", () => {
    const [win] = GAMES;
    const report = buildReport(win);
    expect(stepOf(win, report, 0)).toMatchObject({ canShow: false, canRetry: false, best: null });
    expect(stepOf(win, report, 24)).toMatchObject({ cls: "brilliant", canShow: true, mood: "brilliant" });
    expect(stepOf(win, report, win.moves.length - 1)).toMatchObject({ canShow: false, best: null, score: "мат", mood: "champion" });
    expect(stepOf(win, report, -1).title).toBe("Начало партии");
    each((game, index, own) => {
      const step = stepOf(game, own, index);
      if (step.canRetry) expect([game.moves[index].by, step.best !== null]).toEqual(["player", true]);
    });
  });
  it("оценка со знаком с точки зрения белых", () => {
    expect(signedScore({ white: 0.6, score: "1.1" })).toBe("+1.1");
    expect(signedScore({ white: 0.4, score: "1.1" })).toBe("−1.1");
    expect(signedScore({ white: 0.5, score: "0.0" })).toBe("0.0");
    expect(signedScore({ white: 1, score: "мат" })).toBe("мат");
  });
});

describe("варианты на доске", () => {
  let engine: UciEngine;
  beforeAll(async () => { engine = await nodeEngine(); });
  afterAll(() => engine.close());

  it("вариант возможен по правилам, короткий и с подписью", async () => {
    const [win, , long] = GAMES;
    for (const [game, index] of [[win, 11], [win, 24], [long, 19], [long, 41], [long, 84], [long, 91]] as const) {
      for (const line of [await showLine(game, index, engine), await bestLine(game, index, engine)]) {
        expect(line).not.toBeNull();
        expect(line!.moves.length).toBeLessThanOrEqual(5);
        expect(lineToMoves(line!.fen, line!.moves)).toHaveLength(line!.moves.length);
        expect(line!.text.length, line!.text).toBeLessThanOrEqual(TEXT_LIMIT);
      }
    }
  });
  it("слова совпадают с доской: жертва ферзя кончается матом, вилка — ладьёй", async () => {
    const [win, , long] = GAMES;
    expect((await showLine(win, 30, engine))!.text).toBe("Конь бьёт на b8, и ты ставишь мат ладьёй на d8.");
    // 91…Kg8 вместо 91…Bg4+ с нападением на короля e2 и ладью h5.
    const fork = (await bestLine(long, 91, engine))!;
    expect(fork.moves[0]).toBe("f5g4");
    expect(fork.text).toContain("нападает сразу на ладью h5 и короля e2");
  });
  it("«Лучший» начинается с того же хода, что на стрелке", async () => {
    const [, loss] = GAMES;
    const report = buildReport(loss);
    const index = loss.moves.findIndex((_, i) => stepOf(loss, report, i).best);
    expect((await bestLine(loss, index, engine))!.moves[0]).toBe(stepOf(loss, report, index).best);
  });
  it("тренер объясняет свою ошибку от своего лица", async () => {
    const fen = "rnbqkbnr/ppp1ppp1/7p/3p4/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 3";
    const after = new Chess(fen);
    after.move("Ng5");
    const [before, reply] = [await engine.analyse(fen, { multiPv: 3, depth: 12 }), await engine.analyse(after.fen(), { depth: 12 })];
    expect(explainMistake(fen, "f3g5", before, reply, { by: "coach" }).notes[0]).toBe("Я подставил коня g5: его можно забрать пешкой.");
  });
});

describe("оценка ходов", () => {
  it("ошибка без объяснения считается неоценённой", () => {
    const [win] = GAMES;
    expect(ungraded(win)).toEqual([]);
    const moves = win.moves.map((move, i) => (i === 3 ? { ...move, cls: undefined } : i === 11 ? { ...move, cls: "mistake" as const, notes: undefined } : move));
    expect(ungraded({ ...win, moves })).toEqual([3, 11]);
  });
  it("сложный ход: соблазнительное взятие слабее тихого хода", () => {
    // Ладья может забрать коня a5, но тогда чёрные ставят мат по первой линии.
    const fen = "3r2k1/5ppp/8/n7/8/8/5PPP/R5K1 w - - 0 1";
    const line = (uci: string, cp: number) => ({ depth: 10, cp, mate: null, pv: [uci] });
    expect(isHardToFind(fen, "g2g3", [line("g2g3", 0), line("a1a5", -900)])).toBe(true);
    expect(isHardToFind(fen, "a1a5", [line("a1a5", 300), line("g2g3", 0)])).toBe(false);
  });
});
