import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Challenge, ClientMessage, LiveGame, Lobby, ServerMessage } from "@/lib/friends/protocol";

type Sent = { message: ClientMessage; ok: () => Promise<void>; fail: (code: string) => Promise<void> };
const net = vi.hoisted(() => ({ sent: [] as Sent[] }));
vi.mock("@/lib/friends/connection", async () => {
  const { create } = await import("zustand");
  return {
    NO_NETWORK: "Нет связи",
    FriendsError: Error,
    connect: () => undefined,
    useConnection: create(() => ({ status: "online" })),
    quietFor: () => 0,
    ping: () => undefined,
    watchGame: () => undefined,
    send: (message: ClientMessage) =>
      new Promise<void>((resolve, reject) => {
        const settle = async (run: () => void) => {
          run();
          await vi.advanceTimersByTimeAsync(0);
        };
        net.sent.push({ message, ok: () => settle(resolve), fail: (code) => settle(() => reject(Object.assign(new Error(code), { code }))) });
      }),
  };
});

const ANNA = { id: "anna", name: "Анна", rating: 800 };
const BORIS = { id: "boris", name: "Борис", rating: 900 };
const FRIEND = { ...BORIS, online: true, playing: false, seen: 0, score: { won: 0, lost: 0, drawn: 0 } };
const LOBBY: Lobby = { me: { ...ANNA, games: 3 }, friends: [FRIEND], requests: [], sent: [], challenges: [] };
const TEN = { time: { base: 600, inc: 0 }, color: "random", rated: true } as const;

let table: typeof import("@/lib/friends/table");
let lobby: typeof import("@/lib/friends/lobby");
const get = () => lobby.useLobby.getState();
const say = (message: ServerMessage) => {
  table.receiveTable(message);
  lobby.receiveLobby(message);
};
const list = (...challenges: Challenge[]) => say({ t: "lobby", ...LOBBY, challenges });
const call = (id: string, from = ANNA, rematchOf: string | null = null): Challenge => ({ ...TEN, id, from, to: from === ANNA ? BORIS : ANNA, at: 0, rematchOf });
const game = (id: string, over = false): LiveGame => ({
  id, white: ANNA, black: BORIS, time: TEN.time, rated: true, moves: ["e2e4", "e7e5"], clocks: { w: 600_000, b: 600_000, running: over ? null : "w" },
  firstMove: null, draw: null, away: { w: null, b: null }, startedAt: 0, over: over ? { winner: "w", reason: "resign", ratings: null, at: 0 } : null,
});
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const sent = () => net.sent.map(({ message }) => message);

beforeEach(async () => {
  vi.useFakeTimers();
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value), removeItem: (key: string) => saved.delete(key) });
  net.sent.length = 0;
  vi.resetModules();
  table = await import("@/lib/friends/table");
  lobby = await import("@/lib/friends/lobby");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("ушёл от доски, а друг ещё думает о реванше: приглашение видно в списке, и его можно отменить", async () => {
  say({ t: "welcome", ...LOBBY, game: game("g1", true) });
  table.useTable.getState().again();
  list(call("c1", ANNA, "g1"));
  expect(get().calls, "пока партия на доске, о реванше говорит она").toEqual({});
  table.useTable.getState().leave();
  expect(get().calls.boris).toMatchObject({ id: "c1", state: "waiting" });
  void lobby.cancel("boris");
  await wait(0);
  expect(sent().at(-1)).toEqual({ t: "decline", challenge: "c1" });
  list();
  await wait(1000);
  expect(get()).toMatchObject({ calls: {}, note: null });
});

it("страницу перезагрузили: своё приглашение на реванш не потерялось", () => {
  say({ t: "welcome", ...LOBBY, challenges: [call("c1", ANNA, "g1")], game: null });
  expect(get().calls.boris).toMatchObject({ id: "c1", state: "waiting" });
});

it("вызвал, отменил и сразу вызвал снова: запоздавшая отмена новый вызов не трогает", async () => {
  say({ t: "welcome", ...LOBBY, game: null });
  void lobby.challenge(BORIS, TEN);
  await wait(0);
  void lobby.cancel("boris");
  await wait(0);
  void lobby.challenge(BORIS, TEN);
  await wait(0);
  list(call("c1"));
  await net.sent[0].ok();
  await wait(100);
  list(call("c2"));
  await net.sent[1].ok();
  await wait(5000);
  expect(sent().map(({ t }) => t)).toEqual(["challenge", "challenge"]);
  expect(get().calls.boris).toMatchObject({ id: "c2", state: "waiting" });
  // Друг отказался: вечного «Ждём ответа» не бывает.
  say({ t: "declined", challenge: "c2", by: BORIS });
  expect(get().calls).toEqual({});
});

it("вызвал и передумал раньше, чем ответил сервер: вызов всё равно отменяется", async () => {
  say({ t: "welcome", ...LOBBY, game: null });
  void lobby.challenge(BORIS, TEN);
  await wait(0);
  void lobby.cancel("boris");
  await wait(200);
  list(call("c1"));
  await net.sent[0].ok();
  await wait(100);
  expect(sent().at(-1)).toEqual({ t: "decline", challenge: "c1" });
  expect(get().calls).toEqual({});
});

it("вызов приняли сразу с двух устройств: партия началась, и ошибка о вызове ни к чему", async () => {
  say({ t: "welcome", ...LOBBY, challenges: [call("c1", BORIS)], game: null });
  void lobby.accept(call("c1", BORIS));
  await wait(0);
  say({ t: "game", game: game("g1") });
  await net.sent[0].fail("gone");
  expect(get()).toMatchObject({ starting: null, playing: { id: "g1" }, note: null });
});

it("вызвавшего нет на сайте: «Принять» запоминается, вызов ждёт его, а доску раньше времени не обещаем", async () => {
  const away = { ...LOBBY, friends: [{ ...FRIEND, online: false }] };
  const mark = (await import("@/lib/friends/account")).useFriendsMark;
  say({ t: "welcome", ...away, challenges: [call("c1", BORIS)], game: null });
  expect(mark.getState().waiting).toBe(1);
  void lobby.accept(call("c1", BORIS), true);
  await wait(0);
  expect(get()).toMatchObject({ starting: null, challenges: [{ id: "c1", accepted: true }] });
  expect(mark.getState().waiting, "ответ уже дан").toBe(0);
  say({ t: "lobby", ...away, challenges: [{ ...call("c1", BORIS), accepted: true }] });
  await net.sent[0].ok();
  expect(get().note).toMatchObject({ text: "Вызов принят. Партия начнётся, когда Борис вернётся на сайт", bad: false });

  say({ t: "game", game: game("g1") });
  expect(get()).toMatchObject({ playing: { id: "g1" }, challenges: [], note: null });
});

it("вызвавший ушёл, пока палец шёл к «Принять»: вызов остаётся принятым, «Открываем доску» не висит", async () => {
  say({ t: "welcome", ...LOBBY, challenges: [call("c1", BORIS)], game: null });
  void lobby.accept(call("c1", BORIS));
  await wait(0);
  expect(get().starting).toEqual(BORIS);
  list({ ...call("c1", BORIS), accepted: true });
  await net.sent[0].ok();
  expect(get()).toMatchObject({ starting: null, note: null, challenges: [{ accepted: true }] });
});

it("мой вызов приняли, пока меня не было: вернулся — узнал, и только один раз", async () => {
  const mine = { ...call("c1"), accepted: true };
  say({ t: "welcome", ...LOBBY, challenges: [mine], game: null });
  expect(get().note?.text).toBe("Вызов принят. Партия начнётся, когда Борис вернётся на сайт");
  lobby.useLobby.setState({ note: null });
  list(mine);
  expect(get().note).toBeNull();
});
