import { DEFAULT_POSITION } from "chess.js";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { UciEngine } from "@/lib/engine/uci";
import { useSettings } from "@/lib/game/settings";
import { currentFen, planFrom, useGame } from "@/lib/game/store";
import { DEFAULT_SETTINGS } from "@/lib/game/types";
import { nodeEngine } from "@/scripts/node-engine";

const shared = vi.hoisted(() => ({ engine: null as UciEngine | null, replies: [] as string[] }));
// Без звука тренер молчит, поэтому звук включён, а вслух в тестах никто не говорит.
vi.mock("@/lib/voice", () => ({ speak: () => {}, stopSpeaking: () => {}, unlockVoice: () => {} }));
vi.mock("@/lib/engine/browser", () => ({ getEngine: () => shared.engine, resetEngine: () => {} }));
// Тренер отвечает так, как нужно тесту.
vi.mock("@/lib/engine/opponent", () => ({ chooseOpponentMove: async () => shared.replies.shift() }));

beforeAll(async () => {
  shared.engine = await nodeEngine();
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ text: null, ok: true }), { status: 200 }));
});
afterAll(() => {
  shared.engine?.close();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  useSettings.setState({ ...DEFAULT_SETTINGS, fastAnimation: true });
});

const game = () => useGame.getState();
const until = (check: () => void) => vi.waitFor(check, { timeout: 15_000, interval: 20 });
const played = () => game().moves.map(({ uci }) => uci).join(" ");
const planned = () => game().planned.map(({ from, to }) => from + to).join(" ");
const says = () => game().chat.filter(({ from }) => from === "coach").map(({ text }) => text);

function start(replies: string, startFen = DEFAULT_POSITION, color: "w" | "b" = "w") {
  shared.replies = replies.split(" ");
  game().start({ color, level: 700, startFen });
}

it("цепочка ходов заранее выполняется, и ни одна реплика не теряется", async () => {
  start("e7e5 b8c6 f8c5");
  expect(game().play("e2", "e4")).toBe(true);
  expect(game().play("g1", "f3")).toBe(true);
  expect(game().play("f3", "g5"), "второй ход считается от первого").toBe(true);
  expect(played(), "тренер о них не знает").toBe("e2e4");
  expect(planned()).toBe("g1f3 f3g5");
  expect(game().play("e1", "g1"), "слон ещё на месте").toBe(false);

  await until(() => expect(played()).toBe("e2e4 e7e5 g1f3"));
  expect(planned()).toBe("f3g5");
  expect(game().phase).toBe("judging");
  expect(says().at(-1), "о прошлом ходе говорим сразу").toContain("Мой ответ: пешка e5.");
  expect(game().typing, "реплика видна, пока оценивается новый ход").toBe(false);

  await until(() => expect(played()).toBe("e2e4 e7e5 g1f3 b8c6 f3g5"));
  expect(planned()).toBe("");
  expect(says().at(-1)).toContain("Мой ответ: конь c6.");
  await until(() => expect(says().at(-1)).toMatch(/Мой ответ: слон c5|Подожди|Давай|Ой|Стоп|Тут|Остановись/));
  expect(game().typing).toBe(false);
});

it("если ход заранее уже невозможен, вся цепочка отменяется", async () => {
  // Взятие рассчитано на d7-d5, но пешка туда не пошла.
  start("a7a6", "4k3/p2p4/8/8/4P3/8/8/4K3 w - - 0 1");
  game().play("e1", "e2");
  expect(game().play("e4", "d5"), "пешка d7 может пойти на d5").toBe(true);
  expect(game().play("d5", "d6")).toBe(true);
  await until(() => expect(game().phase).toBe("player"));
  expect(played()).toBe("e1e2 a7a6");
  expect(planned()).toBe("");
});

it("«Один» заменяет прежний ход, «Нет» не даёт ходить заранее", async () => {
  useSettings.setState({ premove: "one" });
  start("e7e5");
  game().play("e2", "e4");
  game().play("g1", "f3");
  expect(game().play("f3", "g5"), "считаем от настоящей доски").toBe(false);
  expect(game().play("d2", "d4")).toBe(true);
  expect(planned()).toBe("d2d4");
  expect(planFrom(game())).toBe(currentFen(game()));
  // Настройку поменяли посреди хода.
  useSettings.setState({ premove: "off" });
  expect(planned()).toBe("");
  expect(game().play("d2", "d4")).toBe(false);
  await until(() => expect(game().phase).toBe("player"));
  expect(played()).toBe("e2e4 e7e5");
});

it("ошибка, возврат хода, сдача и новая партия отменяют ходы заранее", async () => {
  start("e7e5");
  game().play("e2", "e4");
  await until(() => expect(game().phase).toBe("player"));
  game().play("f1", "a6");
  expect(game().play("g1", "f3")).toBe(true);
  await until(() => expect(game().phase).toBe("mistake"));
  expect(planned()).toBe("");
  expect(game().play("g1", "f3"), "на паузе заранее ходить нельзя").toBe(false);

  for (const cancel of [game().takeBack, game().resign, () => start("e7e5"), game().leave]) {
    start("e7e5");
    game().play("e2", "e4");
    game().play("d2", "d4");
    expect(planned()).toBe("d2d4");
    cancel();
    expect(planned()).toBe("");
  }
});

it("пешка заранее превращается в ферзя, а за чёрных можно ходить до первого хода тренера", async () => {
  start("h7h6 h6h5", "8/P5kp/8/8/8/8/8/K7 w - - 0 1");
  game().play("a1", "a2");
  expect(game().play("a7", "a8")).toBe(true);
  await until(() => expect(played()).toBe("a1a2 h7h6 a7a8q"));

  start("e2e4 g1f3", DEFAULT_POSITION, "b");
  expect(game().play("e7", "e5")).toBe(true);
  await until(() => expect(played()).toMatch(/^e2e4 e7e5/));
  expect(says()[0]).toContain("Мой ход: пешка e4.");
});

it("подтверждение: тренер узнаёт о ходе только после кнопки", async () => {
  useSettings.setState({ confirmMoves: true });
  start("e7e5 b8c6");
  expect(game().play("e2", "e5")).toBe(false);
  expect(game().play("e2", "e4")).toBe(true);
  expect(played()).toBe("");
  expect(game().phase).toBe("player");
  game().forget();
  expect(planned()).toBe("");
  game().play("d2", "d4");
  game().confirm();
  expect(played()).toBe("d2d4");

  // Ход заранее тоже ждёт подтверждения, остальные остаются в очереди.
  game().play("g1", "f3");
  game().play("b1", "c3");
  await until(() => expect(game().phase).toBe("player"));
  expect(played()).toBe("d2d4 e7e5");
  expect(planned()).toBe("g1f3 b1c3");
  game().confirm();
  expect(played()).toBe("d2d4 e7e5 g1f3");
  expect(planned()).toBe("b1c3");
  expect(says().at(-1), "обгонять реплику можно и обычным ходом").toContain("Мой ответ: пешка e5.");
});
