import { Chess, DEFAULT_POSITION, type Move } from "chess.js";
import { create } from "zustand";
import { moveFromUci, positionKey, toUci, tryMove, type UciMove } from "../chess/notation";
import { other } from "../chess/pieces";
import { lookAhead, premoveTargets } from "../chess/premove";
import { useSettings } from "../game/settings";
import { buzz } from "../haptics";
import { ping, quietFor, send, useConnection, watchGame, type FriendsError } from "./connection";
import { colorOf, FIRST_MOVE_MS, type Challenge, type ClientMessage, type Clocks, type Color, type GameOver, type LiveGame, type ServerMessage } from "./protocol";

/** Сделанный ход и позиция после него. */
export type Step = { uci: string; san: string; fen: string };
/** Кто зовёт на реванш, both — согласны оба. id — вызов на сервере: пока его нет, сервер ещё не ответил. */
export type Rematch = { by: "me" | "friend" | "both"; id: string | null };

/** Партия с другом, которая сейчас на доске. Свой ход виден сразу, сервер его только подтверждает. */
export type TableState = {
  /** Партия вместе с тем, что ученик уже сделал, а сервер ещё не подтвердил. */
  game: LiveGame | null;
  /** Мой id: по нему видно, кто из игроков я. */
  me: string;
  /** performance.now() в миг, когда пришли часы: дальше они идут сами. */
  clockAt: number;
  /** performance.now() в миг, когда стало известно, кого нет на связи. */
  awayAt: number;
  line: Step[];
  /** Ходы, сделанные заранее, а в свою очередь — ход, который ждёт подтверждения. */
  planned: UciMove[];
  /** Мой ход не дошёл из-за обрыва и уйдёт, когда связь вернётся. */
  unsent: boolean;
  /** Итог подтвердил сервер: известен рейтинг, можно открыть разбор. */
  settled: boolean;
  /** Сколько ходов было сделано, когда друг не принял ничью. */
  refused: number | null;
  /** Сколько своих ходов сделано к последнему предложению ничьей: до следующего сервер второго не примет. */
  offeredAt: number | null;
  rematch: Rematch | null;
  /** Что не получилось, готовыми словами. */
  note: string | null;

  /** Ход на доске. Не в свою очередь это ход заранее. */
  play(from: string, to: string, promotion?: string): boolean;
  confirm(): void;
  /** Отменить ходы, которых сервер ещё не видел. */
  forget(): void;
  resign(): void;
  /** true — предложить ничью или принять её, false — отклонить или передумать. */
  draw(yes: boolean): void;
  /** Друг ушёл надолго: забрать победу. */
  claim(): void;
  /** Позвать на реванш или принять приглашение. */
  again(): void;
  /** Отказаться от реванша или отозвать своё приглашение. */
  noAgain(): void;
  /** Убирает законченную партию с доски и возвращает к друзьям. */
  leave(): void;
};

const EMPTY = { game: null, line: [] as Step[], planned: [] as UciMove[], unsent: false, settled: false, refused: null, offeredAt: null, rematch: null, note: null };
const LEFT = "friends-left";
const RETRY_MS = 500;
/** Часы сайта могут спешить на доли секунды. */
const ZERO_MS = 200;

/** Партия, какой её знает сервер. at — когда пришли её часы. */
let truth: { game: LiveGame; at: number; awayAt: number } | null = null;
/** Мой ход, который сервер ещё не подтвердил. Больше одного не бывает: дальше ходит друг. */
let mine: { ply: number; uci: string; spent: number; at: number; lost: boolean } | null = null;
/** Итог и ничья, которые видны раньше ответа сервера. */
let hasty: { over?: GameOver; overAt?: number; draw?: Color | null } = {};
/** Когда стала видна позиция, над которой ученик думает. */
let seenAt = 0;
/** С какого мига связи нет: часы ученика стоят. null — связь есть. */
let still: number | null = null;
let zero: ReturnType<typeof setTimeout> | undefined;
/** Моё приглашение на реванш и чужое, на которое уже ответили: оно ещё может прийти в запоздавшем списке. */
let asked: string | null = null;
let answered: string | null = null;

export const fenOf = (line: Step[]): string => line.at(-1)?.fen ?? DEFAULT_POSITION;
/** Чей ход. */
export const turnOf = (moves: unknown[]): Color => (moves.length % 2 ? "b" : "w");
/** Сколько ходов сделала эта сторона. */
export const movesBy = (moves: unknown[], color: Color): number => Math.floor((moves.length + (color === "w" ? 1 : 0)) / 2);
export const isMyTurn = ({ game, me }: Pick<TableState, "game" | "me">): boolean =>
  game !== null && !game.over && turnOf(game.moves) === colorOf(game, me);
/** Позиция, от которой считается следующий ход заранее. В режиме «Один» новый ход заменяет прежний. */
export const planFrom = ({ line, planned }: Pick<TableState, "line" | "planned">): string =>
  useSettings.getState().premove === "many" ? lookAhead(fenOf(line), planned) : fenOf(line);

const startsWith = (moves: string[], start: string[]): boolean => start.every((uci, i) => moves[i] === uci);

/** Прежние ходы остаются теми же объектами: подтверждение своего хода ничего не перерисовывает. */
function follow(line: Step[], moves: string[]): Step[] {
  let same = 0;
  while (same < moves.length && line[same]?.uci === moves[same]) same++;
  if (same === moves.length && same === line.length) return line;
  const next = line.slice(0, same);
  const chess = new Chess(fenOf(next));
  for (const uci of moves.slice(same)) {
    const move = tryMove(chess, uci);
    if (!move) break;
    next.push({ uci, san: move.san, fen: move.after });
  }
  return next;
}

/** Партия кончилась прямо на доске: ждать слов сервера незачем. */
function ending(line: Step[]): Pick<GameOver, "winner" | "reason"> | null {
  const chess = new Chess(fenOf(line));
  if (chess.isCheckmate()) return { winner: other(chess.turn()), reason: "mate" };
  if (chess.isStalemate()) return { winner: null, reason: "stalemate" };
  if (chess.isInsufficientMaterial()) return { winner: null, reason: "material" };
  const now = positionKey(chess.fen());
  const before = [DEFAULT_POSITION, ...line.map(({ fen }) => fen)].filter((fen) => positionKey(fen) === now);
  if (before.length >= 3) return { winner: null, reason: "repetition" };
  return chess.isDrawByFiftyMoves() ? { winner: null, reason: "fifty" } : null;
}

/** Сколько осталось на часах через ms после того, как они пришли. */
function wound(clocks: Clocks, ms: number): Clocks {
  const side = clocks.running;
  return side ? { ...clocks, [side]: Math.max(0, clocks[side] - Math.max(0, ms)) } : clocks;
}

/** Предложение ничьей после хода: тот, кто пошёл, не отвечая на него, отказался. */
const offerAfter = (game: LiveGame): Color | null => (game.draw === turnOf(game.moves) ? game.draw : null);

/** Часы с учётом моего хода. Если он не дошёл, на сервере ходить всё ещё мне. Без связи мои часы стоят: это время сервер вернёт. */
function timing(): Pick<LiveGame, "clocks" | "firstMove"> & { clockAt: number } {
  const { game, at } = truth!;
  const { clocks, firstMove, time } = game;
  if (!mine || mine.lost) {
    if (still === null || clocks.running !== colorOf(game, useTable.getState().me)) return { clocks, firstMove, clockAt: at };
    return { clocks: { ...wound(clocks, still - at), running: null }, firstMove, clockAt: still };
  }
  const color: Color = mine.ply % 2 ? "b" : "w";
  if (mine.ply === 0) return { clocks, firstMove: FIRST_MOVE_MS, clockAt: mine.at };
  // Пока друга нет на связи, его часы стоят.
  const running = game.away[other(color)] === null ? other(color) : null;
  if (mine.ply === 1) return { clocks: { ...clocks, running }, firstMove: null, clockAt: mine.at };
  const left = wound(clocks, mine.at - at);
  return { clocks: { ...left, [color]: left[color] + time.inc * 1000, running }, firstMove: null, clockAt: mine.at };
}

/** Мои часы дошли до нуля. Сервер ждёт знака, что я на связи: иначе он решит, что время вышло из-за обрыва. */
function watchZero(): void {
  clearTimeout(zero);
  const { game, clockAt, me } = useTable.getState();
  const color = game && colorOf(game, me);
  if (color && game.clocks.running === color) zero = setTimeout(ping, game.clocks[color] - (performance.now() - clockAt) + ZERO_MS);
}

/** Складывает то, что знает сервер, и то, что ученик уже сделал. */
function show(extra: Partial<TableState> = {}): void {
  const { game, awayAt } = truth!;
  const state = useTable.getState();
  const line = follow(state.game?.id === game.id ? state.line : [], mine ? [...game.moves, mine.uci] : game.moves);
  // Без связи о мате ещё никто не знает: сначала ход должен дойти.
  const over = game.over ?? (mine?.lost ? null : (hasty.over ?? null));
  const { clocks: ticking, firstMove, clockAt } = timing();
  const clocks = over ? { ...(game.over ? ticking : wound(ticking, hasty.overAt! - clockAt)), running: null } : ticking;
  useTable.setState({
    game: {
      ...game, over, clocks, firstMove: over ? null : firstMove,
      moves: line === state.line && state.game ? state.game.moves : line.map(({ uci }) => uci),
      draw: over ? null : hasty.draw !== undefined ? hasty.draw : game.draw,
    },
    line, clockAt, awayAt, unsent: mine?.lost ?? false, settled: game.over !== null, ...(over && { planned: [] }), ...extra,
  });
  watchZero();
}

/** Отправляет мой ход. Обрыв его не отменяет: он уйдёт снова. */
function deliver(): void {
  const move = mine!;
  const { ply, uci, spent } = move;
  send({ t: "move", game: truth!.game.id, ply, uci, spent }).then(
    () => {
      if (mine !== move) return;
      // Сервер принял ход, а сообщение о нём ещё в пути. Его часы точнее, но пока хватит и своих.
      const { clocks, firstMove, clockAt } = timing();
      const { game } = truth!;
      truth = { ...truth!, game: { ...game, moves: [...game.moves, uci], clocks, firstMove, draw: offerAfter(game) }, at: clockAt };
      mine = null;
      show();
    },
    (error: FriendsError) => {
      if (mine !== move) return;
      if (error.code === "network") {
        mine = { ...move, lost: true };
        show();
        // Соединение живо, а ответа нет: welcome не придёт, поэтому пробуем сами.
        return void setTimeout(() => mine?.lost && useConnection.getState().status === "online" && resend(), RETRY_MS);
      }
      mine = null;
      hasty = {};
      show({ planned: [], note: error.message });
    },
  );
}
function resend(): void {
  mine = { ...mine!, at: performance.now(), lost: false };
  if (hasty.over) hasty = { ...hasty, overAt: mine.at };
  deliver();
  show();
}

/** Делает мой ход. spent — сколько я думал: ход, сделанный заранее, времени не занимает. */
function make(move: Move, rest: UciMove[] = [], spent?: number): void {
  const { game } = truth!;
  const now = performance.now();
  const state = useTable.getState();
  // Ход вместо ответа — тоже отказ от ничьей. Говорим прямо, чтобы старое предложение не ожило потом.
  if (state.game!.draw === other(colorOf(game, state.me))) {
    hasty.draw = null;
    send({ t: "draw", game: game.id, yes: false }).catch(() => undefined);
  }
  mine = { ply: game.moves.length, uci: toUci(move), spent: Math.max(0, Math.round(spent ?? (still ?? now) - seenAt)), at: now, lost: false };
  const end = ending([...state.line, { uci: mine.uci, san: move.san, fen: move.after }]);
  if (end) hasty = { over: { ...end, ratings: null, at: Date.now() }, overAt: now };
  deliver();
  show({ planned: rest, note: null });
}

/** Ход заранее превращает пешку в ферзя. */
const queening = ({ from, to, promotion = "q" }: UciMove): UciMove => ({ from, to, promotion });

/** Показывает новую позицию. before — ходы, которые были на доске: по ним видно, живы ли ходы заранее. */
function advance(before: string[], extra: Partial<TableState> = {}): void {
  show(extra);
  const { game, line, planned, me } = useTable.getState();
  const moves = game!.moves;
  if (!planned.length || moves === before || (moves.length === before.length && startsWith(moves, before))) return;
  const [next, ...rest] = planned;
  // Друг ответил ровно одним ходом: пришла очередь хода, сделанного заранее.
  const answer = moves.length === before.length + 1 && startsWith(moves, before) && isMyTurn({ game, me });
  const early = answer && tryMove(new Chess(fenOf(line)), queening(next));
  if (!early) return useTable.setState({ planned: [] });
  if (!useSettings.getState().confirmMoves) make(early, rest, 0);
}

/** Партия целиком: началась, или сайт отстал. fresh — соединение новое, и всё, что было в пути, пропало. */
function place(game: LiveGame, fresh = false): void {
  const now = performance.now();
  const seen = useTable.getState().game;
  if (!truth || seen?.id !== game.id) {
    // Партия, из которой уже вышли, после переподключения не всплывает.
    if (game.id === leftGame()) return;
    truth = { game, at: now, awayAt: now };
    mine = null;
    hasty = {};
    seenAt = now;
    return show({ planned: [], refused: null, offeredAt: null, rematch: null, note: null });
  }
  if (mine && (game.over || game.moves.length !== mine.ply || !startsWith(game.moves, seen.moves.slice(0, mine.ply)))) mine = null;
  if (fresh) hasty = mine && hasty.over && ending(useTable.getState().line) ? { over: hasty.over, overAt: hasty.overAt } : {};
  if (!mine && game.moves.length > truth.game.moves.length) seenAt = now;
  truth = { game, at: now, awayAt: now };
  if (mine && fresh) return resend();
  advance(seen.moves);
}

/** Мои часы и часы сервера расходятся на задержку сети: из-за неё время друга не должно прыгать назад. */
function steady(clocks: Clocks, now: number): Clocks {
  const { game, clockAt } = useTable.getState();
  const side = clocks.running;
  if (!side || game!.clocks.running !== side) return clocks;
  const shown = game!.clocks[side] - (now - clockAt);
  return clocks[side] > shown && clocks[side] - shown < 1000 ? { ...clocks, [side]: Math.max(0, shown) } : clocks;
}

function moved({ ply, uci, clocks, firstMove }: Extract<ServerMessage, { t: "moved" }>): void {
  const { game, awayAt } = truth!;
  const now = performance.now();
  // Этот ход уже подтверждён коротким «ok»: новое здесь только время.
  if (ply === game.moves.length - 1 && game.moves[ply] === uci && !mine) {
    truth = { game: { ...game, clocks: steady(clocks, now), firstMove }, at: now, awayAt };
    return show();
  }
  if (ply !== game.moves.length) return;
  const { me, game: seen } = useTable.getState();
  const byMe = turnOf(game.moves) === colorOf(game, me);
  const confirmed = mine?.uci === uci;
  const draw = offerAfter(game);
  const refused = game.draw && !draw && !byMe ? { refused: ply + 1 } : {};
  truth = { game: { ...game, moves: [...game.moves, uci], clocks: confirmed ? steady(clocks, now) : clocks, firstMove, draw }, at: now, awayAt };
  // Сервер принял другой ход, например с моего второго устройства.
  if (mine && !confirmed) hasty = {};
  mine = null;
  if (byMe) return advance(seen!.moves);
  seenAt = now;
  buzz(moveFromUci(fenOf(useTable.getState().line), uci) ?? undefined);
  advance(seen!.moves, { ...refused, note: null });
}

function finish(over: GameOver, clocks: Clocks): void {
  const { game, awayAt } = truth!;
  // Партию закончил мой ход, а подтверждение пришло вместе с итогом.
  const last = mine && ending(useTable.getState().line)?.reason === over.reason ? [mine.uci] : [];
  mine = null;
  hasty = {};
  truth = { game: { ...game, moves: [...game.moves, ...last], clocks, firstMove: null, draw: null, over }, at: performance.now(), awayAt };
  show({ note: null });
}

/** Сервер о партии молчит, хотя для сайта она ещё идёт: она кончилась без нас. Итог лежит в законченных. */
function vanished(): void {
  const { id, startedAt } = truth!.game;
  const lost = () => truth?.game.id === id && !truth.game.over;
  mine = null;
  hasty = {};
  show({ planned: [] });
  send({ t: "archive", after: startedAt - 1 }).then(
    // Там её нет — значит, партия отменена: такие нигде не хранятся.
    () => setTimeout(() => lost() && finish({ winner: null, reason: "aborted", ratings: null, at: Date.now() }, { ...truth!.game.clocks, running: null }), RETRY_MS),
    () => undefined,
  );
}

function invited(challenges: Challenge[]): void {
  const { game, me, rematch } = useTable.getState();
  if (!game?.over) return;
  const found = challenges.find(({ rematchOf, id }) => rematchOf === game.id && id !== answered);
  if (rematch?.by === "both") return;
  if (found) {
    const by = found.from.id === me ? "me" : "friend";
    if (by === "me") asked = found.id;
    useTable.setState({ rematch: { by, id: found.id }, note: null });
  }
  // Приглашение без id ещё в пути, поэтому в списке его и не может быть.
  else if (rematch?.id) useTable.setState({ rematch: null });
}

/** Показывает итог или ничью сразу. Сервер против — возвращает как было. */
function hurry(message: ClientMessage, guess: Pick<typeof hasty, "over" | "draw">): void {
  const { id } = truth!.game;
  hasty = { ...hasty, ...guess, ...(guess.over && { overAt: performance.now() }) };
  const mark = hasty;
  show({ note: null });
  send(message).catch((error: FriendsError) => {
    if (truth?.game.id !== id || hasty !== mark) return;
    hasty = {};
    // Предложение не дошло: его можно повторить.
    show({ note: error.message, ...(error.code === "network" && { offeredAt: null }) });
  });
}
const guessed = (winner: Color | null, reason: GameOver["reason"]): Pick<typeof hasty, "over"> => ({ over: { winner, reason, ratings: null, at: Date.now() } });

function leftGame(): string | null {
  try {
    return localStorage.getItem(LEFT);
  } catch {
    return null;
  }
}

export const useTable = create<TableState>((set, get) => ({
  ...EMPTY,
  me: "",
  clockAt: 0,
  awayAt: 0,

  play(from, to, promotion) {
    const state = get();
    const { game, line, planned } = state;
    if (!game || game.over) return false;
    const { premove, confirmMoves } = useSettings.getState();
    const move = { from, to, promotion } as UciMove;
    if (!isMyTurn(state)) {
      if (premove === "off" || !premoveTargets(planFrom(state), from).includes(move.to)) return false;
      buzz();
      set({ planned: [...(premove === "many" ? planned : []), move] });
      return true;
    }
    const legal = tryMove(new Chess(fenOf(line)), move);
    if (!legal) return false;
    buzz(legal);
    if (confirmMoves) set({ planned: [move] });
    else make(legal);
    return true;
  },

  confirm() {
    const state = get();
    const [next, ...rest] = state.planned;
    const move = next && isMyTurn(state) && tryMove(new Chess(fenOf(state.line)), queening(next));
    if (move) make(move, rest);
  },

  forget() {
    set({ planned: [] });
  },

  resign() {
    const { game, me } = get();
    if (!game || game.over) return;
    // Без двух первых ходов партии ещё нет: сдача её просто отменяет.
    const over = game.firstMove === null ? guessed(other(colorOf(game, me)), "resign") : guessed(null, "aborted");
    hurry({ t: "resign", game: game.id }, over);
  },

  draw(yes) {
    const { game, me } = get();
    if (!game || game.over) return;
    const color = colorOf(game, me);
    if (yes) set({ offeredAt: movesBy(game.moves, color) });
    hurry({ t: "draw", game: game.id, yes }, yes && game.draw === other(color) ? guessed(null, "agreed") : { draw: yes ? color : null });
  },

  claim() {
    const { game, me } = get();
    if (game && !game.over) hurry({ t: "claim", game: game.id }, guessed(colorOf(game, me), "left"));
  },

  again() {
    const { game, rematch } = get();
    if (!game?.over || (rematch && rematch.by !== "friend")) return;
    set({ rematch: rematch ? { ...rematch, by: "both" } : { by: "me", id: null }, note: null });
    send(rematch?.id ? { t: "accept", challenge: rematch.id } : { t: "rematch", game: game.id }).catch((error: FriendsError) => {
      if (get().game?.id === game.id) set({ rematch: null, note: error.message });
    });
  },

  noAgain() {
    const { rematch } = get();
    if (!rematch?.id) return;
    answered = rematch.id;
    set({ rematch: null, note: null });
    // Не дошло — приглашение само исчезнет или придёт снова.
    send({ t: "decline", challenge: rematch.id }).catch(() => (answered = null));
  },

  leave() {
    if (!truth?.game.over) return;
    try {
      localStorage.setItem(LEFT, truth.game.id);
    } catch {}
    truth = null;
    mine = null;
    hasty = {};
    set(EMPTY);
  },
}));

watchGame(() => (truth && !truth.game.over ? { game: truth.game.id, ply: truth.game.moves.length } : null));

// Обрыв останавливает мои часы, а связь пускает их снова.
useConnection.subscribe(({ status }) => {
  const now = performance.now();
  if (status === "lost" && still === null) {
    still = now - quietFor();
    if (truth && !truth.game.over) show();
  } else if (status === "online" && still !== null) {
    seenAt += now - Math.max(still, seenAt);
    still = null;
    if (truth && !truth.game.over) show();
    // Прежнее соединение ожило само: welcome не придёт, и ход никто не повторит.
    setTimeout(() => mine?.lost && resend());
  }
});

// Правила поменялись посреди партии: что было сделано по прежним, отменяется.
useSettings.subscribe((now, before) => {
  if (now.premove !== before.premove || now.confirmMoves !== before.confirmMoves) useTable.setState({ planned: [] });
});

/** Сюда приходят все сообщения сервера. */
export function receiveTable(message: ServerMessage): void {
  const about = "game" in message && typeof message.game === "string" && truth?.game.id === message.game;
  switch (message.t) {
    case "welcome":
      if (message.me.id !== useTable.getState().me) {
        truth = null;
        mine = null;
        hasty = {};
        useTable.setState({ ...EMPTY, me: message.me.id });
      }
      // Что не вышло из-за обрыва, уже неважно: связь есть.
      useTable.setState({ note: null });
      if (message.game) place(message.game, true);
      else if (truth && !truth.game.over) vanished();
      return invited(message.challenges);
    case "lobby":
      return invited(message.challenges);
    case "game":
      return place(message.game);
    case "archive": {
      const done = message.games.find(({ id }) => id === truth?.game.id);
      if (done && !truth!.game.over) place(done);
      return;
    }
    case "moved":
      if (about && !truth!.game.over) moved(message);
      return;
    case "draw": {
      if (!about || truth!.game.over) return;
      const { game, me } = useTable.getState();
      // Предложение исчезло не по моей воле: друг не согласился.
      const refused = game!.draw === colorOf(game!, me) && message.draw === null;
      truth = { ...truth!, game: { ...truth!.game, draw: message.draw } };
      // Предложение исчезло раньше, чем дошло моё согласие: партия идёт дальше.
      if (hasty.over?.reason === "agreed") hasty = {};
      delete hasty.draw;
      return show(refused ? { refused: game!.moves.length } : {});
    }
    case "away":
      if (!about) return;
      truth = {
        game: { ...truth!.game, away: message.away, clocks: message.clocks ?? truth!.game.clocks },
        at: message.clocks ? performance.now() : truth!.at,
        awayAt: performance.now(),
      };
      return show();
    case "over":
      if (about) finish(message.over, message.clocks);
      return;
    case "declined": {
      const { rematch } = useTable.getState();
      if (message.challenge !== asked && !(rematch?.by === "me" && !rematch.id)) return;
      asked = null;
      return useTable.setState({ rematch: null, note: `${message.by.name} сейчас не играет` });
    }
  }
}
