import { DEFAULT_POSITION } from "chess.js";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { UciEngine } from "@/lib/engine/uci";
import { useSettings } from "@/lib/game/settings";
import { currentFen, endOf, useGame } from "@/lib/game/store";
import { DEFAULT_SETTINGS, type SavedGame } from "@/lib/game/types";
import { nodeEngine } from "@/scripts/node-engine";

const shared = vi.hoisted(() => ({ engine: null as UciEngine | null, replies: [] as string[] }));
// Без звука тренер молчит, поэтому звук включён, а вслух в тестах никто не говорит.
vi.mock("@/lib/voice", () => ({ speak: () => {}, stopSpeaking: () => {}, unlockVoice: () => {} }));
vi.mock("@/lib/engine/browser", () => ({ getEngine: () => shared.engine, resetEngine: () => {} }));
// Обычные ходы тренера. На ошибку он отвечает сам, поэтому список в этих тестах чаще пуст.
vi.mock("@/lib/engine/opponent", () => ({ chooseOpponentMove: async () => shared.replies.shift() }));

/** Последняя сохранённая партия: её и получит страница после перезагрузки. */
let saved: SavedGame | null = null;
/** Реплика ИИ. null — тренер говорит готовыми фразами. */
let ai: () => Promise<string | null> = async () => null;
let asked: { facts: { player: { notes: string[] }; coach: { move: string } | null; paused: boolean }; fens: string[] }[] = [];

beforeAll(async () => {
  shared.engine = await nodeEngine();
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(init.body as string) : null;
    if (path === "/api/games?active=1") return Response.json(saved);
    if (path.startsWith("/api/games/")) saved = { ...body, id: path.split("/").at(-1), summary: null };
    if (path !== "/api/coach/move") return Response.json({ ok: true });
    asked.push(body);
    return Response.json({ text: await ai() });
  });
});
afterAll(() => {
  shared.engine?.close();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  useSettings.setState({ ...DEFAULT_SETTINGS, fastAnimation: true });
  ai = async () => null;
  asked = [];
});

const game = () => useGame.getState();
const until = (check: () => void) => vi.waitFor(check, { timeout: 15_000, interval: 10 });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const played = () => game().moves.map(({ uci }) => uci).join(" ");
const says = () => game().chat.filter(({ from }) => from === "coach").map(({ text }) => text);
const phase = (name: string) => until(() => expect(game().phase).toBe(name));
const answered = (moves: string) => until(() => expect(played()).toBe(moves));

function start(startFen = DEFAULT_POSITION, color: "w" | "b" = "w", replies: string[] = []) {
  shared.replies = replies;
  game().start({ color, level: 700, startFen });
}

/** Как после перезагрузки: страница знает только то, что сохранено. */
async function reload(change: (game: SavedGame) => SavedGame = (same) => same): Promise<void> {
  await sleep(30);
  const kept = change(saved!);
  game().leave();
  saved = kept;
  useGame.setState({ phase: "loading" });
  await game().init();
}

/** 1. e4 g6: на h5 ферзя заберёт пешка. */
const QUEEN = "rnbqkbnr/pppppp1p/6p1/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
/** 1. f3 e5: после g4 мат в один ход. */
const FOOL = "rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2";

it("на ошибку тренер сразу отвечает на доске, а решает ученик", async () => {
  start(QUEEN);
  expect(game().play("d1", "h5")).toBe(true);
  await phase("mistake");
  expect(played(), "сначала виден сам ход со значком").toBe("d1h5");
  expect(game().moves[0].cls).toBe("blunder");
  expect(game().play("b1", "c3"), "пока тренер не ответил, ходить нельзя").toBe(false);

  await answered("d1h5 g6h5");
  expect(game()).toMatchObject({ phase: "mistake", outcome: null, planned: [] });
  expect(says().at(-1)).toContain("Ферзь h5 попадает под бой: забираю его пешкой.");
  expect(says().at(-1), "ответ назван один раз").not.toContain("Мой ответ");
  expect(game().moves[0].notes![0], "для разбора слова обычные").toBe("Ферзь h5 попадает под бой: я могу забрать его пешкой.");
  expect(asked[0]).toMatchObject({ facts: { paused: true, coach: { move: "пешка бьёт на h5" } } });
  expect(asked[0].fens.at(-1)).toBe(currentFen(game()));
  await until(() => expect(game().moves[1].cls, "ответ оценён для отчёта").toBeDefined());

  game().playOn();
  expect(game()).toMatchObject({ phase: "player", arrows: [], typing: false });
  expect(says().at(-1)).toBe("Хорошо, играем дальше. Твой ход.");
  await sleep(400);
  expect(played(), "второго хода у тренера нет").toBe("d1h5 g6h5");
  expect(game().play("b1", "c3")).toBe(true);
});

it("фигура не ждёт слов ИИ", async () => {
  let speak!: (text: string) => void;
  ai = () => new Promise((resolve) => (speak = resolve));
  start(QUEEN);
  game().play("d1", "h5");
  await answered("d1h5 g6h5");
  expect(game().typing).toBe(true);
  speak("Живой тренер.");
  await until(() => expect(says().at(-1)).toBe("Живой тренер."));
  expect(game().chat.at(-1)!.cls).toBe("blunder");
});

it("«Отменить» убирает ответ вместе с ошибкой, и к ней можно вернуться", async () => {
  start(QUEEN);
  for (const time of ["первый раз", "второй раз"]) {
    game().play("d1", "h5");
    await answered("d1h5 g6h5");
    game().takeBack();
    expect(played(), time).toBe("");
    expect(currentFen(game())).toBe(QUEEN);
    expect(game().phase).toBe("player");
    expect(says().at(-1)).toContain("Почему не «ферзь h5»? Ферзь h5 попадает под бой");
  }
});

it("кнопки работают и до ответа тренера", async () => {
  for (const act of [() => game().takeBack(), () => void game().hint()]) {
    start(QUEEN);
    game().play("d1", "h5");
    await phase("mistake");
    act();
    expect(game().phase).toBe("player");
    await sleep(400);
    expect(played(), "отменённый ответ не появляется").toBe("");
  }
  await until(() => expect(game().hintStep).toBe(1));

  start(QUEEN);
  game().play("d1", "h5");
  await phase("mistake");
  game().resign();
  await sleep(400);
  expect(game().phase).toBe("over");
  expect(played()).toBe("d1h5");

  start(QUEEN, "w", ["g8f6"]);
  game().play("d1", "h5");
  await phase("mistake");
  game().playOn();
  await answered("d1h5 g8f6");
  expect(game().phase).toBe("player");
});

it("подсказка после ответа тренера — о позиции до ошибки", async () => {
  start(QUEEN);
  game().play("d1", "h5");
  await answered("d1h5 g6h5");
  await game().hint();
  expect(game()).toMatchObject({ phase: "player", moves: [], hintStep: 1 });
});

it("ход на доске значит «играть дальше», и вторая ошибка подряд разбирается отдельно", async () => {
  // У тренера нет ферзя: и без своего ученику ещё есть что терять.
  start(QUEEN.replace("rnbqkbnr", "rnb1kbnr"));
  game().play("d1", "h5");
  await answered("d1h5 g6h5");
  expect(game().play("f1", "a6")).toBe(true);
  expect(game().moves[1].undecided).toBeUndefined();
  await phase("mistake");
  await until(() => expect(game().moves).toHaveLength(4));
  expect(game().moves[3].uci).toMatch(/a6$/);
  game().takeBack();
  expect(played()).toBe("d1h5 g6h5");
  expect(game().phase, "о первой ошибке уже всё решено").toBe("player");
});

it("подтверждение ходов действует и после ошибки", async () => {
  useSettings.setState({ confirmMoves: true });
  start(QUEEN);
  game().play("d1", "h5");
  game().confirm();
  await answered("d1h5 g6h5");
  expect(game().play("b1", "c3")).toBe(true);
  expect(game()).toMatchObject({ phase: "mistake", planned: [{ from: "b1", to: "c3" }] });
  game().forget();
  expect(game()).toMatchObject({ phase: "mistake", planned: [] });
  game().play("b1", "c3");
  game().confirm();
  expect(played()).toBe("d1h5 g6h5 b1c3");
  expect(game().phase).toBe("judging");
});

it("тренер играет белыми", async () => {
  start("rnbqkbnr/pppp1ppp/8/4p3/3PP3/8/PPP2PPP/RNBQKBNR b KQkq - 0 2", "b");
  game().play("d8", "g5");
  await answered("d8g5 c1g5");
  expect(game().phase).toBe("mistake");
  expect(game().moves[1].white).toBeGreaterThan(0.8);
});

it("ответ с матом партию не заканчивает: ход ещё можно вернуть", async () => {
  start(FOOL);
  game().play("g2", "g4");
  await answered("g2g4 d8h4");
  expect(game()).toMatchObject({ phase: "mistake", outcome: null });
  expect(game().moves[1]).toMatchObject({ white: 0, score: "мат" });
  expect(says().at(-1)).toMatch(/Мой ответ: ферзь h4\. Это мат\./);
  await reload();
  expect(game().phase).toBe("mistake");
  expect(played()).toBe("g2g4 d8h4");
  game().takeBack();
  expect(currentFen(game())).toBe(FOOL);

  game().play("g2", "g4");
  await answered("g2g4 d8h4");
  game().playOn();
  expect(game()).toMatchObject({ phase: "over", outcome: "loss", reason: "Мат." });
});

it("ответ, после которого ничья: играть уже нечего, но ход можно вернуть", async () => {
  // Король забирает последнюю ладью.
  start("8/8/8/3k4/R7/8/8/6K1 w - - 0 1");
  game().play("a4", "d4");
  await answered("a4d4 d5d4");
  expect(game()).toMatchObject({ phase: "mistake", outcome: null });
  await until(() => expect(says().at(-1)).toContain("Мой ответ: король бьёт на d4. Фигур для мата больше не хватает, а это сразу ничья."));
  expect(endOf(game())).toMatchObject({ outcome: "draw" });
  expect(game().play("g1", "f1")).toBe(false);
  game().playOn();
  expect(game()).toMatchObject({ phase: "over", outcome: "draw" });
});

it("ничья уже на доске: сдача её не превращает в поражение", async () => {
  start("8/8/8/3k4/R7/8/8/6K1 w - - 0 1");
  game().play("a4", "d4");
  await answered("a4d4 d5d4");
  game().resign();
  expect(game()).toMatchObject({ phase: "over", outcome: "draw" });
});

it("партия из дебюта сразу названа, и отмена хода имя не стирает", async () => {
  start(QUEEN, "w", ["f8g7"]);
  expect(game().opening).toBeNull();
  shared.replies = ["f8g7"];
  game().start({ color: "w", level: 700, startFen: QUEEN, opening: "Современная защита" });
  expect(game().opening).toBe("Современная защита");
  game().play("h2", "h4");
  await answered("h2h4 f8g7");
  game().takeBack();
  expect(played()).toBe("");
  expect(game().opening).not.toBeNull();
});

it("перезагрузка в любой момент безопасна", async () => {
  start(QUEEN);
  game().play("d1", "h5");
  await answered("d1h5 g6h5");
  // Сохранён только сам ход: тренер отвечает теперь.
  await reload((full) => ({ ...full, moves: full.moves.slice(0, 1) }));
  expect(game().phase).toBe("mistake");
  expect(played()).toBe("d1h5");
  await answered("d1h5 g6h5");
  expect(says().at(-1)).toContain("забираю его пешкой");

  // Ответ сохранён, а решения ещё нет.
  await reload();
  expect(game().phase).toBe("mistake");
  expect(played()).toBe("d1h5 g6h5");
  expect(game().play("b1", "c3"), "можно и просто пойти").toBe(true);
  game().takeBack();

  // Решение принято: к ошибке не возвращаемся.
  expect(game().phase).toBe("player");
  await reload();
  expect(game().phase).toBe("player");

  start(QUEEN);
  game().play("d1", "h5");
  await answered("d1h5 g6h5");
  game().playOn();
  await reload();
  expect(game().phase).toBe("player");
  expect(played()).toBe("d1h5 g6h5");
});

it("после сбоя движка вопрос об ошибке остаётся", async () => {
  start(QUEEN);
  game().play("d1", "h5");
  await answered("d1h5 g6h5");
  game().recover();
  expect(game()).toMatchObject({ phase: "mistake", problem: null });
  game().takeBack();
  expect(played()).toBe("");
});

it("сданная партия после сбоя движка не оживает", async () => {
  start(QUEEN);
  game().play("d1", "h5");
  await answered("d1h5 g6h5");
  useGame.setState({ problem: "Шахматный движок остановился." });
  game().resign();
  expect(game()).toMatchObject({ phase: "over", outcome: "loss", problem: null });
  game().recover();
  expect(game()).toMatchObject({ phase: "over", outcome: "loss" });
});

it("первая попытка остаётся у хода после отмены, а ход с подсказкой помечен", async () => {
  start(QUEEN, "w", ["f8g7", "b8c6"]);
  game().play("d1", "h5");
  await answered("d1h5 g6h5");
  const { cls, loss, white } = game().moves[0];
  game().takeBack();
  game().play("d2", "d4");
  await answered("d2d4 f8g7");
  await until(() => expect(game().moves[0].cls).toBeDefined());
  expect(game().moves[0].first).toEqual({ cls, loss, white });
  expect(game().moves[0].helped).toBeUndefined();

  // Второй раз отменили хороший ход: первой остаётся та же ошибка. И после перезагрузки тоже.
  game().takeBack();
  await phase("player");
  await game().hint();
  game().play("d2", "d4");
  await answered("d2d4 b8c6");
  await until(() => expect(game().moves[0].cls).toBeDefined());
  await reload();
  expect(game().moves[0]).toMatchObject({ first: { cls, loss, white }, helped: true });

  // Новая партия прошлых попыток не помнит.
  start(QUEEN, "w", ["f8g7"]);
  game().play("d2", "d4");
  await answered("d2d4 f8g7");
  expect(game().moves[0].first).toBeUndefined();
});
