import { readFileSync } from "node:fs";
import { Chess, type Move } from "chess.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { judgeRetry } from "@/components/review/retry";
import { moveFromUci } from "@/lib/chess/notation";
import { loadBook } from "@/lib/chess/openings";
import { reviewPrompt, reviewSystem } from "@/lib/coach/prompt";
import { TEXT_LIMIT } from "@/lib/coach/report-words";
import { reviewRequest, type ReviewSummary } from "@/lib/coach/schema";
import { AbortedError, type UciEngine } from "@/lib/engine/uci";
import type { archive as Archive, arrive as Arrive, receiveArchive as Receive } from "@/lib/friends/archive";
import { toSaved } from "@/lib/friends/archive";
import type { gradeForReport as ForReport } from "@/lib/game/grading";
import type { Color, EndReason, GameOver, LiveGame, Me, ServerMessage } from "@/lib/friends/protocol";
import { gradeGame, ungraded } from "@/lib/game/grade";
import { headlineOf } from "@/lib/game/headline";
import { ratingFor } from "@/lib/game/rating";
import { bestLine, buildReport, showLine, stepOf, type Side } from "@/lib/game/report";
import { fenBefore, ownSummary, reviewInput, rivalOf } from "@/lib/game/review";
import { saveGame } from "@/lib/game/save";
import type { Puzzle, SavedGame } from "@/lib/game/types";
import { localFetch } from "@/lib/local/backend";
import { nodeEngine } from "@/scripts/node-engine";

const shared = vi.hoisted(() => ({
  engine: null as UciEngine | null,
  resets: 0,
  /** Что сайт спросил у сервера игр и чем тот ответит. */
  sent: [] as { t: string; after?: number }[],
  reply: (() => {}) as (message: { t: string; after?: number }) => void | Promise<void>,
  tables: { games: new Map(), puzzles: new Map(), values: new Map() } as Record<string, Map<unknown, unknown>>,
  marks: new Map<string, string>(),
}));
vi.mock("@/lib/engine/browser", () => ({ getEngine: () => shared.engine, resetEngine: () => void shared.resets++ }));
vi.mock("@/lib/friends/connection", () => ({
  send: async (message: { t: string }) => {
    shared.sent.push(message);
    await shared.reply(message);
  },
}));
// Настоящие ответы сайта без сервера, только вместо IndexedDB — обычная память.
vi.mock("@/lib/local/store", () => ({
  read: async (name: string, key: unknown) => structuredClone(shared.tables[name].get(key)),
  readAll: async (name: string) => structuredClone([...shared.tables[name].values()]),
  write: async (name: string, value: { id?: unknown }, key?: unknown) => void shared.tables[name].set(key ?? value.id ?? shared.tables[name].size + 1, structuredClone(value)),
  erase: async (name: string, key: unknown) => void shared.tables[name].delete(key),
}));

const read = (name: string): SavedGame => JSON.parse(readFileSync(`tests/fixtures/report-${name}.json`, "utf8"));
const NO_BOOK = { has: () => false, name: () => null };
const ANN = { id: "ann-0001", name: "Аня_2010", rating: 850 };
const TAG = { id: "tag-0002", name: "KnightRun", rating: 1010 };
const ME: Me = { ...ANN, games: 3 };
const ENDED = Date.UTC(2026, 11, 20, 18, 30);

function live(moves: string[], over: Partial<GameOver> | null = {}, patch: Partial<LiveGame> = {}): LiveGame {
  return {
    id: "game-00000001", white: ANN, black: TAG, time: { base: 600, inc: 5 }, rated: true, moves,
    clocks: { w: 1000, b: 1000, running: null }, firstMove: null, draw: null, away: { w: null, b: null }, startedAt: ENDED - 600_000,
    over: over && { winner: null, reason: "agreed", ratings: null, at: ENDED, ...over }, ...patch,
  };
}
const uciOf = (name: string): string[] => read(name).moves.map(({ uci }) => uci);
const until = (check: () => void) => vi.waitFor(check, { timeout: 60_000, interval: 10 });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const kept = (id = "game-00000001") => shared.tables.games.get(id) as SavedGame | undefined;
const puzzles = () => [...shared.tables.puzzles.values()] as Puzzle[];
const get = async (path: string) => (await localFetch(path, "GET", undefined)).json();

beforeAll(async () => {
  shared.engine = await nodeEngine();
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => localFetch(path, init?.method ?? "GET", init?.body && JSON.parse(init.body as string)));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => shared.marks.get(key) ?? null,
    setItem: (key: string, value: string) => void shared.marks.set(key, value),
  });
});
afterAll(() => {
  shared.engine?.close();
  vi.unstubAllGlobals();
});

describe("партия в том виде, в каком её хранит сайт", () => {
  it("со стороны белых и со стороны чёрных: каждый видит себя учеником, а друга — соперником", async () => {
    const game = live(["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "e1g1"], { winner: "b", reason: "time" });
    const book = await loadBook();
    const [white, black] = [toSaved(game, ANN.id, book), toSaved(game, TAG.id, book)];
    expect(white).toMatchObject({
      id: game.id, playerColor: "w", level: 1010, friend: { id: TAG.id, name: "KnightRun", myRating: 850, time: { base: 600, inc: 5 } },
      outcome: "loss", reason: "Время вышло.", accuracy: null, summary: null, chat: [], opening: "Итальянская партия", updatedAt: "2026-12-20T18:30:00.000Z",
    });
    expect(black).toMatchObject({
      id: game.id, playerColor: "b", level: 850, friend: { id: ANN.id, name: "Аня_2010", myRating: 1010 }, outcome: "win", reason: "У друга вышло время.", opening: "Итальянская партия",
    });
    expect(white.moves.map(({ san }) => san)).toEqual(["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "O-O"]);
    expect(white.moves.map(({ by }) => by).join()).toBe("player,coach,player,coach,player,coach,player");
    expect(black.moves.map(({ by }) => by).join()).toBe("coach,player,coach,player,coach,player,coach");
    const chess = new Chess();
    for (const move of white.moves) expect(chess.move(move.san).after).toBe(move.fen);
    // Оценок ещё нет: отчёт это видит и посчитает их.
    expect(ungraded(white)).toHaveLength(7);
  });

  it("превращение, рокировка и взятие на проходе проигрываются по записи сервера", () => {
    const moves = "e2e4 a7a5 e4e5 d7d5 e5d6 a5a4 d6c7 a4a3 c7b8n a3b2".split(" ");
    expect(toSaved(live(moves), ANN.id).moves.map(({ san }) => san)).toEqual(["e4", "a5", "e5", "d5", "exd6", "a4", "dxc7", "a3", "cxb8=N", "axb2"]);
  });

  it("любой конец партии назван по-русски, без рода и с нужной стороны", () => {
    const words = (reason: EndReason, winner: Color | null, me: string, clocks?: LiveGame["clocks"]) => {
      const { outcome, reason: text } = toSaved(live(["e2e4", "e7e5"], { reason, winner }, clocks && { clocks }), me);
      return `${outcome}: ${text}`;
    };
    const both = (reason: EndReason, winner: Color | null) => [words(reason, winner, ANN.id), words(reason, winner, TAG.id)];
    expect(both("mate", "w")).toEqual(["win: Мат.", "loss: Мат."]);
    expect(both("resign", "b")).toEqual(["loss: Партия закончилась сдачей.", "win: Сдача друга."]);
    expect(both("time", "w")).toEqual(["win: У друга вышло время.", "loss: Время вышло."]);
    expect(both("left", "w")).toEqual(["win: Друга долго не было на связи.", "loss: Тебя долго не было на связи."]);
    expect(both("stalemate", null)).toEqual(Array(2).fill("draw: Пат: ходов нет, но шаха тоже нет."));
    expect(both("repetition", null)[0]).toBe("draw: Позиция повторилась три раза.");
    expect(both("material", null)[0]).toBe("draw: Фигур не хватает, чтобы поставить мат.");
    expect(both("fifty", null)[0]).toBe("draw: Пятьдесят ходов без взятий и ходов пешками.");
    expect(both("agreed", null)[0]).toBe("draw: По взаимному согласию.");
    const flag = { w: 0, b: 5000, running: null };
    expect(words("time-material", null, ANN.id, flag)).toBe("draw: Время вышло, но другу нечем поставить мат.");
    expect(words("time-material", null, TAG.id, flag)).toBe("draw: У друга вышло время, но ставить мат нечем.");
    expect(both("aborted", null)[0]).toBe("null: null");
    // Идёт — итога нет.
    expect(toSaved(live(["e2e4"], null), ANN.id)).toMatchObject({ outcome: null, reason: null });
  });
});

/** Тренер о сопернике не говорит «я», а о друге — «бот». Имени в речи тоже нет: его пришлось бы склонять. */
const FOREIGN =
  /(?<![а-яё])(?:я|меня|мне|мной|мо(?:й|я|ё|и|ю|его|ей|ему|им|их|ими|ём)|мы|нами?|тренер[а-яё]*|Виктор[а-яё]*|бот[а-яё]*|могу|отвечу|выиграю|проигрываю|выигрываю|забираю|отыгрываю|отдаю|теряю|ставлю|отвечаю|замечаю|угрожаю|готовлю|спешу|связываю|поборюсь|зевнул|ошибся|подставил|заметил|пропустил|увидел|помог|сыграл|отдал|Аня|KnightRun)(?![а-яё])|undefined|null|NaN/iu;
const clean = (text: string) => expect(text).not.toMatch(FOREIGN);

describe("отчёт партии с другом", () => {
  /** Одна и та же партия на двух устройствах. */
  let pairs: [SavedGame, SavedGame][];
  const flip = (side: Side): Side => (side === "player" ? "coach" : "player");

  beforeAll(async () => {
    const book = await loadBook();
    pairs = [];
    for (const name of ["win", "long"]) {
      const game = live(uciOf(name), { winner: read(name).moves.length % 2 ? "w" : "b", reason: "mate" });
      const sides: SavedGame[] = [];
      for (const [i, person] of [ANN, TAG].entries()) {
        const saved = toSaved(game, person.id, book);
        // Второй движок перед этим занимался другим: на чистый поиск это влиять не должно.
        if (i) await shared.engine!.analyse(saved.moves[9].fen, { depth: 14, multiPv: 2 });
        const moves = await gradeGame(saved, { engine: shared.engine!, book });
        sides.push({ ...saved, moves, accuracy: buildReport({ ...saved, moves }).accuracy.player });
      }
      pairs.push(sides as [SavedGame, SavedGame]);
    }
  }, 120_000);

  it("числа у двух игроков сходятся: моя точность — это моя точность и у друга", () => {
    for (const [mine, his] of pairs) {
      const [a, b] = [buildReport(mine), buildReport(his)];
      for (const side of ["player", "coach"] as const) {
        expect(a.accuracy[side]).toBe(b.accuracy[flip(side)]);
        expect(a.counts[side]).toEqual(b.counts[flip(side)]);
        expect(a.rating[side], "рейтинг партии").toBe(b.rating[flip(side)]);
        for (const phase of ["opening", "tactics", "strategy", "endgame"] as const) expect(a.phases[phase][side], phase).toBe(b.phases[phase][flip(side)]);
      }
      expect(mine.moves.map(({ cls, white, score, best }) => [cls, white, score, best])).toEqual(his.moves.map(({ cls, white, score, best }) => [cls, white, score, best]));
      expect(a.rating.player).not.toBeNull();
      expect(a.rating.coach).not.toBeNull();
    }
  });

  it("обоих меряют по партиям людей и от рейтинга соперника", () => {
    const [[mine]] = pairs;
    // Ученик и друг сыграли одинаково точно: разница только в том, от чьего рейтинга отсчёт.
    const even = { ...mine, moves: mine.moves.map((move) => ({ ...move, cls: "good" as const, loss: 0.04, white: 0.5 })) };
    const { rating } = buildReport(even);
    const count = (side: Side) => even.moves.filter(({ by }) => by === side).length;
    const accuracy = buildReport(even).accuracy.player!;
    expect(rating.player).toBe(ratingFor("player", 1010, accuracy, count("player")));
    expect(rating.coach).toBe(ratingFor("player", 850, accuracy, count("coach")));
  });

  const ENDS: Partial<SavedGame>[] = [
    { outcome: "win" }, { outcome: "loss" }, { outcome: "draw" }, { outcome: "draw", reason: "Пат: ходов нет." },
    { outcome: "win", reason: "У друга вышло время." }, { outcome: "loss", reason: "Время вышло." },
    { outcome: "loss", reason: "Партия закончилась сдачей." }, { outcome: "win", reason: "Друга долго не было на связи." }, { outcome: "loss", reason: "Тебя долго не было на связи." },
  ];

  it("тренер нигде не говорит о ходах друга «я», не зовёт его ботом и не торжествует за него", async () => {
    const said: string[] = [];
    for (const game of pairs.flat()) {
      const report = buildReport(game);
      for (const index of game.moves.keys()) {
        const { title, text } = stepOf(game, report, index);
        said.push(title, text);
        expect(text.length).toBeLessThanOrEqual(TEXT_LIMIT);
      }
      const level = game.moves.map((move) => ({ ...move, white: 0.5, cls: "good" as const, loss: move.by === "player" ? 0.09 : 0.01 }));
      const swinging = game.moves.map((move, i) => ({ ...move, white: i % 2 ? 0.95 : 0.05 }));
      const messy = game.moves.map((move, i) => ({ ...move, white: 0.5, cls: i % 4 < 2 ? ("mistake" as const) : ("good" as const), loss: i % 4 < 2 ? 0.2 : 0.01 }));
      const neat = game.moves.map((move) => ({ ...move, white: 0.5, cls: "good" as const, loss: 0 }));
      for (const moves of [game.moves, game.moves.slice(0, 13), level, swinging, messy, neat]) {
        const other = buildReport({ ...game, moves });
        for (const end of ENDS) said.push(headlineOf({ ...game, ...end, moves }, other));
      }
      said.push(...Object.values(ownSummary(game)), ...reviewInput(game).moments.flatMap(({ notes }) => notes));
      for (const move of game.moves) said.push(...(move.notes ?? []));
    }
    said.forEach(clean);
    expect(said.join(" ")).toMatch(/Соперник/);

    const [, [mine]] = pairs;
    for (const index of [11, 24, 60, 91]) {
      for (const story of [await showLine(mine, index, shared.engine!), await bestLine(mine, index, shared.engine!)]) if (story) clean(story.text);
    }
    const bad = mine.moves.findIndex(({ cls, by }) => cls === "blunder" && by === "player");
    const fen = fenBefore(mine, bad);
    const verdict = await judgeRetry({
      engine: shared.engine!, fen, move: moveFromUci(fen, mine.moves[bad].uci) as Move, before: await shared.engine!.analyse(fen, { multiPv: 3, depth: 12 }), best: null, was: "0.0", bot: true, signal: new AbortController().signal,
    });
    clean(verdict.text);

    const [[won, lost]] = pairs;
    expect([buildReport(won).mood, buildReport(lost).mood]).toEqual(["champion", "love"]);
    expect(stepOf(lost, buildReport(lost), lost.moves.length - 1).mood).toBe("sigh");
  });

  it("партию решили часы: заголовок говорит об этом, а не о красивой победе", () => {
    const [[mine]] = pairs;
    const at = (white: number, end: Partial<SavedGame>) => {
      const game = { ...mine, ...end, moves: mine.moves.map((move) => ({ ...move, white, cls: "good" as const, loss: 0.01 })) };
      return headlineOf(game, buildReport(game));
    };
    expect(at(0.1, { outcome: "win", reason: "У друга вышло время." })).toMatch(/^Победу принесли часы/);
    expect(at(0.9, { outcome: "win", reason: "У друга вышло время." })).not.toMatch(/часы/);
    expect(at(0.9, { outcome: "loss", reason: "Время вышло." })).toMatch(/подвели часы/);
    expect(at(0.1, { outcome: "loss", reason: "Время вышло." })).not.toMatch(/часы/);
    // Сдача в хорошей позиции: перевес не «уходил понемногу».
    const resigned = { outcome: "loss", reason: "Партия закончилась сдачей." } as const;
    expect(at(0.8, resigned)).toMatch(/^Сдаваться было рано/);
    expect(at(0.1, resigned)).not.toMatch(/^Сдаваться/);
    expect(at(0.8, { ...resigned, friend: null }), "в партии с тренером слова прежние").not.toMatch(/^Сдаваться/);
    const calm = { ...mine, ...resigned, moves: mine.moves.map((move) => ({ ...move, white: 0.8, cls: "good" as const, loss: 0.01, notes: undefined })) };
    expect(ownSummary(calm).mistake).toBe("Серьёзных ошибок не было: партию решили не ходы.");
  });

  it("ИИ знает, что играл друг, но имени его не получает", () => {
    const [[game]] = pairs;
    const input = reviewInput(game);
    expect(reviewRequest.parse(input)).toMatchObject({ friend: true });
    expect(input).not.toHaveProperty("bot");
    const request = reviewSystem(input.bot, input.friend) + reviewPrompt(input) + reviewPrompt({ ...input, outcome: "loss" });
    expect(request).toContain("играл партию с другом");
    expect(request).toContain('"соперник":"друг ученика"');
    expect(request).toContain("победил соперник");
    expect(request).not.toMatch(/KnightRun|Аня|(?<![а-яё])бот|Ты сам играешь/i);
    expect(rivalOf(game)).toBe("KnightRun");
  });
});

describe("сохранение и фон", { timeout: 90_000 }, () => {
  let archive: typeof Archive, receive: typeof Receive, arrive: typeof Arrive, gradeForReport: typeof ForReport;
  /** Позиции, которые смотрел движок, и как срочно. */
  let looked: { fen: string; background: boolean }[];
  let failing: Error | null;
  const SUMMARY: ReviewSummary = { good: "Хорошо.", mistake: "Ошибка.", practice: "Совет." };
  const MOVES = uciOf("win");
  const lobby = { me: ME, friends: [], requests: [], sent: [], challenges: [] };
  const welcome = (game: LiveGame | null): ServerMessage => ({ t: "welcome", game, ...lobby });
  const moved = (ply: number, moves = MOVES): ServerMessage => ({ t: "moved", game: "game-00000001", ply, uci: moves[ply], clocks: { w: 9, b: 9, running: "w" }, firstMove: null });
  const over = (end: Partial<GameOver> = {}): ServerMessage => ({ t: "over", game: "game-00000001", over: { winner: "w", reason: "mate", ratings: null, at: ENDED, ...end }, clocks: { w: 9, b: 9, running: null } });

  beforeEach(async () => {
    // Память о партиях живёт в самих модулях: каждый тест — новое открытие сайта.
    vi.resetModules();
    ({ archive, receiveArchive: receive, arrive } = await import("@/lib/friends/archive"));
    ({ gradeForReport } = await import("@/lib/game/grading"));
    Object.values(shared.tables).forEach((table) => table.clear());
    shared.marks.clear();
    shared.sent = [];
    shared.reply = () => {};
    shared.resets = 0;
    looked = [];
    failing = null;
    const engine = shared.engine!;
    vi.spyOn(engine, "analyse").mockRestore();
    const analyse = engine.analyse.bind(engine);
    vi.spyOn(engine, "analyse").mockImplementation((fen, options) => {
      if (failing) return Promise.reject(failing);
      looked.push({ fen: `${fen} ×${options?.multiPv ?? 1}`, background: Boolean(options?.background) });
      return analyse(fen, options);
    });
    return () => vi.mocked(engine.analyse).mockRestore();
  });
  const graded = () => until(() => expect(kept() && ungraded(kept()!)).toEqual([]));
  const twice = () => looked.filter(({ fen }, i) => looked.findIndex((other) => other.fen === fen) !== i);

  it("законченная партия сразу в «Партиях», а оценки, точность и дебют догоняют", async () => {
    await archive(live(MOVES, { winner: "w", reason: "mate" }), ANN.id);
    expect(kept()).toMatchObject({ outcome: "win", reason: "Мат.", accuracy: null, opening: "Защита Филидора", updatedAt: "2026-12-20T18:30:00.000Z" });
    await graded();
    expect(kept()!.accuracy).toBe(buildReport(kept()!).accuracy.player);
    expect(kept()!.updatedAt).toBe("2026-12-20T18:30:00.000Z");
    expect(looked.every(({ background }) => background), "фон уступает движок").toBe(true);
    expect(twice()).toEqual([]);
  });

  it("повторный вызов не теряет оценки, итог ИИ и дату и ничего не пересчитывает", async () => {
    const game = live(MOVES, { winner: "w", reason: "mate" });
    await archive(game, ANN.id);
    await graded();
    await saveGame({ ...kept()!, summary: SUMMARY });
    const before = kept();
    looked = [];
    await Promise.all([archive(game, ANN.id), archive({ ...game, over: { ...game.over!, at: ENDED + 9e6 } }, ANN.id)]);
    await sleep(50);
    expect(kept()).toEqual(before);
    expect(looked).toEqual([]);
  });

  it("открыты две вкладки: пока здесь качались дебюты, соседняя всё оценила, и её оценки остаются", async () => {
    let arrived = () => {};
    const book = new Promise<void>((resolve) => (arrived = resolve));
    vi.doMock("@/lib/chess/openings", async (load) => {
      const real = await load<typeof import("@/lib/chess/openings")>();
      return { ...real, loadBook: () => book.then(real.loadBook) };
    });
    vi.resetModules();
    const slow = await import("@/lib/friends/archive");
    vi.doUnmock("@/lib/chess/openings");
    const game = live(MOVES, { winner: "w", reason: "mate" });
    const saving = slow.archive(game, ANN.id);
    await sleep(20);
    const all = toSaved(game, ANN.id);
    await saveGame({ ...all, moves: all.moves.map((move) => ({ ...move, cls: "best" })), accuracy: 91 });
    arrived();
    await saving;
    expect(kept()).toMatchObject({ accuracy: 91 });
    expect(ungraded(kept()!)).toEqual([]);
  });

  it("страницу закрыли посреди оценки: готовое остаётся, досчитывается остальное", async () => {
    const game = live(MOVES, { winner: "w", reason: "mate" });
    const all = toSaved(game, ANN.id);
    const half = await gradeGame({ ...all, moves: all.moves.slice(0, 20) }, { engine: shared.engine!, book: await loadBook() });
    await saveGame({ ...all, moves: [...half, ...all.moves.slice(20)], summary: SUMMARY });
    looked = [];
    await archive(game, ANN.id);
    await graded();
    expect(kept()!.moves.slice(0, 20)).toEqual(half);
    expect(kept()!.summary).toEqual(SUMMARY);
    expect(looked.map(({ fen }) => fen)).not.toContain(`${fenBefore(all, 10)} ×3`);
    expect(looked.map(({ fen }) => fen)).toContain(`${fenBefore(all, 21)} ×3`);
  });

  it("отменённая и ещё не законченная партии не сохраняются", async () => {
    await archive(live(["e2e4"], { reason: "aborted" }), ANN.id);
    await archive(live(MOVES, null), ANN.id);
    expect(shared.tables.games.size).toBe(0);
  });

  it("с одного устройства играли оба: партия видна со стороны того, кто сейчас вошёл", async () => {
    const game = live(["e2e4", "e7e5", "g1f3"], { winner: "w", reason: "resign" });
    await archive(game, ANN.id);
    await graded();
    await archive(game, TAG.id);
    await until(() => expect(kept()).toMatchObject({ playerColor: "b", outcome: "loss", friend: { name: "Аня_2010" } }));
    await graded();
    expect(kept()!.moves.map(({ by }) => by)).toEqual(["coach", "player", "coach"]);
  });

  it("вся партия через сервер: до конца ничего не видно, а к концу отчёт почти готов", async () => {
    receive(welcome(null));
    receive({ t: "game", game: live([], null) });
    for (let ply = 0; ply < 12; ply++) {
      receive(moved(ply));
      // Свой ход приходит и второму устройству, повтор ничего не меняет.
      receive(moved(ply));
    }
    const twelfth = fenBefore(toSaved(live(MOVES), ANN.id), 11);
    await until(() => expect(looked.some(({ fen }) => fen.startsWith(twelfth))).toBe(true));
    await sleep(300);
    expect(shared.tables.games.size, "партия ещё идёт").toBe(0);
    looked = [];
    for (let ply = 12; ply < MOVES.length; ply++) receive(moved(ply));
    receive(over());
    receive(over());
    await until(() => expect(kept()?.outcome).toBe("win"));
    expect(kept()!.moves[5].cls, "ход, оценённый во время партии").toBeTruthy();
    await graded();
    expect(kept()!.moves.map(({ uci }) => uci)).toEqual(MOVES);
    expect(twice()).toEqual([]);
  });

  it("зевок становится задачей только после конца партии, и слова о нём нейтральные", async () => {
    // Белые отдают ферзя: лучший ход один, и он ясен.
    const moves = "e2e4 e7e5 d1h5 b8c6 h5f7 e8f7".split(" ");
    receive(welcome(live(moves.slice(0, 5), null)));
    await until(() => expect(looked.length).toBeGreaterThanOrEqual(5));
    receive(moved(5, moves));
    await sleep(1500);
    expect(puzzles(), "во время партии подсказок нет").toEqual([]);
    receive(over({ winner: "b", reason: "resign" }));
    await graded();
    const blunders = kept()!.moves.filter(({ by, cls }) => by === "player" && cls === "blunder");
    expect(blunders).toHaveLength(1);
    for (const { note, gameId } of puzzles()) {
      expect(gameId).toBe("game-00000001");
      clean(note);
    }
  });

  it("зевок с одним ясным ответом попадает в «Мои ошибки», зевок друга — нет", async () => {
    // Длинная партия: в ней зевали обе стороны.
    const game = live(uciOf("long"), { winner: "b", reason: "mate" });
    await archive(game, TAG.id);
    await until(() => expect(kept() && ungraded(kept()!)).toEqual([]));
    const mine = kept()!.moves.flatMap(({ by }, i) => (by === "player" ? [fenBefore(kept()!, i)] : []));
    expect(puzzles().length).toBeGreaterThan(0);
    for (const puzzle of puzzles()) {
      expect(mine).toContain(puzzle.fen);
      clean(puzzle.note);
    }
  });

  it("отчёт открыли раньше, чем фон закончил: он подхватывает работу, а не начинает её заново", async () => {
    await archive(live(MOVES, { winner: "w", reason: "mate" }), ANN.id);
    await until(() => expect(looked.length).toBeGreaterThan(4));
    const shares: number[] = [];
    const saved = await get("/api/games/game-00000001");
    const report = await gradeForReport(saved, { signal: new AbortController().signal, onProgress: (share) => shares.push(share) });
    expect(ungraded(report)).toEqual([]);
    expect(report.accuracy).toBe(buildReport(report).accuracy.player);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shares.at(-1)).toBe(1);
    expect(twice()).toEqual([]);
    expect(looked.some(({ background }) => !background), "отчёт ждать не заставляет").toBe(true);
    await graded();
    expect(kept()!.moves).toEqual(report.moves);
  });

  it("отчёт закрыли на полпути: остальное досчитывает фон", async () => {
    const saved = toSaved(live(MOVES.slice(0, 14), { winner: "w", reason: "resign" }), ANN.id, NO_BOOK);
    const stop = new AbortController();
    const work = gradeForReport(saved, { signal: stop.signal, onProgress: (share) => share > 0.2 && stop.abort() });
    expect(ungraded(await work).length).toBeGreaterThan(0);
    await graded();
    expect(twice()).toEqual([]);
  });

  it("движок упал: партия сохранена, фон не пробует снова и снова, а отчёт досчитывается при открытии", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    failing = new Error("Шахматный движок не отвечает");
    receive(welcome(live(MOVES.slice(0, 6), null)));
    await until(() => expect(shared.resets).toBe(1));
    receive(moved(6));
    receive(moved(7));
    receive(over({ reason: "resign" }));
    await until(() => expect(kept()?.outcome).toBe("win"));
    await sleep(600);
    expect(shared.resets, "движок перезапущен один раз").toBe(1);
    expect(kept()!.moves.every(({ cls }) => !cls)).toBe(true);
    failing = null;
    const report = await gradeForReport(await get("/api/games/game-00000001"), { signal: new AbortController().signal, onProgress: () => {} });
    expect(ungraded(report)).toEqual([]);
    await graded();
    vi.mocked(console.error).mockRestore();
  });

  it("движок перезапустила другая партия: ход просто считается заново", async () => {
    const engine = shared.engine!;
    vi.mocked(engine.analyse).mockImplementationOnce(async () => {
      shared.engine = Object.create(engine) as UciEngine;
      throw new AbortedError("Движок остановлен");
    });
    try {
      await archive(live(MOVES.slice(0, 3), { winner: "w", reason: "resign" }), ANN.id);
      await graded();
      expect(shared.engine).not.toBe(engine);
      expect(shared.resets).toBe(0);
    } finally {
      shared.engine = engine;
    }
  });

  it("страница скрыта — движок отдыхает, вернулись — продолжает", async () => {
    const page = Object.assign(new EventTarget(), { visibilityState: "hidden" });
    vi.stubGlobal("document", page);
    try {
      await archive(live(MOVES.slice(0, 6), { winner: "w", reason: "resign" }), ANN.id);
      await sleep(400);
      expect(kept()?.outcome, "сама партия сохранена сразу").toBe("win");
      expect(looked).toEqual([]);
      page.visibilityState = "visible";
      page.dispatchEvent(new Event("visibilitychange"));
      await graded();
    } finally {
      vi.stubGlobal("document", undefined);
    }
  });

  it("после входа приходят партии, сыгранные без этого устройства, и второй раз их не просят", async () => {
    const past = [1, 2, 3, 4, 5].map((n) => live(MOVES.slice(0, 4 + n), { winner: "w", reason: "resign", at: ENDED + n * 1000 }, { id: `past-000000${n}` }));
    shared.reply = ({ t, after }) => {
      const rest = past.filter(({ over }) => over!.at > after!);
      if (t === "archive") receive({ t: "archive", games: rest.slice(0, 3), more: rest.length > 3 });
    };
    receive(welcome(null));
    await until(() => expect(shared.tables.games.size).toBe(5));
    expect(shared.sent, "партии приходят по нескольку").toEqual([{ t: "archive", after: 0 }, { t: "archive", after: ENDED + 3000 }]);
    expect(kept("past-0000002")!.updatedAt).toBe(new Date(ENDED + 2000).toISOString());
    // Заранее оцениваются только последние.
    await until(() => expect([4, 5].map((n) => ungraded(kept(`past-000000${n}`)!).length)).toEqual([0, 0]));
    await sleep(100);
    expect(kept("past-0000001")!.accuracy).toBeNull();
    expect(kept("past-0000001")!.moves.every(({ cls }) => !cls)).toBe(true);

    receive(welcome(null));
    expect(shared.sent.at(-1)).toEqual({ t: "archive", after: ENDED + 5000 });
  });

  it("партия не сохранилась — в следующий раз её спросят снова", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const games = shared.tables.games;
    const [lost, next] = [1, 2].map((n) => live(MOVES.slice(0, 4), { winner: "w", reason: "resign", at: ENDED + n * 1000 }, { id: `past-000000${n}` }));
    shared.tables.games = Object.assign(new Map(), { set: (id: string, value: unknown) => { if (id === lost.id) throw new Error("Нет места"); return Map.prototype.set.call(games, id, value); } });
    shared.reply = () => receive({ t: "archive", games: [lost, next], more: false });
    receive(welcome(null));
    await until(() => expect(games.has(next.id)).toBe(true));
    await sleep(50);
    shared.tables.games = games;
    receive(welcome(null));
    expect(shared.sent.at(-1)).toEqual({ t: "archive", after: 0 });
    await until(() => expect(games.has(lost.id)).toBe(true));
    vi.mocked(console.error).mockRestore();
  });

  it("ход потерялся по дороге: партию целиком присылает сервер", async () => {
    const whole = live(MOVES, { winner: "w", reason: "mate" });
    receive(welcome(live(MOVES.slice(0, 4), null)));
    receive(moved(5));
    shared.reply = ({ t }) => void (t === "archive" && receive({ t: "archive", games: [whole], more: false }));
    receive(over());
    await until(() => expect(kept()?.moves).toHaveLength(MOVES.length));
  });

  it("посреди партии прошлые не спрашиваются: плохой сети это лишний груз. Они придут, когда партия кончится", async () => {
    receive(welcome(live(MOVES.slice(0, 4), null)));
    await sleep(20);
    expect(shared.sent).toEqual([]);
    receive(over({ reason: "resign" }));
    await sleep(20);
    expect(shared.sent).toEqual([{ t: "archive", after: 0 }]);
    expect(kept()?.outcome).toBe("win");
  });

  it("отчёт открыт раньше, чем пришёл итог: ждёт партию, а незнакомую не ждёт", async () => {
    receive(welcome(live(MOVES.slice(0, 4), null)));
    expect(await arrive("someone-else")).toBe(true);
    const waiting = arrive("game-00000001");
    let ready = false;
    void waiting.then(() => (ready = true));
    await sleep(100);
    expect(ready).toBe(false);
    receive(over({ reason: "resign" }));
    expect(await waiting).toBe(true);
    expect(kept()?.outcome).toBe("win");
    await sleep(20);
    expect(await arrive("someone-else")).toBe(false);
  });

  it("партии с другом не мешают партиям с тренером и ботом: ни продолжению, ни счёту", async () => {
    const [game] = [toSaved(live(MOVES, { winner: "w", reason: "mate" }), ANN.id)];
    await saveGame(game);
    await saveGame({ ...game, id: "coach-000001", friend: null, outcome: "loss" });
    await saveGame({ ...game, id: "friend-open1", outcome: null });
    expect(await get("/api/games?score=1")).toEqual({ player: 0, coach: 1 });
    expect(await get("/api/games?active=1")).toBeNull();
    expect(await get("/api/games?active=bot")).toBeNull();
    const list = (await get("/api/games")) as SavedGame[];
    expect(list.find(({ id }) => id === game.id)).toMatchObject({ friend: { name: "KnightRun" }, updatedAt: "2026-12-20T18:30:00.000Z" });
  });
});
