import { readFileSync } from "node:fs";
import type { Move } from "chess.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { judgeRetry } from "@/components/review/retry";
import { moveFromUci } from "@/lib/chess/notation";
import { explainMistake } from "@/lib/coach/facts";
import { reviewPrompt, reviewSystem } from "@/lib/coach/prompt";
import { lineStory, TEXT_LIMIT } from "@/lib/coach/report-words";
import { reviewRequest } from "@/lib/coach/schema";
import { isBad } from "@/lib/engine/classify";
import type { EngineLine, UciEngine } from "@/lib/engine/uci";
import { gradeGame, gradeMove } from "@/lib/game/grade";
import { headlineOf } from "@/lib/game/headline";
import { bestLine, buildReport, showLine, stepOf } from "@/lib/game/report";
import { fenBefore, ownSummary, reviewInput, rivalName } from "@/lib/game/review";
import type { SavedGame } from "@/lib/game/types";
import { nodeEngine } from "@/scripts/node-engine";

const read = <T>(name: string): T => JSON.parse(readFileSync(`tests/fixtures/${name}.json`, "utf8"));
const GAMES = ["win", "loss", "long"].map((name) => read<SavedGame>(`report-${name}`));
const NO_BOOK = { has: () => false, name: () => null };

type By = "player" | "coach";
type Case = { fen: string; uci: string; by: By; missed: boolean; before: EngineLine; after: EngineLine };
const line = (pv: string): EngineLine => ({ depth: 12, cp: 300, mate: null, pv: pv.split(" ") });
/** Ошибки из настоящих слабых партий: в них встречаются почти все виды объяснений. Ниже — те, что не встретились. */
const CASES: Case[] = [
  ...read<Case[]>("mistakes"),
  { fen: "1n2k3/8/8/8/3P4/8/8/3BK3 b - - 0 1", uci: "b8c6", by: "coach", missed: false, before: line("e8d7"), after: line("d1a4 e8d7 d4d5 d7d6 d5c6") },
  { fen: "8/8/P5k1/7p/8/8/8/4K3 b - - 0 1", uci: "h5h4", by: "coach", missed: false, before: line("g6f7"), after: line("a6a7 h4h3 a7a8q") },
  { fen: "8/8/P5k1/8/8/8/8/4K3 w - - 0 1", uci: "e1d1", by: "coach", missed: true, before: line("a6a7 g6f6 a7a8q"), after: line("g6f6") },
  { fen: "8/P5k1/8/8/8/8/8/4K3 w - - 0 1", uci: "a7a8n", by: "coach", missed: false, before: line("a7a8q"), after: line("g7f7") },
];
const BOTH: By[] = ["player", "coach"];
const explain = ({ fen, uci, missed, before, after }: Case, by: By, bot?: boolean): string[] =>
  explainMistake(fen, uci, { fen, best: null, lines: [before] }, { fen: moveFromUci(fen, uci)!.after, best: null, lines: [after] }, { by, bot, missed }).notes;

/** Тренер о сопернике-боте не говорит «я»: ни местоимениями, ни глаголами. И себя соперником не называет. */
const OWN_VOICE =
  /(?<![а-яё])(?:я|меня|мне|мной|мо(?:й|я|ё|и|ю|его|ей|ему|им|их|ими|ём)|мы|нами?|тренер[а-яё]*|Виктор[а-яё]*|могу|отвечу|выиграю|проигрываю|выигрываю|забираю|отыгрываю|отдаю|теряю|ставлю|отвечаю|замечаю|угрожаю|готовлю|спешу|связываю|поборюсь|зевнул|ошибся|подставил|заметил|пропустил|увидел|помог|сыграл|отдал)(?![а-яё])/iu;
const clean = (text: string) => {
  expect(text).not.toMatch(OWN_VOICE);
  // Имя в речи не стоит: его пришлось бы склонять.
  expect(text).not.toMatch(/Гош|undefined|null|NaN/);
};

const ENDS: Partial<SavedGame>[] = [{ outcome: "win" }, { outcome: "loss" }, { outcome: "draw" }, { outcome: "draw", reason: "Пат: ходов нет." }, { outcome: null }];
/** Мысли о партии при разных итогах и разном ходе борьбы. */
function headlines(game: SavedGame): string[] {
  const level = game.moves.map((move) => ({ ...move, white: 0.5, cls: "good" as const, loss: 0.03 }));
  const messy = game.moves.map((move, i) => ({ ...move, white: 0.5, cls: i % 4 < 2 ? ("mistake" as const) : ("good" as const), loss: i % 4 < 2 ? 0.2 : 0.01 }));
  const lagging = game.moves.map((move) => ({ ...move, white: 0.5, cls: "good" as const, loss: move.by === "player" ? 0.09 : 0.01 }));
  const swinging = game.moves.map((move, i) => ({ ...move, white: i % 2 ? 0.95 : 0.05 }));
  const late = game.moves.map((move, i) => ({ ...move, white: 0.5, cls: i >= 20 && i % 4 < 2 ? ("mistake" as const) : ("good" as const), loss: i >= 20 && i % 4 < 2 ? 0.2 : 0 }));
  const neat = game.moves.map((move) => ({ ...move, white: 0.5, cls: "good" as const, loss: move.by === "player" ? 0 : 0.05 }));
  return [game.moves, game.moves.slice(0, 13), level, messy, lagging, swinging, late, neat].flatMap((moves) => {
    const report = buildReport({ ...game, moves });
    return ENDS.map((end) => headlineOf({ ...game, ...end, moves }, report));
  });
}

/** Всё, что тренер говорит о партии без движка. */
function spoken(game: SavedGame): string[] {
  const report = buildReport(game);
  const steps = game.moves.map((_, index) => stepOf(game, report, index));
  return [...new Set(headlines(game)), ...steps.map(({ title, text, mood }) => `${title}. ${text} [${mood}]`), ...Object.values(ownSummary(game))];
}

it("партия с тренером звучит как раньше, слово в слово", async () => {
  const words = [...GAMES.flatMap((game) => [`# ${game.id}`, ...spoken(game)]), "# ошибки", ...CASES.flatMap((item) => BOTH.map((by) => explain(item, by).join(" ")))];
  // Слова изменены нарочно — обнови образец: npx vitest run botreport -u
  await expect(words.join("\n")).toMatchFileSnapshot("../fixtures/coach-words.txt");
});

describe("партия с ботом", () => {
  let engine: UciEngine;
  /** Те же партии, но сыгранные с ботом: ошибки объяснены заново. */
  let games: SavedGame[];
  beforeAll(async () => {
    engine = await nodeEngine();
    games = [];
    for (const game of GAMES) {
      const moves = game.moves.map((move) => (isBad(move.cls!) ? { ...move, notes: undefined } : move));
      games.push({ ...game, bot: "gosha", moves: await gradeGame({ ...game, bot: "gosha", moves }, { engine, book: NO_BOOK }) });
    }
  }, 60_000);
  afterAll(() => engine.close());

  it("во всём отчёте соперник — «соперник», а не «я»", () => {
    const words = games.flatMap(spoken);
    words.forEach(clean);
    expect(words.join(" ")).toMatch(/Соперник забирает твоего|Соперник подставляет/);
    for (const game of games) {
      reviewInput(game).moments.flatMap(({ notes }) => notes).forEach(clean);
      const report = buildReport(game);
      for (const index of game.moves.keys()) expect(stepOf(game, report, index).text.length).toBeLessThanOrEqual(TEXT_LIMIT);
    }
  });

  it("любая ошибка объяснена без «я», чья бы она ни была", () => {
    for (const item of CASES) for (const by of BOTH) explain(item, by, true).forEach(clean);
    const all = CASES.flatMap((item) => BOTH.map((by) => explain(item, by, true).join(" "))).join("\n");
    for (const words of [
      "Соперник может связать коня c6 и потом выиграть материал.",
      "Соперник может ответить: пешка a7, и потом провести пешку в ферзи.",
      "Здесь пешка соперника могла пройти в ферзи.",
      "Превращать пешку сопернику стоило в другую фигуру.",
    ]) expect(all).toContain(words);
  });

  it("варианты «Показать» и «Лучший» — тоже", async () => {
    for (const { fen, uci, by, before, after } of CASES) {
      const played = moveFromUci(fen, uci)!;
      const color = by === "player" ? played.color : played.color === "w" ? "b" : "w";
      for (const [start, found] of [[fen, before], [played.after, after]] as const) {
        for (const hero of BOTH) for (const points of [0.97, 0.8, 0.6, 0.5, 0.2]) {
          const story = lineStory(start, found, hero, color, points, null, true);
          if (story) clean(story.text);
        }
      }
    }
    const [win, , long] = games;
    for (const [game, index] of [[win, 11], [win, 24], [long, 19], [long, 91]] as const) {
      for (const story of [await showLine(game, index, engine), await bestLine(game, index, engine)]) clean(story!.text);
    }
  });

  it("новая попытка и оценка хода во время партии — тоже", async () => {
    const long = games[2];
    const index = long.moves.findIndex((move) => move.by === "player" && move.cls === "blunder");
    const fen = fenBefore(long, index);
    const before = await engine.analyse(fen, { multiPv: 3, depth: 12 });
    const verdict = await judgeRetry({
      engine, fen, move: moveFromUci(fen, "h7h6") as Move, before, best: null, was: "0.0", bot: true, signal: new AbortController().signal,
    });
    expect(verdict.good).toBe(false);
    clean(verdict.text);
    const { notes } = await gradeMove({ ...long, moves: long.moves.slice(0, index + 1) }, index, { engine, book: NO_BOOK });
    expect(notes!.join(" ")).toMatch(/оперник/);
    notes!.forEach(clean);
  });

  it("лицо тренера: за бота он не торжествует", () => {
    const [win, loss] = games;
    expect([buildReport(loss).mood, buildReport(GAMES[1]).mood]).toEqual(["love", "checkmate"]);
    expect(buildReport(win).mood).toBe("champion");
    expect(stepOf(loss, buildReport(loss), loss.moves.length - 1).mood).toBe("sigh");
  });

  it("ИИ знает, что играл бот, а о партии с тренером ничего нового ему не говорят", () => {
    const [game] = games;
    const input = reviewInput(game);
    expect(reviewRequest.parse(input)).toMatchObject({ bot: true });
    expect(reviewPrompt(input)).toContain('"соперник":"бот"');
    expect(reviewPrompt({ ...input, outcome: "loss" })).toContain("победил бот");
    expect(reviewSystem(true)).toContain("играл партию против бота");
    expect(reviewSystem(true)).not.toMatch(/Ты сам играешь|тренер и соперник/);
    expect(reviewInput(GAMES[0])).not.toHaveProperty("bot");
    expect(reviewPrompt(reviewInput(GAMES[0]))).not.toContain("соперник");
    expect(reviewSystem()).toContain("Ты сам играешь партию против ученика");
  });

  it("бота могли убрать из списка: имя всё равно есть", () => {
    expect([rivalName("gosha"), rivalName("nobody")]).toEqual(["Гоша", "Бот"]);
  });
});
