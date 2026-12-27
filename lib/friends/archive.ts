import { Chess, DEFAULT_POSITION } from "chess.js";
import { parseUci } from "../chess/notation";
import { loadBook, openingOf, type OpeningBook } from "../chess/openings";
import { api, ApiError } from "../client";
import { ungraded } from "../game/grade";
import { gradeInBackground, keepFinished, withGrades } from "../game/grading";
import type { MoveRecord, SavedGame } from "../game/types";
import { send } from "./connection";
import { colorOf, type Color, type GameOver, type LiveGame, type ServerMessage } from "./protocol";

/** Чем кончилась партия, словами для ученика: о нём и о сопернике — без рода. */
function endWords({ over, clocks }: Pick<LiveGame, "clocks"> & { over: GameOver }, color: Color): string | null {
  const won = over.winner === color;
  switch (over.reason) {
    case "mate": return "Мат.";
    case "resign": return won ? "Сдача друга." : "Партия закончилась сдачей.";
    case "time": return won ? "У друга вышло время." : "Время вышло.";
    case "left": return won ? "Друга долго не было на связи." : "Тебя долго не было на связи.";
    case "stalemate": return "Пат: ходов нет, но шаха тоже нет.";
    case "repetition": return "Позиция повторилась три раза.";
    case "material": return "Фигур не хватает, чтобы поставить мат.";
    case "fifty": return "Пятьдесят ходов без взятий и ходов пешками.";
    case "agreed": return "По взаимному согласию.";
    case "time-material": return clocks[color] <= 0 ? "Время вышло, но другу нечем поставить мат." : "У друга вышло время, но ставить мат нечем.";
    case "aborted": return null;
  }
}

/** Ход без оценки: она появится позже, а пока партия идёт, её и не должно быть видно. */
function play(chess: Chess, uci: string, color: Color): MoveRecord {
  const move = chess.move(parseUci(uci));
  return { uci, san: move.san, by: move.color === color ? "player" : "coach", fen: move.after, white: 0.5, score: "0.0" };
}

/** Партия с другом в том виде, в каком её хранит сайт: ученик — player, друг стоит на месте тренера. */
export function toSaved(game: LiveGame, me: string, book?: OpeningBook | null): SavedGame {
  const color = colorOf(game, me);
  const [own, friend] = color === "w" ? [game.white, game.black] : [game.black, game.white];
  const chess = new Chess();
  const moves = game.moves.map((uci) => play(chess, uci, color));
  const over = game.over?.reason === "aborted" ? null : game.over;
  return {
    id: game.id,
    playerColor: color,
    level: friend.rating,
    friend: { id: friend.id, name: friend.name, myRating: own.rating, time: game.time },
    startFen: DEFAULT_POSITION,
    moves,
    chat: [],
    outcome: over && (over.winner === null ? "draw" : over.winner === color ? "win" : "loss"),
    reason: over && endWords({ over, clocks: game.clocks }, color),
    opening: book ? openingOf(book, [DEFAULT_POSITION, ...moves.map(({ fen }) => fen)]) : null,
    accuracy: null,
    summary: null,
    // Когда кончилась партия, а не когда она сюда попала.
    ...(over && { updatedAt: new Date(over.at).toISOString() }),
  };
}

/** Партии, которые сейчас сохраняются. */
const saving = new Map<string, Promise<void>>();

function store(game: LiveGame, me: string, grade: boolean): Promise<void> {
  if (!game.over || game.over.reason === "aborted" || !game.moves.length) return Promise.resolve();
  const { id } = game;
  const work = (saving.get(id) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      // Сначала дебюты: они могут качаться долго, а за это время соседняя вкладка оценит и сохранит всю партию.
      // Без них партия всё равно сохранится, а название появится вместе с оценками.
      const book = await loadBook().catch(() => null);
      const kept = await api<SavedGame>(`/api/games/${id}`).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      });
      const same = kept?.outcome && kept.playerColor === colorOf(game, me) ? kept : null;
      if (same && ungraded(same).length === 0) return;
      const fresh = toSaved(game, me, book);
      await keepFinished({ ...fresh, moves: withGrades(fresh.moves, same?.moves) }, grade);
    });
  saving.set(id, work);
  const done = () => void (saving.get(id) === work && saving.delete(id));
  work.then(done, done);
  return work;
}

/** Кладёт законченную партию в «Партии». Повторный вызов безвреден: оценки, итог и дата остаются прежними. */
export const archive = (game: LiveGame, me: string): Promise<void> => store(game, me, true);

let me = "";
/** Партия, которая идёт сейчас, со всеми ходами, которые подтвердил сервер. */
let live: LiveGame | null = null;
/** Она же для оценок. Новый ход дописывается: проигрывать всю партию на каждом ходе телефону тяжело. */
let draft: SavedGame | null = null;
/** Какой-то ход сюда не дошёл: в конце партию целиком пришлёт сервер. */
let torn = false;

/** До какого времени все партии уже здесь. По самим партиям этого не понять: одна могла не сохраниться, а следующая — да. */
const MARK = "friends-archive:";
function readMark(person: string): number {
  try {
    return Number(localStorage.getItem(MARK + person)) || 0;
  } catch {
    return 0;
  }
}
function writeMark(person: string, at: number): void {
  try {
    if (at > readMark(person)) localStorage.setItem(MARK + person, String(at));
  } catch {}
}

/** Всё, что пришло с сервера с последнего вопроса. */
let inbox: { at: number; saved: Promise<void> }[] = [];
/** Последний ответ был не весь. */
let more = false;
let catching: Promise<void> | null = null;

/** Спрашивает у сервера партии, которые закончились без этого устройства. */
function catchUp(): void {
  const person = me;
  const work = (async () => {
    do {
      more = false;
      const mine: typeof inbox = (inbox = []);
      const problem = await send({ t: "archive", after: readMark(person) }).then(() => null, (error: Error) => error);
      // Партии приходят раньше этого ответа и уже сохраняются. Если он не дошёл, а они дошли, второй раз их не просим.
      const got = [...mine];
      await Promise.all(got.map(({ saved }) => saved));
      writeMark(person, Math.max(0, ...got.map(({ at }) => at)));
      if (problem) throw problem;
    } while (more);
  })()
    // Не вышло — спросим то же самое, когда снова будет связь.
    .catch(() => undefined)
    .finally(() => {
      if (catching === work) catching = null;
    });
  catching = work;
}

function take(game: LiveGame, grade: boolean): void {
  if (!game.over) return;
  const saved = store(game, me, grade);
  saved.catch((error: Error) => console.error(error));
  inbox.push({ at: game.over.at, saved });
}

/** Прошлые партии ещё не спрошены: идёт партия, а плохая сеть пропускает через соединение совсем мало. */
let owed = false;

/** Ждут конца партии: см. arrive. */
const waiting: (() => void)[] = [];
function follow(game: LiveGame | null): void {
  live = game;
  waiting.splice(0).forEach((resolve) => resolve());
  if (!game) return;
  if (game.over) return take(game, true);
  const fen = draft?.moves.at(-1)?.fen;
  draft = draft && fen && draft.id === game.id && draft.moves.length === game.moves.length - 1
    ? { ...draft, moves: [...draft.moves, play(new Chess(fen), game.moves.at(-1)!, draft.playerColor)] }
    : toSaved(game, me);
  if (draft.moves.length) gradeInBackground(draft);
}

/** Сервер прислал партию целиком: прежнее о ней неважно. */
function start(game: LiveGame | null): void {
  torn = false;
  draft = null;
  follow(game);
}

/** Сюда приходят все сообщения сервера: партии сохраняются и оцениваются в фоне сами. */
export function receiveArchive(message: ServerMessage): void {
  // Без ника непонятно, чья это сторона. Он приходит первым, а если этот код тогда не загрузился — со следующим подключением.
  if (!me && message.t !== "welcome") return;
  switch (message.t) {
    case "welcome":
      me = message.me.id;
      owed = message.game !== null && !message.game.over;
      if (!owed) catchUp();
      return start(message.game);
    case "game":
      return start(message.game);
    case "moved": {
      if (live?.id !== message.game || live.over) return;
      const { moves } = live;
      if (message.ply === moves.length) follow({ ...live, moves: [...moves, message.uci], clocks: message.clocks });
      else if (message.ply > moves.length || moves[message.ply] !== message.uci) torn = true;
      return;
    }
    case "over":
      if (owed && live?.id === message.game && !torn) {
        owed = false;
        follow({ ...live, over: message.over, clocks: message.clocks });
        return catchUp();
      }
      if (live?.id !== message.game || torn) {
        if (live?.id === message.game) follow(null);
        return catchUp();
      }
      return live.over ? undefined : follow({ ...live, over: message.over, clocks: message.clocks });
    case "archive": {
      more = message.more;
      // На новое устройство может прийти сотня партий. Заранее оцениваем только последние, остальные — когда откроют отчёт.
      for (const game of message.games) take(game, !more);
    }
  }
}

/**
 * Отчёт открыли, а партии здесь ещё нет: её итог в пути или она как раз сохраняется. Ждёт её.
 * false — ждать нечего.
 */
export async function arrive(id: string): Promise<boolean> {
  if (owed && live?.id !== id) {
    owed = false;
    catchUp();
  }
  const known = live?.id === id || saving.has(id) || catching !== null;
  while (live?.id === id && !live.over) await new Promise<void>((resolve) => waiting.push(resolve));
  if (!saving.has(id)) await catching;
  await saving.get(id)?.catch(() => undefined);
  return known;
}
