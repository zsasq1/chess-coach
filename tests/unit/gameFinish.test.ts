import { readFileSync } from "node:fs";
import { DEFAULT_POSITION } from "chess.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { UciEngine } from "@/lib/engine/uci";
import type { archive as Archive, receiveArchive as Receive } from "@/lib/friends/archive";
import { toSaved } from "@/lib/friends/archive";
import type { EndReason, GameOver, LiveGame } from "@/lib/friends/protocol";
import type * as FinishModule from "@/lib/game/finish";
import { ungraded } from "@/lib/game/grade";
import type { gradeForReport as ForReport } from "@/lib/game/grading";
import { buildReport, prepareReport } from "@/lib/game/report";
import { fenBefore } from "@/lib/game/review";
import type * as SaveModule from "@/lib/game/save";
import type * as StoreModule from "@/lib/game/store";
import { DEFAULT_SETTINGS, type MoveRecord, type SavedGame } from "@/lib/game/types";
import { localFetch } from "@/lib/local/backend";
import { nodeEngine } from "@/scripts/node-engine";

const shared = vi.hoisted(() => ({
  engine: null as UciEngine | null,
  resets: 0,
  coach: [] as string[],
  bot: [] as string[],
  spoken: [] as string[],
  tables: { games: new Map(), puzzles: new Map(), values: new Map() } as Record<string, Map<unknown, unknown>>,
}));
vi.mock("@/lib/voice", () => ({ speak: (text: string) => void shared.spoken.push(text), stopSpeaking: () => {}, unlockVoice: () => {} }));
vi.mock("@/lib/engine/browser", () => ({ getEngine: () => shared.engine, resetEngine: () => void shared.resets++ }));
vi.mock("@/lib/engine/opponent", () => ({ chooseOpponentMove: async () => shared.coach.shift() }));
vi.mock("@/lib/bots/play", () => ({ chooseBotMove: async () => shared.bot.shift() }));
vi.mock("@/lib/friends/connection", () => ({ send: async () => {} }));
// Настоящие ответы сайта без сервера, только вместо IndexedDB — обычная память.
vi.mock("@/lib/local/store", () => ({
  read: async (name: string, key: unknown) => structuredClone(shared.tables[name].get(key)),
  readAll: async (name: string) => structuredClone([...shared.tables[name].values()]),
  write: async (name: string, value: { id?: unknown }, key?: unknown) => void shared.tables[name].set(key ?? value.id ?? shared.tables[name].size + 1, structuredClone(value)),
  erase: async (name: string, key: unknown) => void shared.tables[name].delete(key),
}));

const until = (check: () => void) => vi.waitFor(check, { timeout: 20_000, interval: 10 });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const read = (name: string): SavedGame => JSON.parse(readFileSync(`tests/fixtures/report-${name}.json`, "utf8"));
const kept = (id: string) => shared.tables.games.get(id) as SavedGame | undefined;

/** Что смотрел движок. Одну позицию для одного и того же дела он не должен видеть дважды. */
let looked: string[] = [];
let current = 0;
let failing: Error | null = null;
/** Движок молчит, пока его не отпустят. */
let stuck: Promise<void> | null = null;
/** Ответ сайта на запрос приходит позже. */
let slow: (method: string, body: Partial<SavedGame>) => number = () => 0;

let store: typeof StoreModule, finish: typeof FinishModule, save: typeof SaveModule;
let archive: typeof Archive, receive: typeof Receive, gradeForReport: typeof ForReport;
/** Как после открытия сайта: память о партиях живёт в самих модулях. */
async function open(): Promise<void> {
  vi.resetModules();
  store = await import("@/lib/game/store");
  finish = await import("@/lib/game/finish");
  save = await import("@/lib/game/save");
  ({ archive, receiveArchive: receive } = await import("@/lib/friends/archive"));
  ({ gradeForReport } = await import("@/lib/game/grading"));
  const { useSettings } = await import("@/lib/game/settings");
  useSettings.setState({ ...DEFAULT_SETTINGS, fastAnimation: true });
}

beforeAll(async () => {
  shared.engine = await nodeEngine();
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path.startsWith("/api/coach/")) return Response.json({ text: null });
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    await sleep(slow(method, body ?? {}));
    return localFetch(path, method, body);
  });
});
afterAll(() => {
  shared.engine?.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  Object.values(shared.tables).forEach((table) => table.clear());
  Object.assign(shared, { resets: 0, coach: [], bot: [], spoken: [] });
  looked = [];
  failing = null;
  stuck = null;
  slow = () => 0;
  await open();
  const engine = shared.engine!;
  const analyse = engine.analyse.bind(engine);
  // Прошлый тест мог не дождаться своего движка: его работа сюда не попадает.
  const test = ++current;
  vi.spyOn(engine, "analyse").mockImplementation(async (fen, options) => {
    if (failing) throw failing;
    await stuck;
    const analysis = await analyse(fen, options);
    if (test === current) looked.push(`${fen} ×${options?.multiPv ?? 1} d${options?.depth}`);
    return analysis;
  });
  return () => vi.mocked(engine.analyse).mockRestore();
});

const game = () => store.useGame.getState();
const botGame = () => store.useBotGame.getState();
type Played = ReturnType<typeof game>;
const saved = (state: Played = game()) => store.recordOf(state);
const window = (state?: Played) => finish.finishOf(saved(state));
const report = (state?: Played) => until(() => expect(window(state)).toMatchObject({ report: expect.anything() }));
const closing = () => game().chat.find(({ id }) => id === "closing");
const twice = () => looked.filter((fen, i) => looked.indexOf(fen) !== i);

/** Разыгрывает партию: ходы ученика и ответы тренера по очереди. */
async function play(moves: string, { startFen = DEFAULT_POSITION, voice = true } = {}): Promise<void> {
  const { useSettings } = await import("@/lib/game/settings");
  useSettings.setState({ voice });
  const list = moves.split(" ");
  shared.coach = list.filter((_, i) => i % 2);
  game().start({ color: "w", level: 700, startFen });
  for (let i = 0; i < list.length; i += 2) {
    expect(game().play(list[i].slice(0, 2), list[i].slice(2, 4)), list[i]).toBe(true);
    await until(() => expect(game().moves.length).toBeGreaterThanOrEqual(Math.min(i + 2, list.length)));
    if (game().phase === "mistake") game().playOn();
    await until(() => expect(["player", "over"]).toContain(game().phase));
  }
}
/** Мат тренера: последний ход партии никто не оценивает. */
const MATED = "f2f3 e7e5 g2g4 d8h4";
/** Обычное начало: дальше партию обрывают на ходе ученика. */
const BEGUN = "e2e4 e7e5 f1c4 b8c6 g1e2 g8f6";

describe("слова окна", () => {
  const ENDED = Date.UTC(2026, 11, 20, 18, 30);
  const friend = (reason: EndReason, winner: "w" | "b" | null, clocks = { w: 9000, b: 9000 }) =>
    toSaved({
      id: "game-00000001", white: { id: "me", name: "Anton", rating: 850 }, black: { id: "him", name: "KnightRun", rating: 1010 }, time: { base: 600, inc: 5 }, rated: true,
      moves: ["e2e4", "e7e5"], clocks: { ...clocks, running: null }, firstMove: null, draw: null, away: { w: null, b: null }, startedAt: ENDED - 600_000,
      over: { winner, reason, ratings: null, at: ENDED },
    }, "me");
  const words = (end: SavedGame) => {
    const { title, reason } = finish.finishOf(end);
    return `${title} ${reason}`;
  };

  it("партия с другом: все концы", () => {
    expect([friend("mate", "w"), friend("mate", "b")].map(words)).toEqual(["Победа! мат", "Чёрные выиграли мат"]);
    expect([friend("resign", "w"), friend("resign", "b")].map(words)).toEqual(["Победа! соперник сдаётся", "Чёрные выиграли партия сдана"]);
    expect([friend("time", "w"), friend("time", "b")].map(words)).toEqual(["Победа! у соперника вышло время", "Чёрные выиграли время вышло"]);
    expect([friend("left", "w"), friend("left", "b")].map(words)).toEqual(["Победа! соперника нет на связи", "Чёрные выиграли долго не было связи"]);
    expect(words(friend("stalemate", null))).toBe("Ничья пат: ходить нечем");
    expect(words(friend("repetition", null))).toBe("Ничья позиция повторилась трижды");
    expect(words(friend("material", null))).toBe("Ничья фигур для мата не хватает");
    expect(words(friend("fifty", null))).toBe("Ничья 50 ходов без взятий");
    expect(words(friend("agreed", null))).toBe("Ничья по взаимному согласию");
    expect(words(friend("time-material", null, { w: 0, b: 9000 }))).toBe("Ничья время вышло, мат невозможен");
    expect(words(friend("time-material", null, { w: 9000, b: 0 }))).toBe("Ничья время вышло, мат невозможен");
    expect(words({ ...friend("mate", "w"), playerColor: "b", outcome: "loss" })).toBe("Белые выиграли мат");
  });

  it("партия с тренером и ботом: причины берутся из самой партии и помещаются в строку", () => {
    const end = (startFen: string, uci = "") => {
      const moves = uci.split(" ").filter(Boolean).map((move) => ({ uci: move }) as MoveRecord);
      return store.endOf({ phase: "mistake", startFen, moves, playerColor: "w" })!.reason;
    };
    const reasons = [
      end("rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2", "d8h4"),
      end("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"),
      end(DEFAULT_POSITION, "g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8"),
      end("8/8/4k3/8/8/4K3/8/8 w - - 0 1"),
      end("8/8/4k3/8/8/4K3/R7/r7 w - - 100 90"),
      "Партия закончилась сдачей.",
    ];
    expect(new Set(reasons).size).toBe(6);
    const short = reasons.map((reason) => finish.finishOf({ ...friend("agreed", null), reason }).reason);
    expect(short).toEqual(["мат", "пат: ходить нечем", "позиция повторилась трижды", "фигур для мата не хватает", "50 ходов без взятий", "партия сдана"]);
    for (const reason of short) expect(reason.length).toBeLessThanOrEqual(28);
  });

  it("партия ещё идёт или причины нет — ничего не ломается", () => {
    expect(finish.finishOf({ ...friend("agreed", null), reason: null }).reason).toBe("");
  });
});

describe("партия с тренером", { timeout: 60_000 }, () => {
  it("последний мат досчитывается сам, движок ничего не смотрит дважды, а голос, чат, окно и отчёт говорят одно", async () => {
    await play(MATED);
    expect(game()).toMatchObject({ phase: "over", outcome: "loss", reason: "Мат." });
    await until(() => expect(closing()).toBeDefined());
    await report();
    const { report: shown, partial } = window();
    expect(partial).toBeUndefined();
    expect(ungraded(game())).toEqual([]);
    expect(closing()!.text).toBe(`Мат. ${shown!.headline}`);
    expect(shared.spoken.at(-1)).toBe(closing()!.text);
    expect(game().chat.filter(({ text }) => text.startsWith("Мат."))).toHaveLength(1);
    expect(shown!.counts.player).toEqual(buildReport(saved()).counts.player);
    expect(twice()).toEqual([]);

    await save.written(game().id);
    const stored = kept(game().id)!;
    expect(ungraded(stored)).toEqual([]);
    expect(stored).toMatchObject({ outcome: "loss", accuracy: shown!.accuracy.player });
    expect(stored.moves).toEqual(JSON.parse(JSON.stringify(game().moves)));
    expect(buildReport(stored).headline).toBe(shown!.headline);

    // Окно, отчёт и повторный вопрос пользуются готовым.
    looked = [];
    await finish.settle(saved());
    await gradeForReport({ ...stored, moves: stored.moves.map(({ uci, san, by, fen, white, score }) => ({ uci, san, by, fen, white, score })) }, { signal: new AbortController().signal, onProgress: () => {} });
    expect(looked).toEqual([]);
  });

  it("ходы заранее: движок догоняет, пока идёт партия, и дважды не считает", async () => {
    shared.coach = ["e7e5", "b8c6", "g8f6", "f8c5", "d7d6"];
    game().start({ color: "w", level: 700 });
    game().play("e2", "e4");
    for (const [from, to] of [["g1", "f3"], ["f1", "c4"], ["d2", "d3"], ["b1", "c3"]]) expect(game().play(from, to)).toBe(true);
    await until(() => expect(game().moves).toHaveLength(10));
    // Последний ответ взвешен — свободный движок возвращается к пропущенным ходам.
    await until(() => expect(ungraded(game())).toEqual([]));
    game().resign();
    await report();
    await until(() => expect(closing()).toBeDefined());
    expect(twice()).toEqual([]);
    expect(window().report!.counts.coach).toEqual(buildReport(saved()).counts.coach);
  });

  it("сдача, пока ход ещё смотрят: он досчитывается, и слова о партии его учитывают", async () => {
    await play("e2e4 e7e5");
    await until(() => expect(ungraded(game())).toEqual([]));
    // Ферзь отдан даром, и партия тут же сдана.
    game().play("d1", "h5");
    game().resign();
    expect(game().moves.at(-1)!.cls).toBeUndefined();
    await until(() => expect(closing()).toBeDefined());
    await report();
    expect(ungraded(game())).toEqual([]);
    expect(closing()!.text).toBe(`Партия закончилась сдачей. ${window().report!.headline}`);
    await until(() => expect(ungraded(kept(game().id)!)).toEqual([]));
  });

  it("«Отчёт» нажат, пока окно ещё досчитывает: работа одна на всех", async () => {
    let release = () => {};
    await play(BEGUN);
    await until(() => expect(ungraded(game())).toEqual([]));
    stuck = new Promise((resolve) => (release = resolve));
    shared.coach = [];
    game().play("h2", "h3");
    game().resign();
    await save.written(game().id);
    const opened = gradeForReport(kept(game().id)!, { signal: new AbortController().signal, onProgress: () => {} });
    await sleep(50);
    looked = [];
    release();
    stuck = null;
    const graded = await opened;
    await report();
    expect(ungraded(graded)).toEqual([]);
    expect(looked.filter((fen) => fen.includes("×3"))).toHaveLength(1);
    expect(twice()).toEqual([]);
    await until(() => expect(kept(game().id)!.moves.at(-1)!.cls).toBeTruthy());
    expect(game().moves.at(-1)!.cls).toBe(graded.moves.at(-1)!.cls);
    // Иначе опоздавшие слова об этой партии прозвучат уже в следующей проверке.
    await until(() => expect(closing()).toBeDefined());
  });

  it("звук выключен: тренер молчит, а мысль о партии в окне есть", async () => {
    await play(MATED, { voice: false });
    await report();
    expect(window().report!.headline).toBe(buildReport(saved()).headline);
    await sleep(800);
    expect({ chat: game().chat, shown: game().shown, typing: game().typing, spoken: shared.spoken }).toEqual({ chat: [], shown: null, typing: false, spoken: [] });
  });

  it("сразу начата новая партия: прошлая досчитывается сама, слова в неё не попадают", async () => {
    let release = () => {};
    await play(BEGUN);
    await until(() => expect(ungraded(game())).toEqual([]));
    stuck = new Promise((resolve) => (release = resolve));
    game().play("h2", "h3");
    game().resign();
    const { id } = game();
    const chat = game().chat.length;
    game().start({ color: "w", level: 700 });
    release();
    stuck = null;
    await until(() => expect(kept(id)!.moves.at(-1)).toMatchObject({ uci: "h2h3", cls: expect.any(String) }));
    expect(kept(id)).toMatchObject({ outcome: "loss", reason: "Партия закончилась сдачей." });
    expect(kept(id)!.chat).toHaveLength(chat);
    expect(kept(id)!.accuracy).toBe(buildReport(kept(id)!).accuracy.player);
    await sleep(800);
    expect(game().moves).toEqual([]);
    expect(game().chat.map(({ text }) => text)).toEqual([expect.stringMatching(/^Начинаем!/)]);
  });

  it("бот прощается своими словами, а отчёт готовится так же", async () => {
    shared.bot = ["e7e5", "d8h4"];
    botGame().start({ color: "w", level: 550, bot: "gosha", startFen: DEFAULT_POSITION });
    botGame().play("f2", "f3");
    await until(() => expect(botGame().phase).toBe("player"));
    botGame().play("g2", "g4");
    await until(() => expect(botGame().phase).toBe("over"));
    const last = botGame().chat.at(-1)!.text;
    await report(botGame());
    await sleep(800);
    expect(botGame().chat.at(-1)!.text).toBe(last);
    expect(window(botGame()).report!.headline).not.toBe(last);
    expect(ungraded(botGame())).toEqual([]);
    expect(twice()).toEqual([]);
  });
});

describe("когда что-то сломалось", { timeout: 60_000 }, () => {
  it("движок упал: окно показывает отчёт по оценённым ходам, а потом его можно досчитать", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await play(BEGUN);
    await until(() => expect(ungraded(game())).toEqual([]));
    failing = new Error("Шахматный движок не отвечает");
    game().play("h2", "h3");
    game().resign();
    await report();
    expect(window().partial).toBe(true);
    expect(Object.values(window().report!.counts.player).reduce((sum, n) => sum + n, 0)).toBe(3);
    await until(() => expect(closing()!.text).toBe(`Партия закончилась сдачей. ${window().report!.headline}`));
    expect(shared.resets, "две попытки, а не бесконечные").toBe(2);
    failing = null;
    await finish.settle(saved());
    expect(window().partial).toBeUndefined();
    await save.written(game().id);
    expect(ungraded(kept(game().id)!), "оценки дошли и до сохранённой партии").toEqual([]);
    expect(closing()!.text, "сказанное не меняется").toBe(`Партия закончилась сдачей. ${window().report!.headline}`);
    error.mockRestore();
  });

  it("движок молчит: слова приходят вовремя, окно ждёт недолго, а полный отчёт приходит потом", async () => {
    let release = () => {};
    await play(BEGUN);
    await until(() => expect(ungraded(game())).toEqual([]));
    stuck = new Promise((resolve) => (release = resolve));
    game().play("h2", "h3");
    const from = performance.now();
    game().resign();
    await until(() => expect(kept(game().id)!.outcome, "итог сохраняется, не дожидаясь слов").toBe("loss"));
    expect(closing()).toBeUndefined();
    await until(() => expect(closing()).toBeDefined());
    expect(performance.now() - from).toBeLessThan(finish.WORDS_MS + 400);
    expect(window().report, "все оценки ещё в пути").toBeNull();
    await report();
    expect(performance.now() - from).toBeGreaterThan(finish.PATIENCE_MS - 100);
    const { headline } = window().report!;
    expect(window().partial).toBe(true);
    release();
    stuck = null;
    await until(() => expect(window().partial).toBeUndefined());
    expect(window().report!.headline, "слова под рукой не меняются").toBe(headline);
  });

  it("отчёт не загрузился: партия договорена, а следующая попытка удаётся", async () => {
    let broken = true;
    vi.doMock("@/lib/game/report", async (load) => {
      if (broken) throw new Error("Нет сети");
      return load();
    });
    try {
      await open();
      finish.preloadFinish();
      await play(MATED);
      await until(() => expect(closing()?.text).toBe("Мат. В этот раз победа за мной, но партия была полезной. Посмотрим ключевые моменты?"));
      expect(window().report).toBeNull();
      await expect(finish.settle(saved())).rejects.toThrow();
      broken = false;
      await until(async () => expect(await finish.settle(saved()).then(() => window().report, () => null)).not.toBeNull());
      expect(window().report!.headline).toBe(closing()!.text.slice("Мат. ".length));
    } finally {
      vi.doUnmock("@/lib/game/report");
    }
  });

  it("почти ничего не оценено: о ходе партии тренер не судит", () => {
    const bare = (name: string, change: Partial<SavedGame> = {}): SavedGame => ({ ...read(name), ...change, moves: read(name).moves.map(({ uci, san, by, fen }) => ({ uci, san, by, fen, white: 0.5, score: "0.0" })) });
    expect(buildReport(bare("long")).headline).toBe("Победа твоя! Посмотрим, какие ходы её принесли.");
    expect(buildReport(bare("loss")).headline).toBe("Партия непростая, но полезная. Начнём с самых важных ходов.");
    expect(buildReport(bare("long", { outcome: "draw" })).headline).toBe("Боевая ничья. Посмотрим, где можно было сыграть на победу.");
    // Не хватает двух последних ходов — судить уже можно.
    const long = read("long");
    const last = { ...long, moves: long.moves.map((move, i) => (i < long.moves.length - 2 ? move : { ...move, cls: undefined })) };
    expect(buildReport(last).headline).toBe(buildReport(long).headline);
  });

  it("партия с другом разбита, но последний ход ещё не оценён: «сдаваться было рано» тренер не говорит", () => {
    const lost = { ...read("loss"), friend: { id: "him", name: "KnightRun" } };
    for (const reason of ["Партия закончилась сдачей.", "Время вышло."]) {
      const moves = lost.moves.map((move, i) => (i < lost.moves.length - 1 ? move : { ...move, cls: undefined, white: 0.5, score: "0.0" }));
      expect(buildReport({ ...lost, reason, moves }).headline).toBe("Партия непростая, но полезная. Начнём с самых важных ходов.");
      expect(buildReport({ ...lost, reason }).headline).toBe("Почти всё решила одна ошибка. Остальная партия была крепкой.");
    }
  });
});

describe("сохранение", { timeout: 60_000 }, () => {
  const SUMMARY = { good: "Хорошо.", mistake: "Ошибка.", practice: "Совет." };

  it("старая запись, застрявшая в пути, не ложится поверх новой", async () => {
    // Первые записи партии идут дольше последних.
    let turn = 0;
    slow = (method) => (method === "PUT" ? Math.max(0, 120 - 15 * turn++) : 0);
    await play(MATED);
    await until(() => expect(closing()).toBeDefined());
    await report();
    await save.written(game().id);
    expect(ungraded(kept(game().id)!)).toEqual([]);
    expect(kept(game().id)!.chat.at(-1)!.id).toBe("closing");
  });

  it("отчёт дописал итог ИИ, а в чате ответили позже: целы и итог, и оценки, и разговор, и дата", async () => {
    await play(MATED);
    await until(() => expect(closing()).toBeDefined());
    await report();
    await save.written(game().id);
    const before = kept(game().id)!;
    await save.updateGame(game().id, { summary: SUMMARY });
    store.useGame.setState((state) => ({ chat: [...state.chat, { id: "answer", from: "coach", text: "Потому что ферзь под защитой." }] }));
    // Любое действие сохраняет партию целиком: подойдёт вопрос, на который не ответили.
    await game().ask("Почему так?");
    await save.written(game().id);
    const after = kept(game().id)!;
    expect(after.summary).toEqual(SUMMARY);
    expect(after.updatedAt).toBe(before.updatedAt);
    expect(after.moves).toEqual(before.moves);
    expect(after.chat.length).toBeGreaterThan(before.chat.length);
    await save.updateGame(game().id, { summary: { ...SUMMARY, good: "Ещё лучше." } });
    expect(kept(game().id)!.chat).toEqual(after.chat);
  });

  it("дополнить можно только сохранённую партию", async () => {
    await expect(save.updateGame("no-such-game", { accuracy: 50 })).rejects.toThrow("Такой партии нет");
    expect(shared.tables.games.size).toBe(0);
  });

  it("отчёт считал начатую партию, а в другой вкладке её доиграли: ходы, итог и оценки целы", async () => {
    const whole = read("loss");
    await save.saveGame(whole);
    await save.updateGame(whole.id, { moves: whole.moves.slice(0, 10), accuracy: 50 });
    expect(kept(whole.id)).toMatchObject({ outcome: "loss", accuracy: whole.accuracy });
    expect(kept(whole.id)!.moves).toHaveLength(whole.moves.length);
    await save.updateGame(whole.id, { moves: whole.moves.map((move) => ({ ...move, loss: 0 })), accuracy: 100 });
    expect(kept(whole.id)).toMatchObject({ accuracy: 100, moves: whole.moves.map(({ uci }) => ({ uci, loss: 0 })) });
  });
});

describe("партия с другом", { timeout: 60_000 }, () => {
  const live = (over: Partial<GameOver>): LiveGame => ({
    id: "game-00000001", white: { id: "me", name: "Anton", rating: 850 }, black: { id: "him", name: "KnightRun", rating: 1010 }, time: { base: 600, inc: 5 }, rated: true,
    moves: read("win").moves.slice(0, 14).map(({ uci }) => uci), clocks: { w: 9000, b: 9000, running: null }, firstMove: null, draw: null, away: { w: null, b: null },
    startedAt: 0, over: { winner: "w", reason: "resign", ratings: null, at: Date.UTC(2026, 11, 20, 18, 30), ...over },
  });

  it("окно и архив считают вместе, сохраняет архив, а после перезагрузки оценки берутся из «Партий»", async () => {
    const ended = live({});
    const shown = toSaved(ended, "me");
    await Promise.all([finish.settle(shown), archive(ended, "me")]);
    await until(() => expect(kept(ended.id) && ungraded(kept(ended.id)!)).toEqual([]));
    expect(twice()).toEqual([]);
    expect(finish.finishOf(shown)).toMatchObject({ title: "Победа!", reason: "соперник сдаётся", report: { accuracy: { player: kept(ended.id)!.accuracy } } });
    expect(kept(ended.id)).toMatchObject({ friend: { name: "KnightRun" }, updatedAt: "2026-12-20T18:30:00.000Z", outcome: "win" });

    looked = [];
    await open();
    await finish.settle(shown);
    expect(looked).toEqual([]);
    expect(finish.finishOf(shown).report!.counts).toEqual(buildReport(kept(ended.id)!).counts);
  });

  it("партию закончил мой ход, а сервер его ещё не подтвердил: отчёт сразу полный", async () => {
    const ended = live({ reason: "mate" });
    const going = { ...ended, over: null, moves: ended.moves.slice(0, -1) };
    receive({ t: "welcome", game: going, me: { id: "me", name: "Anton", rating: 850, games: 3 }, friends: [], requests: [], sent: [], challenges: [] });
    const shown = toSaved(ended, "me");
    await finish.settle(shown);
    expect(finish.finishOf(shown).partial).toBeUndefined();
    expect(finish.finishOf(shown).report).not.toBeNull();
    expect(shared.tables.games.size).toBe(0);
    receive({ t: "moved", game: ended.id, ply: going.moves.length, uci: ended.moves.at(-1)!, clocks: ended.clocks, firstMove: null });
    receive({ t: "over", game: ended.id, over: ended.over!, clocks: ended.clocks });
    await until(() => expect(kept(ended.id) && ungraded(kept(ended.id)!)).toEqual([]));
    expect(twice()).toEqual([]);
  });

  it("само окно партию с другом не сохраняет: её дату и рейтинг знает архив", async () => {
    const shown = toSaved(live({}), "me");
    await finish.settle(shown);
    expect(finish.finishOf(shown).report).not.toBeNull();
    await sleep(50);
    expect(shared.tables.games.size).toBe(0);
    looked = [];
    await archive(live({}), "me");
    await until(() => expect(kept(shown.id) && ungraded(kept(shown.id)!)).toEqual([]));
    expect(looked).toEqual([]);
  });
});

it("отчёт по частям — тот же отчёт", async () => {
  for (const name of ["win", "loss", "long"]) expect(await prepareReport(read(name))).toEqual(buildReport(read(name)));
  const game = read("long");
  expect(fenBefore(game, 0)).toBe(game.startFen);
});
