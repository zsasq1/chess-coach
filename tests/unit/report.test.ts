import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lineToMoves, moveFromUci, spokenMove } from "@/lib/chess/notation";
import { explainMistake } from "@/lib/coach/facts";
import { lineStory, moveWords, TEXT_LIMIT } from "@/lib/coach/report-words";
import { CLASS_LABEL, isBad } from "@/lib/engine/classify";
import type { UciEngine } from "@/lib/engine/uci";
import { ungraded } from "@/lib/game/grade";
import { isHardToFind, judgeMove } from "@/lib/game/judge";
import { gameRating, ratingFor } from "@/lib/game/rating";
import { bestLine, buildReport, showLine, signedScore, stepOf, type Report } from "@/lib/game/report";
import { fenBefore } from "@/lib/game/review";
import { judgeRetry } from "@/components/review/retry";
import { SKILL_CATEGORY, SKILLS, skillOfMove } from "@/lib/game/skills";
import type { MoveRecord, SavedGame } from "@/lib/game/types";
import { nodeEngine } from "@/scripts/node-engine";

const load = (name: string): SavedGame => JSON.parse(readFileSync(`tests/fixtures/report-${name}.json`, "utf8"));
const GAMES = ["win", "loss", "long"].map(load);
const REPORTS = GAMES.map(buildReport);
const each = (check: (game: SavedGame, index: number, report: Report) => void) =>
  GAMES.forEach((game, n) => game.moves.forEach((_, index) => check(game, index, REPORTS[n])));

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
    GAMES.forEach((game, n) => expect(REPORTS[n].accuracy.player).toBe(game.accuracy));
  });
  it("точность, числа и рейтинг похожи на правду", () => {
    const [win, loss, long] = REPORTS;
    expect(win.accuracy.player!).toBeGreaterThan(95);
    expect(loss.accuracy.player!).toBeLessThan(90);
    expect(win.rating.player!).toBeGreaterThan(win.rating.coach!);
    expect(win.phases.endgame).toEqual({ player: null, coach: null });
    expect(long.phases.endgame.player).not.toBeNull();
    for (const [n, report] of REPORTS.entries()) {
      const total = [report.counts.player, report.counts.coach].flatMap(Object.values).reduce((sum: number, n) => sum + (n as number), 0);
      expect(total).toBe(GAMES[n].moves.length);
    }
  });
  it("очки навыков: от трёх до десяти, только за хорошие ходы ученика", () => {
    for (const [n, { skills }] of REPORTS.entries()) {
      const game = GAMES[n];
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
    for (const [n, { keys }] of REPORTS.entries()) {
      const game = GAMES[n];
      expect(keys.length).toBeLessThanOrEqual(15);
      expect(keys).toEqual([...new Set(keys)].sort((a, b) => a - b));
      expect(keys).toContain(game.moves.length - 1);
      expect(keys).toContain(game.moves.findLastIndex((move) => move.cls === "book"));
    }
    expect(REPORTS[0].keys).toEqual(expect.arrayContaining([24, 30]));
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
  it("разгром: рейтинга нет, и равной борьбой он не назван", () => {
    const [, loss] = GAMES;
    const rout = { ...loss, moves: loss.moves.map((move, i): MoveRecord => (i < 6 ? { ...move, cls: "mistake", loss: 0.15 } : { ...move, cls: "good", loss: 0, white: loss.playerColor === "w" ? 0.02 : 0.98 })) };
    const { rating, headline } = buildReport(rout);
    expect(rating.player).toBeNull();
    expect(headline).not.toMatch(/почти равной/);
    const even = { ...loss, moves: loss.moves.map((move, i): MoveRecord => ({ ...move, white: 0.5, cls: i % 6 < 2 ? "mistake" : "good", loss: i % 6 < 2 ? 0.12 : 0.03 })) };
    expect(buildReport(even).headline).toMatch(/почти равной/);
  });
  it("за фигуры, отданные в проигранной позиции, звезду не дают", () => {
    const calm = { ...GAMES[2], moves: GAMES[2].moves.map((move): MoveRecord => ({ ...move, cls: "excellent", loss: 0, notes: undefined })) };
    const given = { ...calm, moves: calm.moves.map((move, i): MoveRecord => (i % 6 < 2 ? { ...move, cls: "inaccuracy", notes: ["Слон попадает под бой."] } : move)) };
    const grades = (game: SavedGame) => Object.values(buildReport(game).phases).map(({ player }) => player);
    expect(new Set(grades(calm))).toEqual(new Set(["best"]));
    expect(grades(given)).not.toContain("best");
  });
  it("рейтинг растёт вместе с точностью и держится в границах", () => {
    for (const side of ["player", "coach"] as const) {
      for (const level of [250, 700, 2000, 3000]) {
        const ratings = Array.from({ length: 101 }, (_, accuracy) => ratingFor(side, level, accuracy, 20));
        expect(ratings).toEqual([...ratings].sort((a, b) => a - b));
        expect(ratings[0]).toBeGreaterThanOrEqual(100);
        expect(ratings[100]).toBeLessThanOrEqual(Math.max(2400, level));
        expect(ratings.every((rating) => rating % 50 === 0)).toBe(true);
      }
    }
    const short = buildReport({ ...GAMES[0], moves: GAMES[0].moves.slice(0, 12) });
    expect(short.rating).toEqual({ player: null, coach: null });
  });
  it("обычная игра даёт рейтинг около своего уровня, а не вдвое выше", () => {
    // Точность 71 в борьбе — столько у людей с рейтингом 700 на chess.com. Раньше выходило 1300.
    expect(ratingFor("player", 700, 71, 20)).toBe(700);
    expect(ratingFor("player", 1000, 71, 20)).toBeLessThan(1000);
    expect(ratingFor("player", 400, 71, 20)).toBeGreaterThan(400);
    // Одна безошибочная партия не делает мастером, а проигрыш сильному боту — игроком его силы.
    expect(ratingFor("player", 700, 97, 20)).toBeLessThan(1600);
    expect(ratingFor("player", 3000, 71, 20)).toBeLessThan(1000);
    // Короткая партия говорит о силе меньше длинной.
    expect(ratingFor("player", 700, 80, 6)).toBeLessThan(ratingFor("player", 700, 80, 40));
    expect(ratingFor("coach", 3000, 99, 30)).toBe(3000);
  });
  it("отменённая ошибка рейтинг снижает, а ход по подсказке не повышает", () => {
    const [, , long] = GAMES;
    const own = long.moves.flatMap((move, i) => (move.by === "player" && move.cls !== "book" && i < 60 ? [i] : []));
    const change = (list: number[], extra: Partial<MoveRecord>) => ({ ...long, moves: long.moves.map((move, i): MoveRecord => (list.includes(i) ? { ...move, ...extra } : move)) });
    const even = long.moves[own[0]].white;
    const retried = change(own.slice(0, 5), { first: { cls: "blunder", loss: 0.35, white: even } });
    expect(gameRating(retried, "player")!).toBeLessThan(gameRating(long, "player")!);
    expect(gameRating(retried, "coach")).toBe(gameRating(long, "coach"));
    expect([buildReport(long).retried, buildReport(retried).retried]).toEqual([false, true]);
    // Точность в отчёте остаётся точностью сделанных ходов.
    expect(buildReport(retried).accuracy).toEqual(buildReport(long).accuracy);

    const hinted = change(own.slice(0, 5), { helped: true, cls: "best", loss: 0, white: 0.5 });
    const alone = change(own.slice(0, 5), { cls: "best", loss: 0, white: 0.5 });
    expect(gameRating(hinted, "player")!).toBeLessThan(gameRating(alone, "player")!);
    // Все ходы по подсказкам: судить не о чем.
    expect(gameRating(change(long.moves.map((_, i) => i), { helped: true }), "player")).toBeNull();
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
    const [report] = REPORTS;
    expect(stepOf(win, report, 0)).toMatchObject({ canShow: false, canRetry: false, best: null });
    expect(stepOf(win, report, 24)).toMatchObject({ cls: "brilliant", canShow: true, mood: "brilliant" });
    expect(stepOf(win, report, win.moves.length - 1)).toMatchObject({ canShow: false, best: null, score: "мат", mood: "champion" });
    expect(stepOf(win, report, -1).title).toBe("Начало партии");
    each((game, index, own) => {
      const step = stepOf(game, own, index);
      if (step.canRetry) expect([game.moves[index].by, step.best !== null]).toEqual(["player", true]);
    });
  });
  it("взятие с шахом, за которое отдана фигура, не сводится к «И это шах!»", () => {
    const fen = "r1bqkb1r/ppppnp1p/2n5/4p2p/2B1P3/5P1P/PPPP2P1/RNB1K1NR w KQkq - 1 6";
    expect(moveWords({ fen, uci: "c4f7", by: "coach", cls: "excellent", points: 0.03, bot: true })).toBe("Шах, но слона можно забрать.");
  });
  it("против голого короля о его пешках не говорят", () => {
    const words = (fen: string, uci: string) => moveWords({ fen, uci, by: "coach", cls: "excellent", points: 0.99, bot: true });
    expect(words("8/8/1kP5/BP6/3PP3/4Q1N1/P2K2PN/2R2B2 w - - 0 70", "e4e5")).toBe("Проходная пешка идёт вперёд, к последней линии.");
    expect(words("8/k1B5/2P5/1P2P3/3P2N1/8/P2K2P1/2R2B1N w - - 0 77", "g4f6")).toBe("Конь встаёт прочно: пешка его держит.");
    expect(words("8/p7/1kP5/BP6/3PP3/4Q1N1/P2K2PN/2R2B2 w - - 0 70", "e4e5")).toMatch(/твои пешки её уже не остановят/);
  });
  it("в варианте видно, о чьём ходе речь", () => {
    // 1. h3 g5? 2. d4: слова о ходе d4 стоят под заголовком «g5 — ошибка».
    const fen = "rnbqkbnr/pppppp1p/8/6p1/8/7P/PPPPPPP1/RNBQKBNR w KQkq - 0 2";
    const line = { pv: ["d2d4", "e7e6", "e2e4"], cp: 140, mate: null };
    expect(lineStory(fen, line, "coach", "b", 0.62, null, true, true)!.text).toBe("В ответ d4. Пешка занимает центр и открывает дорогу слону. Сопернику играть легче.");
    // Материал теряет ученик, а перевес у соперника.
    const poor = { pv: ["c8d7", "g4f5", "g6g5"], cp: -300, mate: null };
    const long = GAMES[2];
    expect(lineStory(fenBefore(long, 43), poor, long.moves[43].by, long.playerColor, 0.25, null, true)!.text).toBe("Тебе без потерь уже не обойтись. У соперника заметный перевес.");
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
    const [, report] = REPORTS;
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

  describe("отданная фигура в решённой позиции", () => {
    const line = (uci: string, score: { cp: number } | { mate: number }) => ({ depth: 12, cp: null, mate: null, ...score, pv: uci.split(" ") });
    const NO_BOOK = { has: () => false, name: () => null };
    /** Движок, который на любой вопрос отвечает этим вариантом. */
    const says = (answer: ReturnType<typeof line>) => ({ analyse: async (fen: string) => ({ fen, best: null, lines: [answer] }) }) as unknown as UciEngine;
    const judge = (fen: string, uci: string, lines: ReturnType<typeof line>[], answer: ReturnType<typeof line>) =>
      judgeMove({ engine: says(answer), fenBefore: fen, move: moveFromUci(fen, uci)!, before: { fen, best: null, lines }, previous: null, previousPoints: null, book: NO_BOOK, by: "player", bot: true });
    // Ферзя f5 можно было взять ладьёй, а слон просто ушёл.
    const queen = { fen: "1rb5/1p4k1/p2pp3/5Q1r/2PPP2P/4B1N1/PP3PPR/R3KBN1 b - - 3 23", lines: [line("h5f5 e4f5 e6f5", { cp: -2500 }), line("c8d7", { mate: -3 })], reply: line("g3h5 g7g8 f5f6 b8a8 f6g7", { mate: 3 }) };

    it("не взять ферзя — неточность, и об этом сказано", async () => {
      const { cls, loss, mistake } = await judge(queen.fen, "c8d7", queen.lines, queen.reply);
      expect(cls).toBe("inaccuracy");
      expect(loss).toBeLessThan(0.05);
      expect(mistake!.notes).toContain("У соперника можно было выгодно забрать ферзя f5.");
    });
    it("подставить слона — неточность, а равная по оценке жертва — нет", async () => {
      const fen = "rnb1kb1r/ppBp3p/4pn2/5p2/3P4/7P/PPP1PPP1/RN1QKBNR b KQkq - 0 5";
      const answer = line("b1a3 f6g4", { cp: 1800 });
      const poor = await judge(fen, "f8a3", [line("d7d6 c7b8", { cp: -980 }), line("f8a3", { cp: -1800 })], answer);
      expect([poor.cls, poor.mistake!.notes[0]]).toEqual(["inaccuracy", "Слон a3 попадает под бой: соперник может забрать его конём."]);
      expect((await judge(fen, "f8a3", [line("d7d6 c7b8", { cp: -980 }), line("f8a3", { cp: -1000 })], answer)).cls).toBe("excellent");
    });
    it("пропущенный мат в один ход отличным не назван", async () => {
      const fen = "6k1/5ppp/8/8/8/8/5PPP/3RQ1K1 w - - 0 1";
      const { cls, mistake } = await judge(fen, "h2h3", [line("d1d8", { mate: 1 }), line("h2h3", { mate: 2 })], line("h7h6 d1d8", { mate: -2 }));
      expect([cls, mistake!.notes.at(-1)]).toEqual(["inaccuracy", "В этой позиции был мат в 1 ход."]);
    });
    it("«Ещё раз» такой ход не засчитывает, а близкий к лучшему — да", async () => {
      const retry = (uci: string, lines = queen.lines) =>
        judgeRetry({ engine: says(queen.reply), fen: queen.fen, move: moveFromUci(queen.fen, uci)!, before: { fen: queen.fen, best: null, lines }, best: "h5f5", was: "+М3", bot: true, signal: new AbortController().signal });
      const poor = await retry("c8d7");
      expect(poor.good).toBe(false);
      expect(poor.title).toBe("Не совсем: неточность");
      // Потеря 0,04: обычный ход чуть слабее лучшего.
      expect(await retry("e6f5", [line("h5f5", { cp: 0 }), line("e6f5", { cp: -40 })])).toMatchObject({ good: true, cls: "good" });
    });
  });
});
