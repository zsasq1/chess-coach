import { DEFAULT_POSITION } from "chess.js";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { UciEngine } from "@/lib/engine/uci";
import { useSettings } from "@/lib/game/settings";
import { setAway, useGame } from "@/lib/game/store";
import { DEFAULT_SETTINGS, type SavedGame, type Settings } from "@/lib/game/types";
import { nodeEngine } from "@/scripts/node-engine";

const shared = vi.hoisted(() => ({ engine: null as UciEngine | null, replies: [] as string[], spoken: [] as string[] }));
vi.mock("@/lib/voice", () => ({ speak: (text: string) => void shared.spoken.push(text), stopSpeaking: () => {}, unlockVoice: () => {} }));
vi.mock("@/lib/engine/browser", () => ({ getEngine: () => shared.engine, resetEngine: () => {} }));
vi.mock("@/lib/engine/opponent", () => ({ chooseOpponentMove: async () => shared.replies.shift() }));

let saved: SavedGame | null = null;
/** Настройки, которые лежат на сервере. */
let stored: Partial<Settings> = {};
/** Сколько раз спросили ИИ о ходе и что он ответит. */
let asked = 0;
let ai: () => Promise<string | null> = async () => null;
/** Ответ в чате: приходит, когда тест его отпустит. */
let answer: () => Promise<string> = async () => "Потому что конь под боем.";

beforeAll(async () => {
  shared.engine = await nodeEngine();
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path === "/api/games?active=1") return Response.json(saved);
    if (path === "/api/settings") return Response.json(init?.method === "PUT" ? { ok: true } : stored);
    if (path.startsWith("/api/games/")) saved = { ...JSON.parse(init!.body as string), id: path.split("/").at(-1), summary: null };
    if (path === "/api/coach/chat") return new Response(`${JSON.stringify({ type: "text", delta: await answer() })}\n`);
    if (path !== "/api/coach/move") return Response.json({ ok: true });
    asked++;
    return Response.json({ text: await ai() });
  });
});
afterAll(() => {
  shared.engine?.close();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  useSettings.setState({ ...DEFAULT_SETTINGS, voice: false, fastAnimation: true });
  setAway(false);
  ai = async () => null;
  answer = async () => "Потому что конь под боем.";
  asked = 0;
  shared.spoken = [];
});

const game = () => useGame.getState();
const until = (check: () => void) => vi.waitFor(check, { timeout: 15_000, interval: 10 });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const phase = (name: string) => until(() => expect(game().phase).toBe(name));
const played = (count: number) => until(() => expect(game().moves).toHaveLength(count));
const bubble = () => game().chat.find(({ id }) => id === game().shown)?.text ?? null;
/** Ни облачка, ни точек, ни записи в чате, ни голоса, ни запроса к ИИ. */
const silence = (when: string) => {
  expect({ chat: game().chat, shown: game().shown, typing: game().typing, asked, spoken: shared.spoken }, when).toEqual({ chat: [], shown: null, typing: false, asked: 0, spoken: [] });
};

function start(startFen = DEFAULT_POSITION, replies: string[] = [], color: "w" | "b" = "w") {
  shared.replies = replies;
  game().start({ color, level: 700, startFen });
}
async function reload(): Promise<void> {
  await sleep(30);
  const kept = saved;
  game().leave();
  saved = kept;
  useGame.setState({ phase: "loading" });
  await game().init();
}

/** 1. Nc3 d5: пешка пойдёт на d4 и нападёт на коня, а к такому ходу есть стрелка. */
const KNIGHT = "rnbqkbnr/ppp1pppp/8/3p4/8/2N5/PPPPPPPP/R1BQKBNR w KQkq - 0 2";
/** 1. e4 g6: на h5 ферзя заберёт пешка. */
const QUEEN = "rnbqkbnr/pppppp1p/6p1/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";

it("без звука тренер молчит всю партию: начало, ходы, ошибка, возврат, «Играть дальше», конец", async () => {
  // Точки «думает» могли бы мелькнуть между ходами.
  let dots = false;
  const stop = useGame.subscribe(({ typing }) => void (dots ||= typing));
  start(KNIGHT, ["d5d4"]);
  silence("начало");
  game().play("g1", "f3");
  silence("ход ученика");
  await phase("player");
  await until(() => expect(game().arrows, "стрелки остаются").not.toEqual([]));
  silence("ответ тренера");
  await until(() => expect(game().moves[1].cls, "ходы оцениваются").toBeDefined());
  game().takeBack();
  silence("возврат");

  start(QUEEN);
  game().play("d1", "h5");
  await played(2);
  expect(game().phase, "ответ на доске, а решает ученик").toBe("mistake");
  expect(game().moves[0].cls).toBe("blunder");
  silence("ошибка");
  game().takeBack();
  silence("возврат ошибки");
  game().play("d1", "h5");
  await played(2);
  game().playOn();
  silence("играем дальше");
  game().resign();
  expect(game()).toMatchObject({ phase: "over", outcome: "loss", reason: "Партия закончилась сдачей." });
  silence("сдача");

  start("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1");
  game().play("a1", "a8");
  await phase("over");
  expect(game()).toMatchObject({ outcome: "win", reason: "Мат." });
  silence("мат");

  // Тренер начинает сам и с характером: приветствия тоже нет.
  shared.replies = ["e2e4"];
  game().start({ color: "b", level: 700, style: "gambit" });
  await phase("player");
  await until(() => expect(game().moves[0].cls).toBeDefined());
  silence("тренер начал партию");
  stop();
  expect(dots, "точек не было ни разу").toBe(false);
});

it("подсказка приходит и без звука, видна до следующего хода и молча", async () => {
  start(DEFAULT_POSITION, ["e7e5"]);
  const seen: (string | null)[] = [];
  for (let i = 0; i < 3; i++) {
    await game().hint();
    seen.push(bubble());
  }
  expect(seen[1]).toMatch(/^Присмотрись к одной фигуре/);
  expect(seen[2]).toMatch(/^Лучший ход здесь/);
  expect(new Set(seen).size).toBe(3);
  expect(shared.spoken).toEqual([]);
  game().play("e2", "e4");
  expect(game()).toMatchObject({ shown: null, typing: false });
  await phase("player");
  expect(bubble()).toBeNull();
  expect(game().chat, "в чате подсказки остались").toHaveLength(3);

  await game().hint();
  expect(bubble()).not.toBeNull();
  game().takeBack();
  expect(bubble(), "ход вернули: подсказка была о другой позиции").toBeNull();
  await game().hint();
  game().resign();
  expect(bubble()).toBeNull();
});

it("ответ на вопрос приходит и без звука, даже если тем временем сделан ход", async () => {
  start(DEFAULT_POSITION, ["e7e5", "b8c6"]);
  await game().ask("Почему не конь f3?");
  expect(bubble()).toBe("Потому что конь под боем.");
  game().play("e2", "e4");
  expect(bubble()).toBeNull();
  await phase("player");

  let release!: (text: string) => void;
  answer = () => new Promise((resolve) => (release = resolve));
  const asking = game().ask("А что теперь?");
  await until(() => expect(release).toBeDefined());
  game().play("g1", "f3");
  await until(() => expect(game().phase).toBe("player"));
  expect(game().answering).toBe(true);
  release("Вывести коня.");
  await asking;
  expect(bubble()).toBe("Вывести коня.");
  expect(shared.spoken).toEqual([]);
});

it("звук выключили посреди партии: облачко исчезает сразу, а ответ ИИ не появляется", async () => {
  useSettings.setState({ voice: true });
  let release!: (text: string) => void;
  ai = () => new Promise((resolve) => (release = resolve));
  start(DEFAULT_POSITION, ["e7e5", "b8c6", "f8c5"]);
  expect(bubble()).toMatch(/^Начинаем!/);
  game().play("e2", "e4");
  expect(game().typing).toBe(true);
  await until(() => expect(asked).toBe(1));

  await useSettings.getState().change({ voice: false });
  expect(game()).toMatchObject({ shown: null, typing: false });
  // Включили обратно, пока ответ ещё в пути: он всё равно о прошлом ходе.
  await useSettings.getState().change({ voice: true });
  release("Опоздавшая реплика.");
  await sleep(50);
  expect(game()).toMatchObject({ shown: null, typing: false });
  expect(game().chat).toHaveLength(1);

  ai = async () => "Живой тренер.";
  game().play("g1", "f3");
  expect(game().typing, "со следующего хода тренер снова говорит").toBe(true);
  await until(() => expect(bubble()).toBe("Живой тренер."));
  expect(shared.spoken.at(-1)).toBe("Живой тренер.");
});

it("звук включили, пока тренер думает над ходом: заговорит он со следующего", async () => {
  start(DEFAULT_POSITION, ["e7e5", "b8c6"]);
  game().play("e2", "e4");
  await useSettings.getState().change({ voice: true });
  await phase("player");
  await until(() => expect(game().moves[1].cls).toBeDefined());
  silence("тот же ход");
  game().play("g1", "f3");
  await until(() => expect(bubble()).toMatch(/Мой ответ: конь c6/));
});

it("ответ на вопрос, который уже пишется, выключенный звук не обрывает", async () => {
  useSettings.setState({ voice: true });
  start(DEFAULT_POSITION);
  let release!: (text: string) => void;
  answer = () => new Promise((resolve) => (release = resolve));
  const asking = game().ask("С чего начать?");
  await until(() => expect(release).toBeDefined());
  await useSettings.getState().change({ voice: false });
  expect(bubble()).toBeNull();
  release("С центра.");
  await asking;
  expect(bubble()).toBe("С центра.");
  expect(shared.spoken).not.toContain("С центра.");
});

it("после перезагрузки: без звука облачка нет, со звуком не всплывает старое, а стрелки на месте", async () => {
  useSettings.setState({ voice: true });
  start(KNIGHT, ["d5d4", "f7f5"]);
  game().play("g1", "f3");
  await until(() => expect(bubble()).toMatch(/Мой ответ: пешка d4/));
  const said = bubble();
  await reload();
  expect(bubble(), "свежая реплика на месте").toBe(said);

  await useSettings.getState().change({ voice: false });
  await reload();
  expect(bubble()).toBeNull();
  expect(game().arrows).not.toEqual([]);

  game().play("c3", "e4");
  await phase("player");
  await until(() => expect(game().moves[3].arrows?.length).toBeGreaterThan(0));
  const { arrows } = game();
  await sleep(100);
  await reload();
  expect(bubble()).toBeNull();
  expect(game().arrows, "стрелки к последнему ходу, а не к старой реплике").toEqual(arrows);

  await useSettings.getState().change({ voice: true });
  await reload();
  expect(bubble(), "звук включён, но последняя реплика — о давно прошедшем ходе").toBeNull();
});

it("партия ждёт настроек: сначала нужно знать, что звук выключен", async () => {
  start(QUEEN);
  game().play("d1", "h5");
  await played(2);
  await sleep(30);
  // Как при открытии страницы: в памяти стандартные настройки со звуком, на сервере он выключен.
  vi.resetModules();
  stored = { ...DEFAULT_SETTINGS, voice: false, fastAnimation: true };
  const fresh = await import("@/lib/game/store");
  saved = { ...saved!, moves: saved!.moves.slice(0, 1) };
  await fresh.useGame.getState().init();
  await until(() => expect(fresh.useGame.getState().moves).toHaveLength(2));
  await sleep(50);
  expect(fresh.useGame.getState()).toMatchObject({ phase: "mistake", shown: null, typing: false, chat: [] });
  expect(asked).toBe(0);
});

it("когда ученик ушёл на другую страницу, реплика появляется, но вслух не звучит", async () => {
  useSettings.setState({ voice: true });
  start(DEFAULT_POSITION, ["e7e5"]);
  shared.spoken = [];
  game().play("e2", "e4");
  setAway(true);
  await until(() => expect(bubble()).toMatch(/Мой ответ: пешка e5/));
  expect(shared.spoken).toEqual([]);
});

it("подсказку попросили раньше, чем тренер договорил: она остаётся в облачке, а реплика ждёт в разговоре", async () => {
  useSettings.setState({ voice: true });
  let release!: (text: string) => void;
  ai = () => new Promise((resolve) => (release = resolve));
  start(DEFAULT_POSITION, ["e7e5"]);
  game().play("e2", "e4");
  await until(() => expect(asked).toBe(1));
  await Promise.all([game().hint(), game().hint()]);
  expect(game(), "двойное нажатие не перескочило через слова").toMatchObject({ hintStep: 1, typing: false });
  const hint = bubble();
  await game().hint();
  await game().hint();
  const { arrows } = game();
  expect(arrows).toMatchObject([{ kind: "hint" }]);
  const words = bubble();
  expect(words).not.toBe(hint);
  shared.spoken = [];
  release("Опоздавшая реплика.");
  await until(() => expect(game().chat.at(-1)!.text).toBe("Опоздавшая реплика."));
  expect(bubble()).toBe(words);
  expect(game().arrows).toBe(arrows);
  expect(shared.spoken).toEqual([]);
});

it("спросили и пошли дальше: ответ не закрывает слова о новом ходе и помнит свой вопрос", async () => {
  useSettings.setState({ voice: true });
  start(DEFAULT_POSITION, ["e7e5"]);
  let release!: (text: string) => void;
  answer = () => new Promise((resolve) => (release = resolve));
  const asking = game().ask("С чего начать?");
  await until(() => expect(release).toBeDefined());
  game().play("e2", "e4");
  await until(() => expect(bubble()).toMatch(/Мой ответ: пешка e5/));
  const words = bubble();
  shared.spoken = [];
  release("С центра.");
  await asking;
  expect(bubble()).toBe(words);
  expect(shared.spoken).toEqual([]);
  const { chat } = game();
  expect(chat.at(-1)).toMatchObject({ text: "С центра.", answers: chat.find(({ from }) => from === "player")!.id });
  expect(chat.filter(({ answers }) => answers)).toHaveLength(1);
});
