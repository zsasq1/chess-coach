import { create } from "zustand";
import { hasAccount, readToken, writeToken } from "./account";
import { PING, PONG, PROTOCOL, TOO_MANY_DEVICES, type ClientMessage, type ErrorCode, type Gap, type ServerMessage } from "./protocol";

/**
 * Одно соединение с сервером игр на весь сайт. Оно есть, только если на этом устройстве выбран ник.
 * Обрыв незаметен: соединение поднимается само, а сервер присылает всё состояние заново (welcome).
 */
const REPLY_MS = 8000;
/** Ответ обычно приходит за доли секунды. Дольше этого — поднимаем рядом новое соединение. */
const SLOW_MS = 1500;
const PONG_MS = 2500;
/** Вход дольше обычного ответа: сервер мог спать. */
const HELLO_MS = 4000;
/** И новое не помогло — значит, связи нет. */
const RESCUE_MS = 2000;
/** Проверка связи: ход или вызов друга мог не дойти. */
const PING_EVERY_MS = 8000;
const RETRY_MS = [300, 1000, 2000, 4000, 8000];
const HIDDEN_RETRY_MS = 15_000;
/** Страницу не видели дольше этого — партию и часы берём у сервера заново. */
const NAP_MS = 3000;
/**
 * Часть российских операторов молча замораживает соединение с Cloudflare примерно после 16 КБ или 25 пакетов.
 * Новое соединение снова работает, поэтому меняем его заранее. Около 5 КБ и 6 пакетов съедает само подключение.
 */
const FRESH_AFTER = { bytes: 4000, messages: 8 };
/** Первые два сообщения — ответ на вход. Менять соединение раньше третьего бессмысленно. */
const GREETING = 2;
/** Где соединение замирало в этой сети. Помним полдня: иначе каждый новый заход начинался бы с обрыва. */
const ROOM = { key: "friends-room", ms: 12 * 60 * 60_000 };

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

type Waiting = { message: ClientMessage; resolve: (message: ServerMessage) => void; reject: (error: FriendsError) => void; timer: ReturnType<typeof setTimeout> };
const waiting = new Map<number, Waiting>();
let socket: WebSocket | null = null;
/** Соединение на смену: прежнее работает, пока это не готово. */
let spare: WebSocket | null = null;
/** Сколько пришло через нынешнее соединение. */
let carried = { bytes: 0, messages: 0 };
let room: typeof FRESH_AFTER | null = null;
/** С какого мига сервер молчит, по Date.now(): тогда ушло первое, на что он не ответил. null — всё в порядке. */
let quiet: number | null = null;
let despair: ReturnType<typeof setTimeout> | undefined;
let lastId = 0;
let failures = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
let beat: ReturnType<typeof setInterval> | undefined;
let pong: ReturnType<typeof setTimeout> | undefined;

type Seen = Omit<Gap, "ms">;
let seen: () => Seen | null = () => null;
/** Партия, которая идёт сейчас, и сколько ходов в ней видно. После обрыва сервер по этому считает, сколько времени вернуть. */
export function watchGame(look: () => Seen | null): void {
  seen = look;
}
/** Сколько связи уже нет, мс. */
export const quietFor = (): number => (quiet === null ? 0 : Math.max(0, Date.now() - quiet));

function hello(token: string, napped = false): ClientMessage {
  const game = napped ? null : seen();
  return { t: "hello", v: PROTOCOL, token, shown: document.visibilityState === "visible", ...(game && { gap: { ...game, ms: quietFor() } }) };
}

function limits(): typeof FRESH_AFTER {
  if (room) return room;
  try {
    const kept = JSON.parse(localStorage.getItem(ROOM.key) ?? "null") as (typeof FRESH_AFTER & { at: number }) | null;
    if (kept && Date.now() - kept.at < ROOM.ms) return (room = { bytes: kept.bytes, messages: kept.messages });
  } catch {}
  return (room = FRESH_AFTER);
}
/** Прежнее соединение замерло, а новое сразу заработало: дело в самом соединении. Следующее меняем вдвое раньше. */
function tighten(): void {
  const { bytes, messages } = limits();
  room = { bytes: Math.min(bytes, Math.round(carried.bytes / 2)), messages: Math.max(GREETING, Math.min(messages, Math.floor(carried.messages / 2))) };
  try {
    localStorage.setItem(ROOM.key, JSON.stringify({ ...room, at: Date.now() }));
  } catch {}
}

/** Спрашивает сервер, слышит ли он: после сна телефон об обрыве не узнаёт. */
export function ping(patience = PONG_MS): void {
  if (socket?.readyState !== WebSocket.OPEN) return;
  socket.send(PING);
  const sent = Date.now();
  clearTimeout(pong);
  pong = setTimeout(suspect, patience, sent);
}
function keepPinging(): void {
  clearInterval(beat);
  beat = setInterval(ping, PING_EVERY_MS);
}

/** Сервер молчит. Поднимаем рядом новое соединение, а прежнее пока держим: вдруг оно просто медленное. */
function suspect(since: number): void {
  if (spare && quiet !== null) return;
  // Молчит уже новое соединение: пробуем с начала.
  if (quiet !== null || useConnection.getState().status !== "online") return drop();
  quiet = since;
  refresh();
  despair = setTimeout(() => {
    if (!spare) return drop();
    useConnection.setState({ status: "lost" });
    giveUp();
  }, RESCUE_MS);
}
/** Сервер отозвался. */
function relax(): void {
  quiet = null;
  clearTimeout(despair);
}

const mute = (one: WebSocket): void => {
  one.onopen = one.onmessage = one.onclose = one.onerror = null;
};

/** Кто ждал ответа, узнаёт, что его не будет. */
function giveUp(): void {
  for (const { reject, timer } of waiting.values()) {
    clearTimeout(timer);
    reject(new FriendsError("network", NO_NETWORK));
  }
  waiting.clear();
}

function release(): void {
  clearInterval(beat);
  clearTimeout(pong);
  clearTimeout(despair);
  for (const one of [socket, spare]) {
    if (!one) continue;
    mute(one);
    one.close();
  }
  socket = spare = null;
  giveUp();
}

function drop(): void {
  quiet ??= Date.now();
  release();
  if (!hasAccount()) return useConnection.setState({ status: "off" });
  useConnection.setState({ status: "lost" });
  clearTimeout(retry);
  // Вкладка в фоне тоже возвращается, но без спешки: друг может позвать, пока открыта другая.
  const pause = document.visibilityState === "visible" ? RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)] : HIDDEN_RETRY_MS;
  retry = setTimeout(connect, pause);
}

/** Ход пришёл обратно — это и есть ответ на него. Короткое «ok» следом могло и пропасть. */
function confirm({ game, ply, uci }: Extract<ServerMessage, { t: "moved" }>): void {
  for (const [id, { message, resolve, timer }] of waiting) {
    if (message.t !== "move" || message.game !== game || message.ply !== ply || message.uci !== uci) continue;
    clearTimeout(timer);
    waiting.delete(id);
    resolve({ t: "ok", id });
  }
}

/** Ответ тому, кто спросил. false — это сообщение для всех. */
function reply(message: ServerMessage): boolean {
  if (message.t === "moved") confirm(message);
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
  if (quiet !== null) {
    relax();
    // Соединение было только медленным. Новому входу нужен welcome, он ниже.
    if (useConnection.getState().status === "lost" && carried.messages) useConnection.setState({ status: "online" });
  }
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
  if (carried.messages <= GREETING) return;
  // Без партии соединение молчит часами: из-за одних проверок связи так часто его не меняем.
  const { bytes, messages } = data === PONG && !seen() ? FRESH_AFTER : limits();
  if (carried.messages > messages || (data !== PONG && carried.bytes > bytes)) refresh();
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
    mute(next);
    next.close();
    // Молчат оба: связи нет.
    if (quiet !== null) return drop();
    // Прежнее пока живо: попробуем ещё раз после новых сообщений.
    carried = { bytes: 0, messages: 0 };
  };
  const slow = setTimeout(stop, REPLY_MS);
  next.onopen = () => next.send(JSON.stringify({ ...hello(token), id: ++lastId }));
  next.onclose = next.onerror = stop;
  next.onmessage = ({ data }) => {
    const message = JSON.parse(data as string) as ServerMessage;
    if (message.t !== "welcome") return stop();
    clearTimeout(slow);
    spare = null;
    adopt(next);
    const rescued = quiet !== null;
    if (rescued) tighten();
    carried = { bytes: data.length, messages: 1 };
    if (rescued) {
      relax();
      failures = 0;
      mute(old);
      old.close();
      useConnection.setState({ status: "online", problem: null });
      giveUp();
      // Ход, на который не ответили, уйдёт по новому соединению сам.
      return tell(message);
    }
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
  clearTimeout(pong);
  keepPinging();
  next.onmessage = ({ data }) => receive(data as string);
  next.onerror = gone;
  next.onclose = ({ code }) => {
    gone();
    // Открыто слишком много вкладок. Эта вернётся, когда на неё посмотрят: иначе они вытесняли бы друг друга без конца.
    if (code === TOO_MANY_DEVICES) clearTimeout(retry);
  };
}

function ask(message: ClientMessage, patience = SLOW_MS): Promise<ServerMessage> {
  return new Promise((resolve, reject) => {
    // Без связи соединение может числиться открытым, но спрашивать через него бесполезно.
    const deaf = quiet !== null && patience === SLOW_MS && useConnection.getState().status === "lost";
    if (deaf || socket?.readyState !== WebSocket.OPEN) return reject(new FriendsError("network", NO_NETWORK));
    const id = ++lastId;
    const late = () => {
      waiting.delete(id);
      reject(new FriendsError("network", NO_NETWORK));
    };
    const [sent, through] = [Date.now(), socket];
    waiting.set(id, {
      message, resolve, reject,
      timer: setTimeout(() => {
        // Соединение уже сменилось, а ответ остался в прежнем: ждать его незачем.
        if (socket !== through) return late();
        suspect(sent);
        const asked = waiting.get(id);
        if (asked) asked.timer = setTimeout(late, REPLY_MS - patience);
      }, patience),
    });
    socket.send(JSON.stringify({ ...message, id }));
  });
}

/** Открывает соединение и представляется. */
function open(first: () => ClientMessage): Promise<void> {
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
      ask(first(), HELLO_MS).then(() => resolve(), (error: FriendsError) => {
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
export function connect(napped = false): Promise<void> | undefined {
  const token = readToken();
  if (!token || (socket && socket.readyState <= WebSocket.OPEN)) return;
  return open(() => hello(token, napped)).catch(() => undefined);
}

/**
 * Меняет соединение на новое. Пока телефон спал, часы страницы могли стоять, а ходы друга — копиться в пути:
 * сколько времени осталось на самом деле, скажет только welcome.
 */
function renew(): void {
  const old = socket;
  socket = null;
  if (old) mute(old);
  // Сайт был свёрнут, а не без связи: его часы шли.
  quiet = null;
  // Прежнее закрываем последним: иначе друг на миг увидел бы обрыв.
  void connect(true)?.finally(() => old?.close());
}
export const register = (name: string): Promise<void> => open(() => ({ t: "register", v: PROTOCOL, name }));
export const login = (code: string): Promise<void> => open(() => ({ t: "login", v: PROTOCOL, code }));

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
  /** Свёрнутый сайт отзывается редко: пусть сервер не считает это обрывом. */
  const show = (yes: boolean) => {
    for (const one of [socket, spare]) if (one?.readyState === WebSocket.OPEN) one.send(JSON.stringify({ t: "shown", yes, id: ++lastId }));
  };
  const wake = () => {
    if (document.visibilityState !== "visible") {
      if (hiddenAt === null) show(false);
      hiddenAt ??= Date.now();
      return;
    }
    const napped = hiddenAt !== null && Date.now() - hiddenAt > NAP_MS;
    if (hiddenAt !== null && !napped) show(true);
    hiddenAt = null;
    failures = 0;
    if (napped && hasAccount()) renew();
    else if (socket?.readyState === WebSocket.OPEN) ping(2000);
    else connect();
  };
  const offline = () => ping(1000);
  wake();
  document.addEventListener("visibilitychange", wake);
  addEventListener("online", wake);
  addEventListener("pageshow", wake);
  addEventListener("offline", offline);
  return () => {
    document.removeEventListener("visibilitychange", wake);
    removeEventListener("online", wake);
    removeEventListener("pageshow", wake);
    removeEventListener("offline", offline);
  };
}
