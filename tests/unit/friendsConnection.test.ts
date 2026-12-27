import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ServerMessage } from "@/lib/friends/protocol";

/** Сокет без сети: проверка сама решает, когда он открылся, что пришло и чем кончилось. */
class Socket {
  static CONNECTING = 0;
  static OPEN = 1;
  static all: Socket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen?: (() => void) | null;
  onmessage?: ((event: { data: string }) => void) | null;
  onclose?: ((event: { code: number }) => void) | null;
  constructor() {
    Socket.all.push(this);
  }
  send(text: string) {
    this.sent.push(text);
  }
  close() {
    this.readyState = 3;
  }
  say(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  /** Открылся, и сервер узнал игрока. */
  async greet() {
    this.readyState = 1;
    this.onopen?.();
    const { id } = JSON.parse(this.sent[0]) as { id: number };
    this.say({ t: "welcome", game: null });
    this.say({ t: "ok", id });
    await vi.advanceTimersByTimeAsync(0);
  }
  die(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

let connection: typeof import("@/lib/friends/connection");
let page: { visibilityState: string; wake?: () => void };
let got: ServerMessage["t"][];
const last = () => Socket.all.at(-1)!;
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Страница замерла: время снаружи прошло, а её таймеры и performance.now() стояли. */
const sleep = (ms: number) => vi.setSystemTime(Date.now() + ms);
const status = () => connection.useConnection.getState().status;
const look = (state: "visible" | "hidden") => {
  page.visibilityState = state;
  page.wake!();
};

beforeEach(async () => {
  vi.useFakeTimers();
  Socket.all = [];
  got = [];
  page = { visibilityState: "visible" };
  vi.stubGlobal("localStorage", { getItem: () => "token", setItem: () => undefined, removeItem: () => undefined });
  vi.stubGlobal("document", Object.assign(page, { addEventListener: (_: string, wake: () => void) => (page.wake = wake), removeEventListener: () => undefined }));
  vi.stubGlobal("addEventListener", () => undefined);
  vi.stubGlobal("removeEventListener", () => undefined);
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("FRIENDS_URL", "ws://test/");
  vi.resetModules();
  connection = await import("@/lib/friends/connection");
  connection.listen(({ t }) => got.push(t));
  connection.keepConnected();
  await last().greet();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("телефон полежал в кармане: часы и партия приходят заново, а друг обрыва не видит", async () => {
  const [old] = Socket.all;
  look("hidden");
  sleep(20_000);
  look("visible");
  expect(Socket.all, "соединение живо, но что в нём накопилось, неизвестно").toHaveLength(2);
  // Сообщения из прежнего соединения опоздали: их время уже неверно.
  old.say({ t: "moved" });
  expect(got).toEqual(["welcome"]);
  expect(old.readyState, "пока сервер не узнал новое, прежнее держим").toBe(1);
  await last().greet();
  expect(old.readyState).toBe(3);
  expect(got).toEqual(["welcome", "welcome"]);
  expect(status()).toBe("online");
});

it("на миг заглянул в другую вкладку: соединение прежнее", async () => {
  look("hidden");
  await wait(1000);
  look("visible");
  expect(Socket.all).toHaveLength(1);
  expect(last().sent.at(-1)).toBe("ping");
});

it("вернулся, а сети нет: прежнее соединение закрыто, пробуем снова", async () => {
  const [old] = Socket.all;
  look("hidden");
  sleep(20_000);
  look("visible");
  last().die();
  await wait(0);
  expect(old.readyState).toBe(3);
  expect(status()).toBe("lost");
  await wait(300);
  await last().greet();
  expect(status()).toBe("online");
});

it("вкладок слишком много: лишняя ждёт, пока на неё посмотрят, а не вытесняет другие", async () => {
  look("hidden");
  last().die(4003);
  await wait(120_000);
  expect(Socket.all).toHaveLength(1);
  look("visible");
  await last().greet();
  expect(Socket.all).toHaveLength(2);
  expect(status()).toBe("online");
});

/** Столько сообщений, что соединение пора менять. */
const crowd = (socket: Socket, count = 7) => {
  for (let i = 0; i < count; i++) socket.say({ t: "moved" });
};

it("соединение меняется на новое заранее, и ни одно сообщение не теряется", async () => {
  const [old] = Socket.all;
  crowd(old);
  expect(Socket.all).toHaveLength(2);
  got.length = 0;
  old.say({ t: "moved" });
  expect(got, "пока новое не готово, работает прежнее").toEqual(["moved"]);
  const next = last();
  next.readyState = 1;
  next.onopen!();
  expect(JSON.parse(next.sent[0])).toMatchObject({ t: "hello", token: "token" });
  next.say({ t: "welcome", game: { id: "1" } });
  expect(got, "для сайта это свежие списки и партия, а не новый вход").toEqual(["moved", "lobby", "game"]);
  expect(old.readyState).toBe(3);
  next.say({ t: "moved" });
  expect(got.at(-1)).toBe("moved");
  expect(status()).toBe("online");
  expect(Socket.all, "новое только началось").toHaveLength(2);
});

it("ответ на вопрос, заданный до смены соединения, приходит по прежнему", async () => {
  const [old] = Socket.all;
  crowd(old);
  const asked = connection.send({ t: "resign", game: "1" });
  const { id } = JSON.parse(old.sent.at(-1)!) as { id: number };
  const next = last();
  next.readyState = 1;
  next.onopen!();
  next.say({ t: "welcome", game: null });
  expect(old.readyState, "ждём ответа").toBe(1);
  old.say({ t: "ok", id });
  await asked;
  expect(old.readyState).toBe(3);
});

it("ход вернулся от сервера, а короткое «ok» пропало: ход всё равно принят", async () => {
  const asked = connection.send({ t: "move", game: "1", ply: 4, uci: "f1b5", spent: 0 });
  last().say({ t: "moved", game: "1", ply: 4, uci: "f1b5" });
  await asked;
  await wait(5000);
  expect(Socket.all).toHaveLength(1);
});

it("ответ остался в прежнем соединении: новое из-за этого не меняется, а спросивший узнаёт сразу", async () => {
  const [old] = Socket.all;
  crowd(old);
  const asked = connection.send({ t: "resign", game: "1" }).catch((error: { code: string }) => error.code);
  await last().greet();
  await wait(1500);
  expect(await asked).toBe("network");
  expect(Socket.all).toHaveLength(2);
  expect(connection.quietFor()).toBe(0);
});

it("новое соединение не открылось — остаётся прежнее, а попытка повторится позже", async () => {
  const [old] = Socket.all;
  crowd(old);
  last().die();
  expect(status()).toBe("online");
  old.say({ t: "moved" });
  expect(got.at(-1)).toBe("moved");
  expect(Socket.all).toHaveLength(2);
  crowd(old, 8);
  expect(Socket.all).toHaveLength(3);
});

/** Ответ на новое соединение, которое сайт поднял рядом. */
const rescue = (game: object | null = null) => {
  const next = last();
  next.readyState = 1;
  next.onopen!();
  next.say({ t: "welcome", game });
  return next;
};
const hello = (socket: Socket) => JSON.parse(socket.sent[0]) as { gap?: object; shown?: boolean };

it("соединение замерло: рядом поднимается новое, и обрыва никто не видит", async () => {
  const [old] = Socket.all;
  const asked = connection.send({ t: "resign", game: "1" }).catch((error: { code: string }) => error.code);
  await wait(1500);
  expect(Socket.all, "ответа нет — новое уже открывается").toHaveLength(2);
  expect([status(), old.readyState]).toEqual(["online", 1]);
  got.length = 0;
  rescue();
  expect(got, "всё, что было в пути, пропало: сайт входит заново").toEqual(["welcome"]);
  expect(await asked).toBe("network");
  expect([status(), old.readyState]).toEqual(["online", 3]);
  await wait(10_000);
  expect(Socket.all, "прежние проверки новое не трогают").toHaveLength(2);
});

it("новое тоже молчит: связи нет, и сайт говорит об этом, а потом поднимается сам", async () => {
  connection.send({ t: "resign", game: "1" }).catch(() => undefined);
  await wait(1500 + 2000);
  expect(status()).toBe("lost");
  // Время без связи считается с первого вопроса без ответа.
  expect(connection.quietFor()).toBe(3500);
  await expect(connection.send({ t: "resign", game: "1" })).rejects.toMatchObject({ code: "network" });
  last().die();
  await wait(300);
  expect(Socket.all).toHaveLength(3);
  await last().greet();
  expect(status()).toBe("online");
  expect(connection.quietFor()).toBe(0);
});

it("соединение только медленное: ответ пришёл, и ничего не случилось", async () => {
  const [old] = Socket.all;
  const asked = connection.send({ t: "resign", game: "1" });
  const { id } = JSON.parse(old.sent.at(-1)!) as { id: number };
  await wait(1600);
  old.say({ t: "ok", id });
  await asked;
  expect(connection.quietFor()).toBe(0);
  await wait(5000);
  expect(status()).toBe("online");
  got.length = 0;
  rescue({ id: "1" });
  expect(got).toEqual(["lobby", "game"]);
});

it("после обрыва сайт говорит серверу, что видел и сколько был без связи", async () => {
  connection.watchGame(() => ({ game: "g1", ply: 5 }));
  expect(hello(last())).toMatchObject({ shown: true });
  last().die();
  await wait(300);
  last().readyState = 1;
  await wait(700);
  last().onopen!();
  expect(hello(last())).toMatchObject({ gap: { game: "g1", ply: 5, ms: 1000 } });
});

it("сайт был свёрнут, а не без связи: время ему не возвращается", async () => {
  connection.watchGame(() => ({ game: "g1", ply: 5 }));
  look("hidden");
  expect(JSON.parse(last().sent.at(-1)!)).toMatchObject({ t: "shown", yes: false });
  sleep(20_000);
  look("visible");
  last().readyState = 1;
  last().onopen!();
  expect(hello(last())).toMatchObject({ shown: true });
  expect(hello(last()).gap).toBeUndefined();
});

it("сеть замораживает соединения: сайт запоминает, сколько она пропускает, и дальше меняет их заранее", async () => {
  connection.watchGame(() => ({ game: "g1", ply: 5 }));
  // Привет, ok и один ход прошли, а ответа на следующий вопрос уже нет.
  last().say({ t: "moved" });
  connection.send({ t: "resign", game: "1" }).catch(() => undefined);
  await wait(1500);
  const second = rescue({ id: "g1" });
  second.say({ t: "ok", id: -1 });
  expect(Socket.all).toHaveLength(2);
  second.say({ t: "moved" });
  expect(Socket.all, "одно сообщение — и новое соединение уже готовится").toHaveLength(3);
  got.length = 0;
  const third = rescue({ id: "g1" });
  expect(got).toEqual(["lobby", "game"]);
  third.say({ t: "ok", id: -1 });
  // Пока друг думает, соединение проверяется и тоже меняется.
  await wait(8000);
  expect(third.sent.at(-1)).toBe("ping");
  third.onmessage!({ data: "pong" });
  expect(Socket.all).toHaveLength(4);
});

it("сервер молчит уже на входе: сайт пробует снова, а не ждёт без конца", async () => {
  last().die();
  await wait(300);
  const next = last();
  next.readyState = 1;
  next.onopen!();
  await wait(4000);
  expect(next.readyState).toBe(3);
  await wait(1000);
  await last().greet();
  expect(status()).toBe("online");
});
