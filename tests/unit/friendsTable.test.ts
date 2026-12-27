import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Challenge, ClientMessage, Clocks, LiveGame, Lobby, ServerMessage } from "@/lib/friends/protocol";

type Sent = { message: ClientMessage; ok: () => Promise<void>; fail: (code: string, text?: string) => Promise<void> };
const net = vi.hoisted(() => ({ sent: [] as Sent[], quiet: 0, pings: 0 }));
vi.mock("@/lib/friends/connection", async () => {
  const { create } = await import("zustand");
  return {
    useConnection: create(() => ({ status: "online" })),
    quietFor: () => net.quiet,
    ping: () => void net.pings++,
    watchGame: () => undefined,
    send: (message: ClientMessage) =>
      new Promise<void>((resolve, reject) => {
        const settle = (run: () => void) => async () => {
          run();
          await vi.advanceTimersByTimeAsync(0);
        };
        net.sent.push({ message, ok: settle(resolve), fail: (code, text = code) => settle(() => reject(Object.assign(new Error(text), { code })))() });
      }),
  };
});

const ANNA = { id: "anna", name: "Анна", rating: 800 };
const BORIS = { id: "boris", name: "Борис", rating: 900 };
const LOBBY: Lobby = { me: { ...ANNA, games: 3 }, friends: [], requests: [], sent: [], challenges: [] };
const MIN = 60_000;

let table: typeof import("@/lib/friends/table");
let settings: typeof import("@/lib/game/settings").useSettings;
let connection: typeof import("@/lib/friends/connection").useConnection;

/** Партия Анны белыми. Часы идут у того, чей ход, если оба уже сходили. */
function live(moves: string[] = [], patch: Partial<LiveGame> = {}): LiveGame {
  const running = moves.length < 2 ? null : moves.length % 2 ? "b" : "w";
  return {
    id: "g1", white: ANNA, black: BORIS, time: { base: 600, inc: 0 }, rated: true, moves, clocks: { w: 10 * MIN, b: 10 * MIN, running },
    firstMove: moves.length < 2 ? MIN : null, draw: null, away: { w: null, b: null }, startedAt: Date.now(), over: null, ...patch,
  };
}
const get = () => table.useTable.getState();
const say = (message: ServerMessage) => table.receiveTable(message);
const welcome = (game: LiveGame | null, challenges: Challenge[] = []) => say({ t: "welcome", ...LOBBY, challenges, game });
const moved = (ply: number, uci: string, clocks: Partial<Clocks> = {}) =>
  say({ t: "moved", game: "g1", ply, uci, clocks: { w: 10 * MIN, b: 10 * MIN, running: ply < 1 ? null : ply % 2 ? "w" : "b", ...clocks }, firstMove: ply < 1 ? MIN : null });
const over = (patch: object = {}) =>
  say({ t: "over", game: "g1", over: { winner: "w", reason: "mate", ratings: { w: { before: 800, after: 820 }, b: { before: 900, after: 880 } }, at: Date.now(), ...patch }, clocks: { w: 9 * MIN, b: 8 * MIN, running: null } });
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const sans = () => get().line.map(({ san }) => san).join(" ");
const moves = () => net.sent.filter(({ message }) => message.t === "move");
/** Сколько времени видно на часах прямо сейчас. */
const clock = (side: "w" | "b") => {
  const { game, clockAt } = get();
  return game!.clocks[side] - (game!.clocks.running === side ? performance.now() - clockAt : 0);
};
/** Соединение пропало: всё, на что не ответили, отклоняется. */
async function cut(...waiting: Sent[]): Promise<void> {
  connection.setState({ status: "lost" });
  for (const one of waiting) await one.fail("network", "Нет связи");
}
const back = (game: LiveGame | null) => {
  connection.setState({ status: "online" });
  welcome(game);
};
const invite = (from: typeof ANNA, id = "c1"): Challenge =>
  ({ id, from, to: from === ANNA ? BORIS : ANNA, at: 0, rematchOf: "g1", time: { base: 600, inc: 0 }, color: "random", rated: true });

beforeEach(async () => {
  vi.useFakeTimers();
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value), removeItem: (key: string) => saved.delete(key) });
  Object.assign(net, { quiet: 0, pings: 0 });
  net.sent.length = 0;
  vi.resetModules();
  table = await import("@/lib/friends/table");
  settings = (await import("@/lib/game/settings")).useSettings;
  connection = (await import("@/lib/friends/connection")).useConnection;
  settings.setState({ premove: "many", confirmMoves: false, loaded: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("партия с сервера", () => {
  it("до партии доски нет, а с началом видно, за кого я играю", () => {
    welcome(null);
    expect(get()).toMatchObject({ game: null, me: "anna" });
    say({ t: "game", game: live(["e2e4", "e7e5"]) });
    expect(sans()).toBe("e4 e5");
    expect(get().game!.clocks.running).toBe("w");
    expect(table.isMyTurn(get())).toBe(true);
  });

  it("ход друга встаёт на доску, повтор и чужая партия ничего не меняют", () => {
    welcome(live(["e2e4", "e7e5", "g1f3"]));
    moved(3, "b8c6", { b: 9 * MIN });
    expect(sans()).toBe("e4 e5 Nf3 Nc6");
    expect(clock("b")).toBe(9 * MIN);
    moved(3, "b8c6", { b: 9 * MIN });
    say({ t: "moved", game: "other", ply: 4, uci: "f1c4", clocks: live().clocks, firstMove: null });
    expect(sans()).toBe("e4 e5 Nf3 Nc6");
  });

  it("другой ник на этом устройстве: старая партия исчезает", () => {
    welcome(live());
    say({ t: "welcome", ...LOBBY, me: { ...BORIS, games: 0 }, game: null });
    expect(get()).toMatchObject({ game: null, me: "boris" });
  });
});

describe("свой ход", () => {
  it("виден сразу, уходит на сервер, а подтверждение не меняет даже объектов", async () => {
    welcome(live(["e2e4", "e7e5"]));
    await wait(1500);
    expect(get().play("g1", "f3")).toBe(true);
    expect(sans()).toBe("e4 e5 Nf3");
    expect(moves()[0].message).toEqual({ t: "move", game: "g1", ply: 2, uci: "g1f3", spent: 1500 });
    expect(get().game!.clocks.running).toBe("b");
    expect(clock("w")).toBe(10 * MIN - 1500);
    const { line, game } = get();
    await wait(80);
    moved(2, "g1f3", { w: 10 * MIN - 1500 });
    await moves()[0].ok();
    expect(get().line).toBe(line);
    expect(get().game!.moves).toBe(game!.moves);
    expect(get().unsent).toBe(false);
  });

  it("«ok» раньше сообщения о ходе — тоже подтверждение", async () => {
    welcome(live(["e2e4", "e7e5"]));
    get().play("g1", "f3");
    await moves()[0].ok();
    expect(sans()).toBe("e4 e5 Nf3");
    moved(2, "g1f3");
    moved(3, "b8c6");
    expect(sans()).toBe("e4 e5 Nf3 Nc6");
  });

  it("не по правилам и не в игре — нельзя", () => {
    expect(get().play("e2", "e4")).toBe(false);
    welcome(live());
    expect(get().play("e2", "e5")).toBe(false);
    expect(get().play("e7", "e5")).toBe(false);
    expect(net.sent).toEqual([]);
  });

  it("сервер не принял ход: доска возвращается, причина видна", async () => {
    welcome(live(["e2e4", "e7e5"]));
    get().play("g1", "f3");
    await moves()[0].fail("illegal", "Так ходить нельзя");
    expect(sans()).toBe("e4 e5");
    expect(get().note).toBe("Так ходить нельзя");
    expect(get().game!.clocks.running).toBe("w");
  });

  it("превращение пешки уходит с буквой фигуры", () => {
    welcome(live(["g2g4", "h7h5", "g4h5", "g7g6", "h5g6", "h8h7", "g6h7", "a7a6"]));
    expect(get().play("h7", "g8", "n")).toBe(true);
    expect(moves()[0].message).toMatchObject({ uci: "h7g8n" });
  });

  it("мат виден сразу, а рейтинг — когда ответит сервер", async () => {
    welcome(live(["f2f3", "e7e5", "g2g4"], { white: BORIS, black: ANNA }));
    get().play("d8", "h4");
    expect(get()).toMatchObject({ settled: false, game: { over: { winner: "b", reason: "mate", ratings: null }, clocks: { running: null } } });
    // Подтверждение хода не показано отдельно: итог пришёл первым.
    over({ winner: "b" });
    expect(get().settled).toBe(true);
    expect(sans()).toBe("f3 e5 g4 Qh4#");
    expect(get().game!.over!.ratings!.w.after).toBe(820);
  });

  it("третье повторение — ничья без ожидания", () => {
    const dance = ["g1f3", "g8f6", "f3g1", "f6g8"];
    welcome(live([...dance, ...dance.slice(0, 3)], { white: BORIS, black: ANNA }));
    get().play("f6", "g8");
    expect(get().game!.over).toMatchObject({ winner: null, reason: "repetition" });
  });

  it("с подтверждением: ход ждёт «Подтвердить», время идёт", async () => {
    settings.setState({ confirmMoves: true });
    welcome(live(["e2e4", "e7e5"]));
    get().play("g1", "f3");
    expect([get().planned.length, net.sent.length, sans()]).toEqual([1, 0, "e4 e5"]);
    get().forget();
    get().play("b1", "c3");
    await wait(2000);
    get().confirm();
    expect(sans()).toBe("e4 e5 Nc3");
    expect(moves()[0].message).toMatchObject({ uci: "b1c3", spent: 2000 });
    expect(get().planned).toEqual([]);
  });
});

describe("обрыв", () => {
  it("ход, который не дошёл, досылается после возвращения, доска не дёргается", async () => {
    welcome(live(["e2e4", "e7e5"]));
    await wait(1000);
    get().play("g1", "f3");
    await cut(moves()[0]);
    expect(sans()).toBe("e4 e5 Nf3");
    expect(get()).toMatchObject({ unsent: true, note: null });
    // Сервер хода не видел, но время без связи вернёт: мои часы стоят.
    expect(get().game!.clocks.running).toBe(null);
    const { line } = get();
    await wait(5000);
    expect(clock("w")).toBe(10 * MIN - 1000);
    back(live(["e2e4", "e7e5"], { clocks: { w: 10 * MIN - 6000, b: 10 * MIN, running: "w" } }));
    expect(get().line).toBe(line);
    expect(get().unsent).toBe(false);
    expect(moves()).toHaveLength(2);
    expect(moves()[1].message).toEqual({ t: "move", game: "g1", ply: 2, uci: "g1f3", spent: 1000 });
    expect(get().game!.clocks.running).toBe("b");
    expect(clock("w")).toBe(10 * MIN - 6000);
  });

  it("без связи мои часы стоят с того мига, как сервер замолчал, а обдумывание считается без обрыва", async () => {
    welcome(live(["e2e4", "e7e5"]));
    await wait(9000);
    // Сервер молчит уже четыре секунды, но заметно это стало только сейчас.
    net.quiet = 4000;
    await cut();
    expect(clock("w")).toBe(10 * MIN - 5000);
    await wait(30_000);
    expect(clock("w")).toBe(10 * MIN - 5000);
    back(live(["e2e4", "e7e5"], { clocks: { w: 10 * MIN - 5000, b: 10 * MIN, running: "w" } }));
    await wait(2000);
    expect(clock("w")).toBe(10 * MIN - 7000);
    get().play("g1", "f3");
    expect(moves()[0].message).toMatchObject({ spent: 7000 });
  });

  it("ход, сделанный без связи: обдумывание — только до обрыва", async () => {
    welcome(live(["e2e4", "e7e5"]));
    await wait(3000);
    await cut();
    await wait(20_000);
    get().play("g1", "f3");
    await moves()[0].fail("network");
    expect(get()).toMatchObject({ unsent: true, game: { clocks: { running: null } } });
    back(live(["e2e4", "e7e5"], { clocks: { w: 10 * MIN - 3000, b: 10 * MIN, running: "w" } }));
    expect(moves().at(-1)!.message).toMatchObject({ ply: 2, uci: "g1f3", spent: 3000 });
  });

  it("обрыв в очередь друга его часов не останавливает", async () => {
    welcome(live(["e2e4", "e7e5", "g1f3"]));
    await cut();
    expect(get().game!.clocks.running).toBe("b");
  });

  it("прежнее соединение ожило само: ход уходит снова, часы идут", async () => {
    welcome(live(["e2e4", "e7e5"]));
    get().play("g1", "f3");
    await cut(moves()[0]);
    connection.setState({ status: "online" });
    await wait(0);
    expect(moves()).toHaveLength(2);
    expect(get()).toMatchObject({ unsent: false, game: { clocks: { running: "b" } } });
  });

  it("друга нет на связи: его часы стоят и пойдут, когда он вернётся", async () => {
    welcome(live(["e2e4", "e7e5", "g1f3"]));
    await wait(8000);
    say({ t: "away", game: "g1", away: { w: null, b: 3000 }, clocks: { w: 10 * MIN, b: 10 * MIN - 5000, running: null } });
    await wait(10_000);
    expect(clock("b")).toBe(10 * MIN - 5000);
    say({ t: "away", game: "g1", away: { w: null, b: null }, clocks: { w: 10 * MIN, b: 10 * MIN - 5000, running: "b" } });
    await wait(1000);
    expect(clock("b")).toBe(10 * MIN - 6000);
    // Пропал в мою очередь: мой ход его часов не запускает.
    moved(3, "b8c6", { b: 9 * MIN });
    say({ t: "away", game: "g1", away: { w: null, b: 100 }, clocks: { w: 10 * MIN, b: 9 * MIN, running: "w" } });
    get().play("f1", "b5");
    expect(get().game!.clocks.running).toBe(null);
  });

  it("мои часы дошли до нуля: сайт сразу отзывается, чтобы сервер не принял это за обрыв", async () => {
    welcome(live(["e2e4", "e7e5"], { clocks: { w: 3000, b: 10 * MIN, running: "w" } }));
    await wait(3000);
    expect(net.pings).toBe(0);
    await wait(300);
    expect(net.pings).toBe(1);
  });

  it("ход дошёл, а ответ потерялся: второй раз не уходит", async () => {
    welcome(live(["e2e4", "e7e5"]));
    get().play("g1", "f3");
    await cut(moves()[0]);
    back(live(["e2e4", "e7e5", "g1f3"]));
    expect(sans()).toBe("e4 e5 Nf3");
    expect(moves()).toHaveLength(1);
    expect(get().unsent).toBe(false);
  });

  it("пока меня не было, друг ответил: ход заранее срабатывает", async () => {
    welcome(live(["e2e4", "e7e5"]));
    get().play("g1", "f3");
    get().play("f1", "b5");
    await cut(moves()[0]);
    back(live(["e2e4", "e7e5", "g1f3", "b8c6"]));
    expect(sans()).toBe("e4 e5 Nf3 Nc6 Bb5");
    expect(moves()[1].message).toMatchObject({ ply: 4, uci: "f1b5", spent: 0 });
  });

  it("на сервере другая позиция: она главнее, мой ход и ходы заранее пропадают", async () => {
    welcome(live(["e2e4", "e7e5"]));
    get().play("g1", "f3");
    get().play("f1", "b5");
    await cut(moves()[0]);
    back(live(["e2e4", "e7e5", "d2d4", "e5d4"]));
    expect(sans()).toBe("e4 e5 d4 exd4");
    expect([get().planned, moves().length]).toEqual([[], 1]);
  });

  it("соединение живо, а ответа нет: пробуем снова сами", async () => {
    welcome(live(["e2e4", "e7e5"]));
    get().play("g1", "f3");
    await moves()[0].fail("network");
    expect(moves()).toHaveLength(1);
    await wait(600);
    expect(moves()).toHaveLength(2);
    await moves()[1].ok();
    expect(get().unsent).toBe(false);
  });

  it("мат без связи — ещё не победа", async () => {
    welcome(live(["f2f3", "e7e5", "g2g4"], { white: BORIS, black: ANNA }));
    get().play("d8", "h4");
    await cut(moves()[0]);
    expect(get().game!.over).toBeNull();
    back(live(["f2f3", "e7e5", "g2g4"], { white: BORIS, black: ANNA }));
    expect(get().game!.over).toMatchObject({ winner: "b", reason: "mate" });
  });

  it("партия кончилась без меня: итог приходит из законченных", async () => {
    welcome(live(["e2e4", "e7e5"]));
    connection.setState({ status: "lost" });
    back(null);
    expect(net.sent.at(-1)!.message).toMatchObject({ t: "archive" });
    say({ t: "archive", games: [live(["e2e4", "e7e5"], { over: { winner: "b", reason: "time", ratings: null, at: Date.now() } })], more: false });
    await net.sent.at(-1)!.ok();
    await wait(1000);
    expect(get()).toMatchObject({ settled: true, game: { over: { winner: "b", reason: "time" } } });
  });

  it("а если её там нет, партия отменена", async () => {
    welcome(live(["e2e4"]));
    back(null);
    say({ t: "archive", games: [], more: false });
    await net.sent.at(-1)!.ok();
    await wait(1000);
    expect(get().game!.over).toMatchObject({ winner: null, reason: "aborted" });
  });
});

describe("ходы заранее", () => {
  it("срабатывают в тот же миг, когда пришёл ход друга, и времени не занимают", async () => {
    welcome(live(["e2e4", "e7e5", "g1f3"]));
    expect(get().play("f1", "b5")).toBe(true);
    expect(get().play("e1", "g1")).toBe(true);
    expect(get().planned).toHaveLength(2);
    await wait(3000);
    moved(3, "b8c6");
    expect(sans()).toBe("e4 e5 Nf3 Nc6 Bb5");
    expect(moves()[0].message).toMatchObject({ ply: 4, uci: "f1b5", spent: 0 });
    expect(get().planned, "второй ход ждёт своей очереди").toHaveLength(1);
    expect(clock("w")).toBe(10 * MIN);
    moved(4, "f1b5");
    expect(get().planned).toHaveLength(1);
    moved(5, "a7a6");
    expect(sans()).toBe("e4 e5 Nf3 Nc6 Bb5 a6 O-O");
  });

  it("невозможный ход отменяется вместе с остальными", () => {
    welcome(live(["e2e4", "e7e5", "g1f3"]));
    get().play("f3", "e5");
    get().play("f1", "c4");
    moved(3, "f7f6");
    expect(sans()).toBe("e4 e5 Nf3 f6 Nxe5");
    get().forget();
    moved(4, "f3e5");
    expect(get().play("e5", "g4")).toBe(true);
    moved(5, "f6e5");
    expect(sans()).toBe("e4 e5 Nf3 f6 Nxe5 fxe5");
    expect(get().planned).toEqual([]);
  });

  it("«Один» помнит последний, «Нет» — ни одного", () => {
    welcome(live(["e2e4", "e7e5", "g1f3"]));
    settings.setState({ premove: "one" });
    get().play("f1", "b5");
    get().play("f1", "c4");
    expect(get().planned).toEqual([{ from: "f1", to: "c4", promotion: undefined }]);
    settings.setState({ premove: "off" });
    expect(get().planned).toEqual([]);
    expect(get().play("f1", "b5")).toBe(false);
  });

  it("с подтверждением ход заранее ждёт, пока его подтвердят", () => {
    settings.setState({ confirmMoves: true });
    welcome(live(["e2e4", "e7e5", "g1f3"]));
    get().play("f1", "b5");
    moved(3, "b8c6");
    expect([sans(), get().planned.length, moves().length]).toEqual(["e4 e5 Nf3 Nc6", 1, 0]);
    get().confirm();
    expect(sans()).toBe("e4 e5 Nf3 Nc6 Bb5");
  });

  it("пешка, сходившая заранее, становится ферзём", () => {
    welcome(live(["g2g4", "h7h5", "g4h5", "g7g6", "h5g6", "h8h7", "g6h7"]));
    get().play("h7", "g8");
    moved(7, "a7a6");
    expect(moves()[0].message).toMatchObject({ uci: "h7g8q" });
  });
});

describe("часы", () => {
  it("прибавка видна сразу, а до двух первых ходов часы стоят", () => {
    welcome(live([], { time: { base: 600, inc: 5 } }));
    get().play("e2", "e4");
    expect(get().game).toMatchObject({ firstMove: MIN, clocks: { w: 10 * MIN, running: null } });
    moved(0, "e2e4");
    moved(1, "e7e5");
    expect(get().game!.firstMove).toBeNull();
    vi.advanceTimersByTime(4000);
    get().play("g1", "f3");
    expect(clock("w")).toBe(10 * MIN - 4000 + 5000);
  });

  it("мой первый ход чёрными запускает часы друга", async () => {
    welcome(live(["e2e4"], { white: BORIS, black: ANNA }));
    get().play("e7", "e5");
    expect(get().game).toMatchObject({ firstMove: null, clocks: { running: "w" } });
    await wait(1000);
    expect(clock("w")).toBe(10 * MIN - 1000);
  });

  it("задержка сети не возвращает время друга назад, а большую разницу решает сервер", async () => {
    welcome(live(["e2e4", "e7e5"]));
    get().play("g1", "f3");
    await wait(300);
    moved(2, "g1f3", { b: 10 * MIN - 50 });
    expect(clock("b")).toBe(10 * MIN - 300);
    moved(3, "b8c6", { b: 10 * MIN - 5000 });
    expect(clock("b")).toBe(10 * MIN - 5000);
    get().play("f1", "b5");
    moved(4, "f1b5", { b: 5 * MIN });
    expect(clock("b")).toBe(5 * MIN);
  });

  it("табло: минуты и секунды, под конец десятые, и просыпается только на смене цифры", async () => {
    const { clockFace } = await import("@/components/friends/Clock");
    const face = (ms: number) => clockFace(ms).text;
    expect([600_000, 599_999, 599_000, 20_000, 19_999, 9_450, 40, 0, -500, 10_800_000].map(face)).toEqual(
      ["10:00", "10:00", "9:59", "0:20", "0:19.9", "0:09.4", "0:00.0", "0:00", "0:00", "180:00"],
    );
    for (let left = 21_500; left > 0; ) {
      const { text, next } = clockFace(left);
      expect(face(left - next + 0.5), `${left}`).toBe(text);
      left -= next + 1;
      expect(face(left), `${left}`).not.toBe(text);
    }
    expect(clockFace(0).next).toBe(Infinity);
  });
});

describe("сдача, ничья и победа без соперника", () => {
  it("сдача видна сразу; не вышло — партия продолжается", async () => {
    welcome(live(["e2e4", "e7e5"]));
    await wait(2000);
    get().resign();
    expect(get().game!.over).toMatchObject({ winner: "b", reason: "resign" });
    expect(clock("w")).toBe(10 * MIN - 2000);
    await wait(3000);
    expect(clock("w"), "часы встали").toBe(10 * MIN - 2000);
    await net.sent[0].fail("network", "Нет связи с сервером");
    expect(get()).toMatchObject({ game: { over: null }, note: "Нет связи с сервером" });
    expect(clock("w")).toBe(10 * MIN - 5000);
    back(live(["e2e4", "e7e5"]));
    expect(get().note, "связь вернулась").toBeNull();
  });

  it("ход друга, который был в пути, сдачу не отменяет", () => {
    welcome(live(["e2e4", "e7e5", "g1f3"]));
    get().resign();
    moved(3, "b8c6");
    expect(get().game!.over).toMatchObject({ reason: "resign" });
    over({ winner: "b", reason: "resign" });
    expect(get().settled).toBe(true);
  });

  it("сдача до первых ходов отменяет партию", () => {
    welcome(live());
    get().resign();
    expect(get().game!.over).toMatchObject({ winner: null, reason: "aborted" });
  });

  it("предложение ничьей: ждёт, отзывается, а отказ запоминается", () => {
    welcome(live(["e2e4", "e7e5"]));
    get().draw(true);
    expect(get().game!.draw).toBe("w");
    say({ t: "draw", game: "g1", draw: "w" });
    get().draw(false);
    say({ t: "draw", game: "g1", draw: null });
    expect(get()).toMatchObject({ refused: null, game: { draw: null } });
    get().draw(true);
    say({ t: "draw", game: "g1", draw: "w" });
    say({ t: "draw", game: "g1", draw: null });
    expect(get()).toMatchObject({ refused: 2, offeredAt: 1, game: { draw: null } });
    expect(table.movesBy(get().game!.moves, "w")).toBe(1);
  });

  it("предложение, которое не дошло, можно повторить", async () => {
    welcome(live(["e2e4", "e7e5"]));
    get().draw(true);
    expect(get().offeredAt).toBe(1);
    await net.sent[0].fail("network", "Нет связи");
    expect(get()).toMatchObject({ offeredAt: null, note: "Нет связи", game: { draw: null } });
  });

  it("друг сходил вместо ответа — это отказ", () => {
    welcome(live(["e2e4", "e7e5", "g1f3"]));
    get().draw(true);
    say({ t: "draw", game: "g1", draw: "w" });
    moved(3, "b8c6");
    expect(get()).toMatchObject({ refused: 4, game: { draw: null } });
  });

  it("предложение друга: принять сразу или сходить и этим отказаться", async () => {
    welcome(live(["e2e4", "e7e5"], { draw: "b" }));
    get().draw(true);
    expect(get().game!.over).toMatchObject({ winner: null, reason: "agreed" });
    await net.sent[0].fail("gone", "Предложения уже нет");
    expect(get().game!.over).toBeNull();
    get().play("g1", "f3");
    expect(get().game!.draw).toBeNull();
    expect(net.sent.slice(1).map(({ message }) => message)).toMatchObject([{ t: "draw", yes: false }, { t: "move" }]);
  });

  it("предложение исчезло в тот же миг, когда я согласился: партия идёт, а моё «да» — уже новое предложение", async () => {
    welcome(live(["e2e4", "e7e5"], { draw: "b" }));
    get().draw(true);
    say({ t: "draw", game: "g1", draw: null });
    expect(get().game!.over).toBeNull();
    say({ t: "draw", game: "g1", draw: "w" });
    await net.sent[0].ok();
    expect(get()).toMatchObject({ settled: false, game: { over: null, draw: "w" } });
    expect(get().play("g1", "f3")).toBe(true);
  });

  it("друг ушёл: победу можно забрать, а если он вернулся, партия продолжается", async () => {
    welcome(live(["e2e4", "e7e5"]));
    say({ t: "away", game: "g1", away: { w: null, b: 5000 } });
    expect(get()).toMatchObject({ awayAt: performance.now(), game: { away: { b: 5000 } } });
    get().claim();
    expect(get().game!.over).toMatchObject({ winner: "w", reason: "left" });
    await net.sent[0].fail("bad", "Друг уже вернулся");
    expect(get()).toMatchObject({ note: "Друг уже вернулся", game: { over: null } });
  });
});

describe("после партии", () => {
  beforeEach(() => {
    welcome(live(["e2e4", "e7e5"]));
    over({ reason: "resign" });
  });
  const lobby = (...challenges: Challenge[]) => say({ t: "lobby", ...LOBBY, challenges });

  it("выход убирает партию, и после переподключения она не всплывает", () => {
    const done = live(["e2e4", "e7e5"], { over: get().game!.over });
    welcome(null);
    expect(get().game, "итог остаётся, пока его не закрыли").not.toBeNull();
    get().leave();
    expect(get().game).toBeNull();
    welcome(done);
    expect(get().game).toBeNull();
    welcome(live([], { id: "g2" }));
    expect(get().game!.id).toBe("g2");
  });

  it("незаконченную партию выход не убирает", () => {
    welcome(live([], { id: "g2" }));
    get().leave();
    expect(get().game!.id).toBe("g2");
  });

  it("реванш: приглашение видно сразу, отзывается, отказ говорит словами", async () => {
    get().again();
    expect(get().rematch).toEqual({ by: "me", id: null });
    lobby();
    expect(get().rematch, "список пришёл раньше ответа").not.toBeNull();
    lobby(invite(ANNA));
    expect(get().rematch).toEqual({ by: "me", id: "c1" });
    get().noAgain();
    expect(get().rematch).toBeNull();
    expect(net.sent.at(-1)!.message).toEqual({ t: "decline", challenge: "c1" });
    lobby(invite(ANNA));
    expect(get().rematch, "запоздавший список").toBeNull();
    get().again();
    lobby(invite(ANNA, "c2"));
    lobby();
    say({ t: "declined", challenge: "c2", by: BORIS });
    expect(get()).toMatchObject({ rematch: null, note: "Борис сейчас не играет" });
  });

  it("реванш не ушёл — понятно почему", async () => {
    get().again();
    await net.sent.at(-1)!.fail("offline", "Борис не на связи");
    expect(get()).toMatchObject({ rematch: null, note: "Борис не на связи" });
  });

  it("друг зовёт на реванш: согласие начинает новую партию с чистой доски", () => {
    lobby(invite(BORIS));
    expect(get().rematch).toEqual({ by: "friend", id: "c1" });
    get().again();
    expect(net.sent.at(-1)!.message).toEqual({ t: "accept", challenge: "c1" });
    lobby();
    expect(get().rematch!.by).toBe("both");
    say({ t: "game", game: live([], { id: "g2", white: BORIS, black: ANNA }) });
    expect(get()).toMatchObject({ rematch: null, line: [], settled: false, game: { id: "g2", over: null } });
  });
});
