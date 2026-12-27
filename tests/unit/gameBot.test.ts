import { DEFAULT_POSITION } from "chess.js";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { botOf } from "@/lib/bots";
import { AbortedError, type UciEngine } from "@/lib/engine/uci";
import { gradeMove } from "@/lib/game/grade";
import { useSettings } from "@/lib/game/settings";
import { useBotGame, useGame } from "@/lib/game/store";
import { DEFAULT_SETTINGS, type SavedGame } from "@/lib/game/types";
import { nodeEngine } from "@/scripts/node-engine";

const shared = vi.hoisted(() => ({
  engine: null as UciEngine | null,
  /** Ходы бота и ходы тренера: по ним видно, что партии не перепутались. */
  bot: [] as (string | Error)[],
  coach: [] as string[],
  spoken: [] as string[],
}));
vi.mock("@/lib/voice", () => ({ speak: (text: string) => void shared.spoken.push(text), stopSpeaking: () => {}, unlockVoice: () => {} }));
vi.mock("@/lib/engine/browser", () => ({ getEngine: () => shared.engine, resetEngine: () => {} }));
vi.mock("@/lib/engine/opponent", () => ({ chooseOpponentMove: async () => shared.coach.shift() }));
vi.mock("@/lib/bots/play", () => ({
  chooseBotMove: async () => {
    const next = shared.bot.shift();
    if (next instanceof Error) throw next;
    return next;
  },
}));

const saves = new Map<string, SavedGame>();
let remarks = 0;

beforeAll(async () => {
  shared.engine = await nodeEngine();
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const active = /^\/api\/games\?active=(1|bot)$/.exec(path)?.[1];
    if (active) return Response.json([...saves.values()].findLast((game) => !game.outcome && Boolean(game.bot) === (active === "bot")) ?? null);
    const id = /^\/api\/games\/(.+)$/.exec(path)?.[1];
    if (id) {
      saves.delete(id);
      if (init!.method === "DELETE") return Response.json({ ok: true });
      saves.set(id, { ...JSON.parse(init!.body as string), id, summary: null });
    }
    if (path === "/api/coach/move") remarks++;
    return Response.json({ ok: true, text: null });
  });
});
afterAll(() => {
  shared.engine?.close();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  useSettings.setState({ ...DEFAULT_SETTINGS, fastAnimation: true });
  useBotGame.getState().leave();
  useGame.getState().leave();
  saves.clear();
  shared.spoken = [];
  remarks = 0;
});

const GOSHA = botOf("gosha")!;
const game = () => useBotGame.getState();
const until = (check: () => void) => vi.waitFor(check, { timeout: 15_000, interval: 10 });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const played = (store: typeof useGame = useBotGame) => store.getState().moves.map(({ uci }) => uci).join(" ");
const phase = (name: string) => until(() => expect(game().phase).toBe(name));
const bubble = () => game().chat.find(({ id }) => id === game().shown)?.text ?? null;

function start(replies: (string | Error)[], startFen = DEFAULT_POSITION, color: "w" | "b" = "w") {
  shared.bot = replies;
  game().start({ color, level: GOSHA.rating, style: GOSHA.style, bot: GOSHA.id, startFen });
}
async function reload(store = useBotGame): Promise<void> {
  await sleep(30);
  store.setState({ ...store.getInitialState(), phase: "loading" });
  await store.getState().init();
}

/** 1. e4 g6: на h5 ферзя заберёт пешка. */
const QUEEN = "rnbqkbnr/pppppp1p/6p1/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";

it("бот не останавливает на ошибке, молчит о ходах и не зовёт ИИ, а оценки сохраняются", async () => {
  let dots = false;
  const stop = useBotGame.subscribe(({ typing }) => void (dots ||= typing));
  start(["g6h5"], QUEEN);
  expect(bubble()).toBe(GOSHA.hello);
  game().play("d1", "h5");
  expect(bubble(), "до первого хода ученика").toBeNull();
  await phase("player");
  expect(played()).toBe("d1h5 g6h5");
  expect(game().moves[0]).toMatchObject({ cls: "blunder" });
  await until(() => expect(game().moves[1].cls).toBeDefined());
  expect(game()).toMatchObject({ arrows: [], shown: null });
  expect(game().chat.map(({ text }) => text)).toEqual([GOSHA.hello]);
  await until(() => expect(saves.get(game().id)).toMatchObject({ bot: "gosha", level: GOSHA.rating, style: GOSHA.style, moves: [{ cls: "blunder" }, { cls: expect.any(String) }] }));

  // Отменённый ход: и тут ни слова.
  game().takeBack();
  expect(played()).toBe("");
  expect(game()).toMatchObject({ phase: "player", shown: null });
  expect(game().chat).toHaveLength(1);
  stop();
  expect({ dots, remarks, spoken: shared.spoken }).toEqual({ dots: false, remarks: 0, spoken: [] });
});

it("в конце бот говорит о своей победе, поражении и ничьей", async () => {
  start([], "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1");
  game().play("a1", "a8");
  await phase("over");
  expect([game().outcome, bubble()]).toEqual(["win", GOSHA.lost]);

  start(["d8h4"], "rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2");
  game().play("g2", "g4");
  await phase("over");
  expect([game().outcome, game().reason, bubble()]).toEqual(["loss", "Мат.", GOSHA.won]);

  start(["d5d4"], "8/8/8/3k4/R7/8/8/6K1 w - - 0 1");
  game().play("a4", "d4");
  await phase("over");
  expect([game().outcome, bubble()]).toEqual(["draw", GOSHA.draw]);
});

it("реванш: тот же соперник и другой цвет, а особая позиция — за ту же сторону", async () => {
  start(["e7e5"]);
  game().play("e2", "e4");
  await phase("player");
  game().rematch();
  expect(played(), "партия ещё идёт").toBe("e2e4 e7e5");
  game().resign();
  const first = game().id;
  shared.bot = ["d2d4"];
  // Второе касание той же кнопки цвет обратно не меняет.
  for (let i = 0; i < 2; i++) game().rematch();
  expect(game()).toMatchObject({ playerColor: "b", bot: "gosha", level: GOSHA.rating, style: GOSHA.style, startFen: DEFAULT_POSITION, outcome: null });
  expect(game().id).not.toBe(first);
  await until(() => expect(played()).toBe("d2d4"));

  const coach = useGame.getState;
  shared.coach = ["g6h5"];
  coach().start({ color: "w", level: 900, style: "greedy", startFen: QUEEN, opening: "Современная защита" });
  coach().play("d1", "h5");
  await until(() => expect(coach().phase).toBe("mistake"));
  coach().resign();
  coach().rematch();
  expect(coach()).toMatchObject({ phase: "player", playerColor: "w", bot: null, level: 900, style: "greedy", startFen: QUEEN, opening: "Современная защита", moves: [] });
});

it("подсказка в два шага: фигура, потом ход, без слов", async () => {
  start([], QUEEN);
  await game().hint();
  expect(game()).toMatchObject({ hintStep: 1, hintSquare: expect.stringMatching(/^[a-h][1-8]$/), arrows: [] });
  const square = game().hintSquare;
  await game().hint();
  expect(game()).toMatchObject({ hintStep: 2, hintSquare: null, arrows: [{ from: square, kind: "hint" }] });
  await game().hint();
  expect(game().arrows, "дальше показывать нечего").toHaveLength(1);
  expect(game().chat).toHaveLength(1);
});

it("после перезагрузки партия продолжается, даже если бот не успел ответить на ошибку", async () => {
  start(["e2e4"], DEFAULT_POSITION, "b");
  await phase("player");
  await reload();
  expect(game()).toMatchObject({ phase: "player", bot: "gosha" });
  expect(bubble(), "ученик ещё не ходил: приветствие на месте").toBe(GOSHA.hello);

  shared.bot = ["g1f3"];
  game().play("e7", "e5");
  await until(() => expect(played()).toBe("e2e4 e7e5 g1f3"));
  await reload();
  expect(game().phase).toBe("player");
  expect(bubble()).toBeNull();
  expect(played()).toBe("e2e4 e7e5 g1f3");

  start(["g6h5"], QUEEN);
  game().play("d1", "h5");
  await until(() => expect(saves.get(game().id)?.moves[0].cls).toBe("blunder"));
  const id = game().id;
  await until(() => expect(played()).toBe("d1h5 g6h5"));
  await sleep(100);
  saves.set(id, { ...saves.get(id)!, moves: saves.get(id)!.moves.slice(0, 1) });
  shared.bot = ["g6h5"];
  await reload();
  await until(() => expect(played()).toBe("d1h5 g6h5"));
  expect(game().phase).toBe("player");
});

it("партии с тренером и с ботом идут рядом и обе переживают перезагрузку", async () => {
  shared.coach = ["d7d5"];
  useGame.getState().start({ color: "w", level: 700 });
  start(["e7e5"]);
  // Оба думают одновременно: движок у них один.
  useGame.getState().play("d2", "d4");
  game().play("e2", "e4");
  await until(() => expect([played(useGame), played()]).toEqual(["d2d4 d7d5", "e2e4 e7e5"]));
  await until(() => expect(useGame.getState().chat.at(-1)?.text).toContain("Мой ответ: пешка d5."));
  expect(game().chat).toHaveLength(1);
  await until(() => expect([...saves.values()].map(({ bot }) => bot).sort()).toEqual(["gosha", null]));
  await sleep(200);

  await reload(useGame);
  await reload();
  expect([played(useGame), useGame.getState().bot]).toEqual(["d2d4 d7d5", null]);
  expect([played(), game().bot]).toEqual(["e2e4 e7e5", "gosha"]);
  game().resign();
  expect(useGame.getState().phase, "сдача боту не трогает партию с тренером").toBe("player");
});

it("движок перезапустила другая партия: бот думает заново, а не зависает", async () => {
  start([new AbortedError("Движок остановлен"), "e7e5"]);
  game().play("e2", "e4");
  // Бот задумался, а тренеру в это время нажали «Продолжить»: движок теперь другой.
  shared.engine = new Proxy(shared.engine!, {});
  await until(() => expect(played()).toBe("e2e4 e7e5"));
  expect(game()).toMatchObject({ phase: "player", problem: null });
});

it("бота больше нет в списке: вместо чужой партии — выбор соперника", async () => {
  start(["e7e5"]);
  game().play("e2", "e4");
  // Оценка ответа сохраняется последней: она не должна перезаписать подмену.
  await until(() => expect([...saves.values()].at(-1)?.moves[1]?.cls).toBeDefined());
  await sleep(30);
  const last = [...saves.values()].at(-1)!;
  saves.set(last.id, { ...last, bot: "nobody" });
  await reload();
  expect(game()).toMatchObject({ phase: "setup", moves: [] });
});

it("третье повторение с лишней ладьёй — ошибка, и шкала с отчётом показывают ничью", async () => {
  start(["g8f8", "f8g8", "g8f8", "f8g8"], "6k1/5ppp/8/8/8/8/R4PPP/6K1 b - - 0 40");
  for (const uci of ["a2b2", "b2a2", "a2b2", "b2a2"]) {
    await phase("player");
    expect(game().play(uci.slice(0, 2), uci.slice(2, 4))).toBe(true);
  }
  await phase("over");
  expect(game()).toMatchObject({ outcome: "draw", reason: "Позиция повторилась три раза." });
  const ended = { by: "player", white: 0.5, score: "0.0", cls: "blunder", notes: [expect.stringContaining("третий раз")] };
  expect(game().moves.at(-1)).toMatchObject(ended);
  const { startFen, bot, moves } = game();
  const last = moves.length - 1;
  expect(await gradeMove({ startFen, bot, moves }, last, { engine: shared.engine!, book: { has: () => false, name: () => null } })).toMatchObject(ended);
});

it("после отмены сохраняется и название дебюта", async () => {
  start(["e7e5", "b8c6"]);
  for (const uci of ["e2e4", "g1f3"]) {
    expect(game().play(uci.slice(0, 2), uci.slice(2, 4))).toBe(true);
    await phase("player");
  }
  await until(() => expect(game().opening).toBe("Дебют королевского коня"));
  game().takeBack();
  await until(() => expect(game().opening).toBe("Открытый дебют"));
  await reload();
  expect(game().opening).toBe("Открытый дебют");
});

it("ход сохраняется сразу, а партия без ходов не остаётся в списке", async () => {
  start(["e7e5"]);
  expect(game().play("e2", "e4")).toBe(true);
  await until(() => expect([...saves.values()].map(({ moves }) => moves.length)).toEqual([1]));
  await phase("player");
  game().takeBack();
  await until(() => expect(saves.size).toBe(0));

  // Чёрными: бот сходил, а ученик ещё нет — это не поражение.
  start(["e2e4"], DEFAULT_POSITION, "b");
  await phase("player");
  await until(() => expect(saves.size).toBe(1));
  game().resign();
  expect(game().phase).toBe("setup");
  await until(() => expect(saves.size).toBe(0));
});

it("заранее, из меню: без партии сразу готов выбор бота, а найденная партия до захода в раздел не начинается", async () => {
  const fresh = () => useBotGame.setState({ ...useBotGame.getInitialState(), phase: "loading" });
  fresh();
  await game().prepare();
  expect(game()).toMatchObject({ phase: "setup", saveProblem: null });

  start(["g8f6"]);
  game().play("e2", "e4");
  await phase("player");
  await until(() => expect(saves.get(game().id)?.moves).toHaveLength(2));
  // Прошлая страница закрыта: её незаконченная работа новой не касается.
  await sleep(300);
  fresh();
  await game().prepare();
  expect(game()).toMatchObject({ phase: "loading", moves: [] });
  await game().init();
  expect(played()).toBe("e2e4 g8f6");

  // База не прочиталась: об этом скажет сам раздел, а не меню.
  fresh();
  const fetched = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("нет связи"));
  await game().prepare();
  expect(game()).toMatchObject({ phase: "loading", saveProblem: null });
  fetched.mockRestore();
});
