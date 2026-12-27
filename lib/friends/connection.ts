import { create } from "zustand";
import { hasAccount, readToken, writeToken } from "./account";
import { PING, PONG, PROTOCOL, TOO_MANY_DEVICES, type ClientMessage, type ErrorCode, type ServerMessage } from "./protocol";

/**
 * Одно соединение с сервером игр на весь сайт. Оно есть, только если на этом устройстве выбран ник.
 * Обрыв незаметен: соединение поднимается само, а сервер присылает всё состояние заново (welcome).
 */
const REPLY_MS = 8000;
/** Ответ обычно приходит за доли секунды. Дольше этого — проверяем, жива ли связь. */
const SLOW_MS = 2500;
const PING_EVERY_MS = 15_000;
const PONG_MS = 4000;
const RETRY_MS = [300, 1000, 2000, 4000, 8000];
const HIDDEN_RETRY_MS = 15_000;
/** Страницу не видели дольше этого — партию и часы берём у сервера заново. */
const NAP_MS = 3000;
/**
 * Часть российских операторов молча замораживает соединение с Cloudflare примерно после 16 КБ или 25 пакетов.
 * Новое соединение снова работает, поэтому меняем его заранее. Около 5 КБ и 6 пакетов съедает само подключение.
 */
const FRESH_AFTER = { bytes: 6000, messages: 12 };

export type Status =
  /** Ника на этом устройстве ещё нет. */
  | "off"
  | "connecting"
  | "online"
  /** Связь пропала, пробуем снова. */
  | "lost";
/** problem — почему сервер не пускает, хотя связь есть: например, сайт устарел. */
export const useConnection = create<{ status: Status; problem: string | null }>(() => ({ status: "off", problem: null }));
export { hasAccount };

export class FriendsError extends Error {
  constructor(public code: ErrorCode | "network", message: string) {
    super(message);
  }
}
export const NO_NETWORK = "Нет связи с сервером. Проверь интернет";

/** Тесты подставляют свой сервер через window.FRIENDS_URL. */
const address = () => (globalThis as { FRIENDS_URL?: string }).FRIENDS_URL ?? process.env.NEXT_PUBLIC_FRIENDS_URL ?? "";

type Listener = (message: ServerMessage) => void;
const listeners = new Set<Listener>();
/** Все сообщения сервера, кроме ok, error и code: их получает тот, кто спросил. */
export function listen(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

type Waiting = { resolve: (message: ServerMessage) => void; reject: (error: FriendsError) => void; timer: ReturnType<typeof setTimeout> };
const waiting = new Map<number, Waiting>();
let socket: WebSocket | null = null;
/** Соединение на смену: прежнее работает, пока это не готово. */
let spare: WebSocket | null = null;
/** Сколько пришло через нынешнее соединение. */
let carried = { bytes: 0, messages: 0 };
let lastId = 0;
let failures = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
let beat: ReturnType<typeof setInterval> | undefined;
let pong: ReturnType<typeof setTimeout> | undefined;

/** Без ответа сервера соединение считается мёртвым: после сна телефон об обрыве не узнаёт. */
function ping(patience = PONG_MS): void {
  if (socket?.readyState !== WebSocket.OPEN) return;
  socket.send(PING);
  clearTimeout(pong);
  pong = setTimeout(drop, patience);
}

const mute = (one: WebSocket): void => {
  one.onopen = one.onmessage = one.onclose = one.onerror = null;
};

/** Закрывает соединение. Кто ждал ответа, узнаёт сразу. */
function release(): void {
  clearInterval(beat);
  clearTimeout(pong);
  for (const one of [socket, spare]) {
    if (!one) continue;
    mute(one);
    one.close();
  }
  socket = spare = null;
  for (const { reject, timer } of waiting.values()) {
    clearTimeout(timer);
    reject(new FriendsError("network", NO_NETWORK));
  }
  waiting.clear();
}

function drop(): void {
  release();
  if (!hasAccount()) return useConnection.setState({ status: "off" });
  useConnection.setState({ status: "lost" });
  clearTimeout(retry);
  // Вкладка в фоне тоже возвращается, но без спешки: друг может позвать, пока открыта другая.
  const pause = document.visibilityState === "visible" ? RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)] : HIDDEN_RETRY_MS;
  retry = setTimeout(connect, pause);
}

/** Ответ тому, кто спросил. false — это сообщение для всех. */
function reply(message: ServerMessage): boolean {
  if (message.t !== "ok" && message.t !== "error" && message.t !== "code") return false;
  const asked = message.id === null ? undefined : waiting.get(message.id);
  if (!asked) return true;
  waiting.delete(message.id!);
  clearTimeout(asked.timer);
  if (message.t === "error") asked.reject(new FriendsError(message.code, message.text));
  else asked.resolve(message);
  return true;
}
const tell = (message: ServerMessage): void => listeners.forEach((listener) => listener(message));

function receive(data: string): void {
  clearTimeout(pong);
  carried.bytes += data.length;
  carried.messages++;
  if (data !== PONG) {
    const message = JSON.parse(data) as ServerMessage;
    if (message.t === "welcome") {
      failures = 0;
      if (message.token) writeToken(message.token);
      useConnection.setState({ status: "online", problem: null });
    }
    if (!reply(message)) tell(message);
  }
  if ((carried.bytes > FRESH_AFTER.bytes || carried.messages > FRESH_AFTER.messages) && !waiting.size) refresh();
}

/** Меняет соединение на новое так, что ни сайт, ни друг этого не замечают. */
function refresh(): void {
  const token = readToken();
  const old = socket;
  if (spare || !token || !old) return;
  const next = (spare = new WebSocket(address()));
  const stop = () => {
    clearTimeout(slow);
    if (spare === next) spare = null;
    // Прежнее пока живо: попробуем ещё раз после новых сообщений.
    carried = { bytes: 0, messages: 0 };
    mute(next);
    next.close();
  };
  const slow = setTimeout(stop, REPLY_MS);
  next.onopen = () => next.send(JSON.stringify({ t: "hello", v: PROTOCOL, token, id: ++lastId }));
  next.onclose = next.onerror = stop;
  next.onmessage = ({ data }) => {
    const message = JSON.parse(data as string) as ServerMessage;
    if (message.t !== "welcome") return stop();
    clearTimeout(slow);
    spare = null;
    adopt(next);
    carried = { bytes: data.length, messages: 1 };
    // Прежнему осталось договорить: ответы на то, что спросили через него.
    mute(old);
    old.onmessage = ({ data: rest }) => {
      if (rest === PONG) return;
      const late = JSON.parse(rest as string) as ServerMessage;
      if (!reply(late) && late.t === "archive") tell(late);
      if (!waiting.size) old.close();
    };
    if (waiting.size) setTimeout(() => old.close(), REPLY_MS);
    else old.close();
    // Связь не прерывалась, поэтому это не новый вход, а просто свежие списки и партия.
    const { me, friends, requests, sent, challenges, game } = message;
    tell({ t: "lobby", me, friends, requests, sent, challenges });
    if (game) tell({ t: "game", game });
  };
}

/** Теперь сайт говорит через это соединение. */
function adopt(next: WebSocket, gone: () => void = () => socket === next && drop()): void {
  socket = next;
  clearInterval(beat);
  clearTimeout(pong);
  beat = setInterval(ping, PING_EVERY_MS);
  next.onmessage = ({ data }) => receive(data as string);
  next.onerror = gone;
  next.onclose = ({ code }) => {
    gone();
    // Открыто слишком много вкладок. Эта вернётся, когда на неё посмотрят: иначе они вытесняли бы друг друга без конца.
    if (code === TOO_MANY_DEVICES) clearTimeout(retry);
  };
}

function ask(message: ClientMessage): Promise<ServerMessage> {
  return new Promise((resolve, reject) => {
    if (socket?.readyState !== WebSocket.OPEN) return reject(new FriendsError("network", NO_NETWORK));
    const id = ++lastId;
    const late = () => {
      waiting.delete(id);
      reject(new FriendsError("network", NO_NETWORK));
    };
    waiting.set(id, {
      resolve, reject,
      timer: setTimeout(() => {
        // Молчит — скорее всего, связи уже нет.
        ping(SLOW_MS);
        const asked = waiting.get(id);
        if (asked) asked.timer = setTimeout(late, REPLY_MS - SLOW_MS);
      }, SLOW_MS),
    });
    socket.send(JSON.stringify({ ...message, id }));
  });
}

/** Открывает соединение и представляется. */
function open(first: ClientMessage): Promise<void> {
  clearTimeout(retry);
  const url = address();
  if (!url) return Promise.reject(new FriendsError("network", "Игра с друзьями на этой версии сайта не настроена"));
  release();
  // Пока связь поднимается заново, «нет связи» не должно мигать на каждой попытке.
  if (useConnection.getState().status !== "lost") useConnection.setState({ status: "connecting" });
  return new Promise((resolve, reject) => {
    const next = new WebSocket(url);
    const slow = setTimeout(() => next.readyState === WebSocket.CONNECTING && lost(), REPLY_MS);
    const lost = () => {
      clearTimeout(slow);
      if (socket === next) drop();
      reject(new FriendsError("network", NO_NETWORK));
    };
    adopt(next, lost);
    carried = { bytes: 0, messages: 0 };
    next.onopen = () => {
      clearTimeout(slow);
      ask(first).then(() => resolve(), (error: FriendsError) => {
        // Сервер такого входа не знает: ник придётся выбрать заново.
        if (error.code === "token") writeToken(null);
        if (socket === next && error.code !== "network") drop();
        // Со старым сайтом повторять бесполезно: нужна новая страница.
        if (error.code === "version") {
          clearTimeout(retry);
          useConnection.setState({ problem: error.message });
        }
        reject(error);
      });
    };
  });
}

/** Подключается, если ник уже выбран. Вызывать можно сколько угодно раз. */
export function connect(): Promise<void> | undefined {
  const token = readToken();
  if (!token || (socket && socket.readyState <= WebSocket.OPEN)) return;
  return open({ t: "hello", v: PROTOCOL, token }).catch(() => undefined);
}

/**
 * Меняет соединение на новое. Пока телефон спал, часы страницы могли стоять, а ходы друга — копиться в пути:
 * сколько времени осталось на самом деле, скажет только welcome.
 */
function renew(): void {
  const old = socket;
  socket = null;
  if (old) mute(old);
  // Прежнее закрываем последним: иначе друг на миг увидел бы обрыв.
  void connect()?.finally(() => old?.close());
}
export const register = (name: string): Promise<void> => open({ t: "register", v: PROTOCOL, name });
export const login = (code: string): Promise<void> => open({ t: "login", v: PROTOCOL, code });

/** Ждёт ответа сервера. Ошибка — FriendsError с готовым текстом для ученика. */
export async function send(message: ClientMessage): Promise<void> {
  await ask(message);
}
/** Код, по которому тот же ник откроется на другом устройстве. */
export async function linkCode(): Promise<{ code: string; until: number }> {
  const reply = await ask({ t: "link" });
  if (reply.t !== "code") throw new FriendsError("bad", "Сервер не прислал код");
  return reply;
}

/** Держит соединение живым, пока страница на виду. Возвращает отмену. */
export function keepConnected(): () => void {
  let hiddenAt: number | null = null;
  const wake = () => {
    if (document.visibilityState !== "visible") {
      hiddenAt ??= Date.now();
      return;
    }
    const napped = hiddenAt !== null && Date.now() - hiddenAt > NAP_MS;
    hiddenAt = null;
    failures = 0;
    if (napped && hasAccount()) renew();
    else if (socket?.readyState === WebSocket.OPEN) ping(2000);
    else connect();
  };
  wake();
  document.addEventListener("visibilitychange", wake);
  addEventListener("online", wake);
  addEventListener("pageshow", wake);
  return () => {
    document.removeEventListener("visibilitychange", wake);
    removeEventListener("online", wake);
    removeEventListener("pageshow", wake);
  };
}
