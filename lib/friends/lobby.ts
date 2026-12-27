import { create } from "zustand";
import { hasAccount, useFriendsMark } from "./account";
import { connect, FriendsError, NO_NETWORK, send, useConnection } from "./connection";
import { nameKey, nameProblem, type Challenge, type ChallengeOptions, type ClientMessage, type Friend, type LiveGame, type Me, type Person, type ServerMessage } from "./protocol";
import { useTable } from "./table";
import { agreedText } from "./words";

const CACHE = "friends-lobby";
/** Соединение обычно поднимается за доли секунды: действие ждёт его, а не ругается сразу. */
const WAIT_ONLINE_MS = 5000;
/** Вызов исчез из списка: сразу следом может прийти начало партии или отказ. */
const VANISH_MS = 700;
/** Партия после «Принять» приходит сразу. Если её всё нет, экран не должен застыть. */
const START_MS = 6000;

type Lists = { me: Me | null; friends: Friend[]; requests: Person[]; sent: Person[]; challenges: Challenge[] };
/** Мой вызов другу и чем он кончился. id даёт сервер, до его ответа null. */
export type Call = ChallengeOptions & { to: Person; id: string | null; state: "waiting" | "declined" | "expired" | "failed"; text: string };
/** Короткое сообщение поверх страницы. */
export type Note = { key: number; text: string; bad: boolean };

type LobbyState = Lists & {
  /** Вызовы по id друга. */
  calls: Record<string, Call>;
  /** Чей вызов сейчас открыт в окне: об итоге скажет само окно. */
  watching: string | null;
  /** Приглашения в друзья, о которых на этом устройстве ещё не говорили. */
  fresh: string[];
  /** Кто ждёт ответа на странице «Друзья», но на экран там ещё не попадал: вызовы и приглашения по id. */
  unseen: string[];
  /** Вызов принят, партия вот-вот начнётся. */
  starting: Person | null;
  /** Партия, которая идёт прямо сейчас. */
  playing: { id: string; rival: Person } | null;
  note: Note | null;
};

const NOTHING: Lists = { me: null, friends: [], requests: [], sent: [], challenges: [] };

/** Друзья с прошлого раза: раздел открывается сразу с ними. Кто сейчас в сети, скажет только сервер. */
function remembered(): Lists {
  if (typeof window === "undefined" || !hasAccount()) return NOTHING;
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE)!) as Lists | null;
    if (!saved?.me) return NOTHING;
    return { ...NOTHING, ...saved, challenges: [], friends: saved.friends.map((friend) => ({ ...friend, online: false, playing: false })) };
  } catch {
    return NOTHING;
  }
}
function remember({ me, friends, requests, sent }: Lists): void {
  try {
    if (me) localStorage.setItem(CACHE, JSON.stringify({ me, friends, requests, sent }));
    else localStorage.removeItem(CACHE);
  } catch {}
}

/** Последнее слово сервера и правки, которые ещё не вошли в его списки. На экране — одно поверх другого. */
let truth = remembered();
type Patch = { apply: (lists: Lists) => Lists; done: boolean };
let patches: Patch[] = [];

export const useLobby = create<LobbyState>(() => ({ ...truth, calls: {}, watching: null, fresh: [], unseen: [], starting: null, playing: null, note: null }));

const same = (id: string) => (person: { id: string }) => person.id === id;
const other = (id: string) => (person: { id: string }) => person.id !== id;
const named = (name: string) => (person: Person) => nameKey(person.name) === nameKey(name);
/** Мои вызовы этому другу. */
const mine = (lists: Lists, to: string) => (challenge: Challenge) => challenge.from.id === lists.me?.id && challenge.to.id === to;
/** О реванше говорит экран партии. Если его уже закрыли, это обычный вызов: иначе его было бы не отменить. */
const onTable = ({ rematchOf }: Challenge): boolean => rematchOf !== null && rematchOf === useTable.getState().game?.id;
export const incoming = ({ me, challenges }: Lists): Challenge[] => challenges.filter(({ to }) => to.id === me?.id);

const omit = <T>(all: Record<string, T>, key: string): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([each]) => each !== key));

let notes = 0;
export const tell = (text: string, bad = false): void => useLobby.setState({ note: { key: ++notes, text, bad } });

function show(): void {
  const lists = patches.reduce((now, { apply }) => apply(now), truth);
  const calls = { ...useLobby.getState().calls };
  for (const challenge of lists.challenges) {
    const { id, to } = challenge;
    if (!mine(lists, to.id)(challenge) || onTable(challenge) || isLocal(id) || calls[to.id]?.id === id) continue;
    calls[to.id] = { ...challenge, state: "waiting", text: "" };
  }
  for (const { id, to, state } of Object.values(calls)) {
    if (state === "waiting" && id && !lists.challenges.some(same(id))) setTimeout(end, VANISH_MS, to.id, id, "expired");
  }
  useLobby.setState({ ...lists, calls });
  useFriendsMark.setState({ waiting: incoming(lists).filter(({ accepted }) => !accepted).length + lists.requests.length });
}

/** Вызов кончился без партии. Если окно закрыто, говорим поверх страницы. */
function end(to: string, id: string | null, state: "declined" | "expired" | "failed", text?: string): void {
  const { calls, watching } = useLobby.getState();
  const call = calls[to];
  if (!call || call.id !== id || call.state !== "waiting") return;
  text ??= state === "declined" ? `${call.to.name} сейчас не играет` : `${call.to.name} не отвечает. Вызов больше не действует`;
  const rest = omit(calls, to);
  useLobby.setState({ calls: watching === to ? { ...calls, [to]: { ...call, state, text } } : rest });
  if (watching !== to) tell(text, state === "failed");
}
/** Окно показали или закрыли. Законченный вызов после этого забываем. */
export function watch(friend: string | null): void {
  const { calls, watching } = useLobby.getState();
  // Прежнее сообщение накрыло бы заголовок окна.
  if (friend) useLobby.setState({ note: null });
  useLobby.setState({ watching: friend, calls: watching && calls[watching]?.state !== "waiting" ? omit(calls, watching) : calls });
}

function play(game: LiveGame | null): void {
  if (!game || game.over) return useLobby.setState({ playing: null });
  const rival = game.white.id === truth.me?.id ? game.black : game.white;
  // Вызов сыграл свою роль, даже если новый список ещё не пришёл.
  const pair = [game.white.id, game.black.id];
  truth = { ...truth, challenges: truth.challenges.filter(({ from, to }) => !(pair.includes(from.id) && pair.includes(to.id))) };
  patches = patches.filter(({ done }) => !done);
  useLobby.setState(({ calls }) => ({ playing: { id: game.id, rival }, starting: null, note: null, calls: omit(calls, rival.id) }));
  show();
}

/** Сюда приходят все сообщения сервера. */
export function receiveLobby(message: ServerMessage): void {
  if (message.t === "welcome" || message.t === "lobby") {
    const { me, friends, requests, sent, challenges } = message;
    const before = truth;
    truth = { me, friends, requests, sent, challenges };
    // Подтверждённые правки уже внутри этого списка.
    patches = patches.filter(({ done }) => !done);
    remember(truth);
    const fresh = requests.filter(({ id }) => !before.requests.some(same(id))).map(({ id }) => id);
    useLobby.setState(({ fresh: old }) => ({ fresh: [...old, ...fresh].filter((id) => requests.some(same(id))) }));
    const joined = friends.find(({ id }) => before.sent.some(same(id)));
    if (joined) tell(`${joined.name} теперь у тебя в друзьях`);
    // Вызов приняли, пока меня не было, а теперь друга нет самого. Если он на месте, следом придёт партия и сменит эти слова.
    const agreed = challenges.find(({ id, from, accepted }) => accepted && from.id === me.id && !before.challenges.some((each) => each.id === id && each.accepted));
    if (agreed) tell(agreedText(agreed.to.name));
    show();
    if (message.t === "welcome") play(message.game);
  } else if (message.t === "game") {
    play(message.game);
  } else if (message.t === "over") {
    if (useLobby.getState().playing?.id === message.game) play(null);
  } else if (message.t === "declined") {
    const call = Object.values(useLobby.getState().calls).find(({ id, to }) => id === message.challenge || (id === null && to.id === message.by.id));
    if (call) end(call.to.id, call.id, "declined");
  }
}

useTable.subscribe((now, before) => {
  if (now.game?.id !== before.game?.id) show();
});

// Сервер больше не узнаёт это устройство: прежние друзья не должны висеть на экране.
useConnection.subscribe(({ status }) => {
  if (status !== "off" || !truth.me) return;
  truth = NOTHING;
  patches = [];
  remember(truth);
  useLobby.setState({ calls: {}, fresh: [], starting: null, playing: null });
  show();
  tell("Это устройство больше не подключено к твоему нику. Войди по коду или выбери новый", true);
});

function online(): Promise<void> {
  if (useConnection.getState().status === "online") return Promise.resolve();
  if (!navigator.onLine) return Promise.reject(new FriendsError("network", NO_NETWORK));
  connect();
  return new Promise((resolve, reject) => {
    // Пока кто-то ждёт, пробуем чаще обычного.
    const again = setInterval(connect, 1000);
    const settle = (finish: () => void) => {
      clearInterval(again);
      clearTimeout(timer);
      stop();
      finish();
    };
    const timer = setTimeout(() => settle(() => reject(new FriendsError("network", NO_NETWORK))), WAIT_ONLINE_MS);
    const stop = useConnection.subscribe(({ status }) => status === "online" && settle(resolve));
  });
}

/** Меняет экран сразу, а сервер спрашивает потом. Отказал — всё возвращается, как было. */
async function act(apply: Patch["apply"], message: ClientMessage | (() => Promise<ClientMessage | null>)): Promise<void> {
  const patch: Patch = { apply, done: false };
  patches.push(patch);
  show();
  try {
    await online();
    const ready = typeof message === "function" ? await message() : message;
    if (ready) {
      await send(ready);
      // Новый список мог ещё не прийти: правка держится до него.
      patch.done = true;
    } else {
      // Просить не о чем, и нового списка не будет.
      patches = patches.filter((each) => each !== patch);
      show();
    }
  } catch (error) {
    patches = patches.filter((each) => each !== patch);
    show();
    throw error;
  }
}
/** Для кнопок, рядом с которыми нет места под ошибку. */
const quietly = (work: Promise<void>): Promise<void> => work.catch((error: Error) => tell(error.message, true));
/** Вызова уже нет, а мы как раз хотели от него избавиться. */
const unlessGone = (work: Promise<void>): Promise<void> =>
  work.catch((error: FriendsError) => {
    if (error.code !== "gone") throw error;
  });

const befriend = (person: Person) => (lists: Lists): Lists => ({
  ...lists,
  requests: lists.requests.filter(other(person.id)),
  friends: lists.friends.some(same(person.id))
    ? lists.friends
    : [...lists.friends, { ...person, online: false, playing: false, seen: Date.now(), score: { won: 0, lost: 0, drawn: 0 } }],
});

/** Зовёт в друзья. Ошибку показывает поле, в которое вводили ник. */
export async function add(name: string): Promise<void> {
  const problem = nameProblem(name);
  if (problem) throw new Error(problem);
  const { me, friends, sent, requests } = useLobby.getState();
  if (me && named(name)(me)) throw new Error("Это твой ник, а нужен ник друга");
  if (friends.some(named(name))) throw new Error("Вы уже друзья");
  if (sent.some(named(name))) throw new Error("Приглашение уже отправлено, ждём ответа");
  // Встречное приглашение сразу делает друзьями.
  const invited = requests.find(named(name));
  await act(
    invited
      ? befriend(invited)
      : (lists) => (lists.friends.some(named(name)) || lists.sent.some(named(name)) ? lists : { ...lists, sent: [...lists.sent, { id: `new:${nameKey(name)}`, name, rating: 0 }] }),
    { t: "add", name },
  );
}
export const answer = (person: Person, yes: boolean): Promise<void> =>
  quietly(act(yes ? befriend(person) : (lists) => ({ ...lists, requests: lists.requests.filter(other(person.id)) }), { t: "answer", person: person.id, yes }));
/** Убирает из друзей или отзывает приглашение. */
export const remove = (person: Person): Promise<void> =>
  quietly(
    act(
      (lists) => ({ ...lists, friends: lists.friends.filter(other(person.id)), sent: lists.sent.filter((each) => !named(person.name)(each)) }),
      // Приглашение только что отправлено: его настоящий id ещё не пришёл.
      async () => {
        const id = isNew(person.id) ? await appears(() => truth.sent.find(named(person.name))?.id) : person.id;
        return id ? { t: "remove", person: id } : null;
      },
    ),
  );
export const rename = (name: string): Promise<void> => act((lists) => ({ ...lists, me: lists.me && { ...lists.me, name } }), { t: "rename", name });

const isLocal = (id: string) => id.startsWith("local:");
const isNew = (id: string) => id.startsWith("new:");
let locals = 0;

/** Настоящий id даёт сервер. Если человек передумал раньше, чем он пришёл, ждём. */
async function appears(find: () => string | undefined): Promise<string | null> {
  for (let left = 30; left && !find(); left--) await new Promise((done) => setTimeout(done, 100));
  return find() ?? null;
}

/** Чем кончится, видно по calls: ошибка попадает туда же. */
export async function challenge({ id: friend, name, rating }: Person, { time, color, rated }: ChallengeOptions): Promise<void> {
  const { me } = useLobby.getState();
  if (!me) return;
  const to = { id: friend, name, rating };
  const options = { time, color, rated };
  const call: Call = { ...options, to, id: null, state: "waiting", text: "" };
  const draft: Challenge = { ...options, id: `local:${++locals}`, from: me, to, at: Date.now(), rematchOf: null };
  useLobby.setState(({ calls }) => ({ calls: { ...calls, [to.id]: call } }));
  await act(
    (lists) => (lists.challenges.some(mine(lists, to.id)) ? lists : { ...lists, challenges: [...lists.challenges, draft] }),
    { t: "challenge", to: to.id, ...options },
  ).catch((error: Error) => end(to.id, null, "failed", error.message));
}
/** Отменяет свой вызов. */
export function cancel(to: string): Promise<void> {
  const { calls } = useLobby.getState();
  let id = calls[to]?.id ?? null;
  useLobby.setState({ calls: omit(calls, to) });
  return quietly(
    unlessGone(
      act(
        (lists) => ({ ...lists, challenges: lists.challenges.filter((each) => (id ? each.id !== id : !mine(lists, to)(each))) }),
        async () => {
          if (id) return { t: "decline", challenge: id };
          const found = await appears(() => truth.challenges.find(mine(truth, to))?.id);
          // Пока ждали, друга вызвали снова: новый вызов сам заменил прежний, и отменять его нельзя.
          if (!found || useLobby.getState().calls[to]) return null;
          return { t: "decline", challenge: (id = found) };
        },
      ),
    ),
  );
}

const without = (id: string) => (lists: Lists): Lists => ({ ...lists, challenges: lists.challenges.filter(other(id)) });
const agree = (id: string) => (lists: Lists): Lists => ({ ...lists, challenges: lists.challenges.map((each) => (each.id === id ? { ...each, accepted: true } : each)) });
/**
 * Партия начнётся, когда сервер её пришлёт. Вызвавшего нет на сайте — вызов остаётся в списке принятым и ждёт его.
 * Не вышло — вызов вернётся в список, а причину покажет плашка. aloud — сказать об ожидании: карточки перед глазами нет.
 */
export async function accept({ id, from }: Challenge, aloud = false): Promise<void> {
  const here = useLobby.getState().friends.find(same(from.id))?.online !== false;
  if (here) useLobby.setState({ starting: from });
  try {
    await act(here ? without(id) : agree(id), { t: "accept", challenge: id });
    // Пока нажимали, вызвавший успел уйти: доска сейчас не откроется.
    if (truth.challenges.some((each) => each.id === id && each.accepted)) {
      useLobby.setState({ starting: null });
      patches = patches.filter(({ done }) => !done);
      show();
      if (aloud) tell(agreedText(from.name));
      return;
    }
    setTimeout(() => useLobby.getState().starting === from && useLobby.setState({ starting: null }), START_MS);
  } catch (error) {
    useLobby.setState({ starting: null });
    if ((error as FriendsError).code === "gone") {
      truth = without(id)(truth);
      show();
    }
    // Вызов приняли и на другом устройстве, партия уже идёт.
    if (!useLobby.getState().playing) tell((error as FriendsError).message, true);
  }
}
export const decline = ({ id }: Challenge): Promise<void> => quietly(unlessGone(act(without(id), { t: "decline", challenge: id })));
