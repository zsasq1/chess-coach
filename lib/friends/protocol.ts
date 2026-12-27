/**
 * Общий язык сайта и сервера игр с друзьями (папка server/). Всё идёт по одному WebSocket, сообщения — JSON.
 * Сервер главный: он проверяет ходы, считает часы и рейтинг. Сайт показывает свой ход сразу, не дожидаясь ответа.
 */
export const PROTOCOL = 1;

export type Color = "w" | "b";
export type Person = { id: string; name: string; rating: number };
/** games — сколько сыграно на рейтинг. */
export type Me = Person & { games: number };
export type Friend = Person & {
  online: boolean;
  /** Сейчас играет с кем-то. */
  playing: boolean;
  /** Когда был на сайте последний раз, мс с 1970 года. */
  seen: number;
  /** Счёт партий с тобой: твои победы, его победы, ничьи. */
  score: { won: number; lost: number; drawn: number };
};

/** Контроль времени в секундах: 15 + 10 — это { base: 900, inc: 10 }. */
export type TimeControl = { base: number; inc: number };
export const TIME_LIMITS = { base: { min: 60, max: 10_800 }, inc: { min: 0, max: 60 } } as const;

/** color — цвет того, кто вызывает. */
export type ChallengeOptions = { time: TimeControl; color: Color | "random"; rated: boolean };
export type Challenge = ChallengeOptions & {
  id: string;
  from: Person;
  to: Person;
  at: number;
  /** Реванш: id прошлой партии. */
  rematchOf: string | null;
  /** Вызов приняли, пока вызвавшего не было на сайте. Партия начнётся сама, когда на связи будут оба. */
  accepted?: boolean;
};

/** time-material — время вышло, но ставить мат сопернику нечем. left — соперник ушёл, и победу забрали. aborted — первый ход не сделан, партия не считается. */
export type EndReason =
  | "mate" | "resign" | "time" | "left"
  | "stalemate" | "repetition" | "material" | "fifty" | "agreed" | "time-material"
  | "aborted";
export type GameOver = {
  /** null — ничья или партия отменена. */
  winner: Color | null;
  reason: EndReason;
  /** Рейтинг до и после. null — партия без рейтинга. */
  ratings: Record<Color, { before: number; after: number }> | null;
  at: number;
};
/** Сколько мс осталось в миг отправки. running — чьи часы идут. null — стоят обе стороны: до второго хода и пока того, чей ход, нет на связи. */
export type Clocks = { w: number; b: number; running: Color | null };

export type LiveGame = {
  id: string;
  /** Рейтинги на начало партии. */
  white: Person;
  black: Person;
  time: TimeControl;
  rated: boolean;
  /** Ходы в записи UCI: "e2e4", "e7e8q". */
  moves: string[];
  clocks: Clocks;
  /** Сколько мс осталось тому, кто ещё не сделал первый ход. Потом партия отменится. null — оба сходили. */
  firstMove: number | null;
  /** Кто предложил ничью и ждёт ответа. */
  draw: Color | null;
  /** Кого нет на связи и сколько мс уже. null — на месте. */
  away: Record<Color, number | null>;
  startedAt: number;
  over: GameOver | null;
};
/** Через столько мс без соперника можно забрать победу. */
export const CLAIM_AFTER_MS = 60_000;
export const FIRST_MOVE_MS = 60_000;

/** Что сайт знал о партии, пока связи не было: ply — сколько ходов он видел, ms — сколько уже без связи. Это время в счёт не идёт. */
export type Gap = { game: string; ply: number; ms: number };

export type ClientMessage =
  /** shown — сайт на экране, а не свёрнут. */
  | { t: "hello"; v: number; token: string; shown?: boolean; gap?: Gap }
  /** Сайт свернули или вернули на экран. */
  | { t: "shown"; yes: boolean }
  | { t: "register"; v: number; name: string }
  /** Вход на втором устройстве по коду с первого. */
  | { t: "login"; v: number; code: string }
  | { t: "link" }
  | { t: "rename"; name: string }
  /** Позвать в друзья по нику. Встречные приглашения сразу делают друзьями. */
  | { t: "add"; name: string }
  | { t: "answer"; person: string; yes: boolean }
  /** Убрать из друзей или отозвать своё приглашение. */
  | { t: "remove"; person: string }
  | ({ t: "challenge"; to: string } & ChallengeOptions)
  | { t: "rematch"; game: string }
  | { t: "accept"; challenge: string }
  /** Отклонить чужой вызов или отменить свой. */
  | { t: "decline"; challenge: string }
  /** ply — номер хода с нуля. spent — сколько мс игрок думал по своим часам: задержка сети до секунды в счёт не идёт. */
  | { t: "move"; game: string; ply: number; uci: string; spent: number }
  | { t: "resign"; game: string }
  /** yes — предложить или принять, иначе отклонить или передумать. */
  | { t: "draw"; game: string; yes: boolean }
  | { t: "claim"; game: string }
  /** Законченные партии после этого времени, мс с 1970 года. Приходят по нескольку: большое сообщение не прошло бы через плохую сеть. */
  | { t: "archive"; after: number };
/** id есть у всех сообщений сайта: на него сервер отвечает ok или error. */
export type Request = ClientMessage & { id: number };

export type ErrorCode =
  | "version" | "token" | "name-taken" | "name-bad" | "code-bad" | "nobody" | "self" | "already" | "limit"
  | "gone" | "busy" | "offline" | "illegal" | "bad";

export type Lobby = {
  me: Me;
  friends: Friend[];
  /** Кто зовёт тебя в друзья и кого позвал ты. */
  requests: Person[];
  sent: Person[];
  /** Вызовы тебе и от тебя. */
  challenges: Challenge[];
};
export type ServerMessage =
  /** Ответ на hello, register и login. token — только для двух последних: его нужно сохранить. */
  | ({ t: "welcome"; token?: string; game: LiveGame | null } & Lobby)
  /** Изменилось что-то из списков: приходит всё сразу, оно маленькое. */
  | ({ t: "lobby" } & Lobby)
  /** Партия целиком: началась или сайт отстал. */
  | { t: "game"; game: LiveGame }
  | { t: "moved"; game: string; ply: number; uci: string; clocks: Clocks; firstMove: number | null }
  | { t: "draw"; game: string; draw: Color | null }
  /** Кто-то пропал, вернулся или получил назад время, которое был без связи. */
  | { t: "away"; game: string; away: LiveGame["away"]; clocks?: Clocks }
  | { t: "over"; game: string; over: GameOver; clocks: Clocks }
  /** От старых к новым. more — есть и следующие. */
  | { t: "archive"; games: LiveGame[]; more: boolean }
  /** Твой вызов отклонили. */
  | { t: "declined"; challenge: string; by: Person }
  | { t: "code"; id: number; code: string; until: number }
  | { t: "ok"; id: number }
  | { t: "error"; id: number | null; code: ErrorCode; text: string };

/** Проверка связи — обычный текст, а не JSON: на него сервер отвечает, не просыпаясь. */
export const PING = "ping";
export const PONG = "pong";
/** С этим кодом сервер закрывает самое давнее соединение игрока, когда их больше десяти. */
export const TOO_MANY_DEVICES = 4003;

/** Кириллица — без знаков, которые ложатся поверх соседних букв. */
const NAME = /^[\u0400-\u0481\u048a-\u052fA-Za-z0-9][\u0400-\u0481\u048a-\u052fA-Za-z0-9_-]*$/;
/** Что не так с ником; null — всё хорошо. */
export function nameProblem(name: string): string | null {
  if (name.length < 3) return "Нужно хотя бы три знака";
  if (name.length > 16) return "Не длиннее 16 знаков";
  if (!NAME.test(name)) return "Можно буквы, цифры, дефис и подчёркивание, а начать — с буквы или цифры";
  // «Аnna» с русской «А» не отличить от «Anna»: друг её по нику не найдёт, а чужой ей притворится.
  return /[a-z]/i.test(name) && /[\u0400-\u052f]/.test(name) ? "Выбери одни буквы: только русские или только английские" : null;
}
/** Ники, которые отличаются только большими буквами или «ё», — один и тот же ник. */
export const nameKey = (name: string): string => name.normalize("NFC").toLowerCase().replaceAll("ё", "е");

export const colorOf = (game: Pick<LiveGame, "white">, me: string): Color => (game.white.id === me ? "w" : "b");
/** «10 минут», «3 + 2» — как на кнопках. */
export function timeLabel({ base, inc }: TimeControl): string {
  const minutes = base / 60;
  if (inc) return `${minutes} + ${inc}`;
  const [ten, one] = [minutes % 100, minutes % 10];
  return `${minutes} ${one === 1 && ten !== 11 ? "минута" : one >= 2 && one <= 4 && (ten < 12 || ten > 14) ? "минуты" : "минут"}`;
}
