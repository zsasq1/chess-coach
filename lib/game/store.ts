import { Chess, DEFAULT_POSITION, type Color, type Move } from "chess.js";
import { create } from "zustand";
import { lineToMoves, moveFromUci, spokenMove, toUci, tryMove, type UciMove } from "../chess/notation";
import { library, openingOf } from "../chess/openings";
import { other } from "../chess/pieces";
import { lookAhead, premoveTargets } from "../chess/premove";
import { moveMotifs } from "../chess/tactics";
import { api, apiFetch, ApiError } from "../client";
import { mistakeMood, outcomeMood, seldom, turnMood, type Mood } from "../coach/emotions";
import {
  buildFacts,
  describeThreat,
  evaluationWords,
  explainMistake,
  ideaArrows,
  moveNotes,
  punish,
  threatPosition,
  turnedHard,
  type SquareArrow,
  type Threat,
  type TurnFacts,
} from "../coach/facts";
import { botOf } from "../bots";
import { chooseBotMove } from "../bots/play";
import { buildHints, type Hint } from "../coach/hints";
import type { ChatEvent, ChatRequest } from "../coach/schema";
import { takeBackComment, templateComment, type GameOutcome } from "../coach/templates";
import { mentions, normalizeText, possibleMentions } from "../coach/validate";
import { getEngine, resetEngine } from "../engine/browser";
import { isBad, type MoveClass } from "../engine/classify";
import { chooseOpponentMove } from "../engine/opponent";
import { expectedPoints, flipScore, formatScore } from "../engine/score";
import type { Analysis } from "../engine/uci";
import { buzz } from "../haptics";
import { speak, stopSpeaking } from "../voice";
import { STATIC } from "../site";
import { lastWords, settle } from "./finish";
import { ungraded } from "./grade";
import { accuracyOf, gradeInBackground, type Holder } from "./grading";
import { drawWords, judgeMove, THINK, type Judgement } from "./judge";
import { CLOSING, replay } from "./review";
import { markReturning, settleReturning, settingsChanged } from "./returning";
import { inTurn, saveGame } from "./save";
import { useSettings } from "./settings";
import { STYLE_WORDS, type Style } from "./styles";
import type { Attempt, ChatMessage, MoveRecord, SavedGame } from "./types";

export type Phase = "loading" | "setup" | "player" | "judging" | "mistake" | "coach" | "over";

export type GameState = {
  phase: Phase;
  id: string;
  playerColor: Color;
  level: number;
  style: Style;
  /** Бот, который играет вместо тренера. */
  bot: string | null;
  startFen: string;
  moves: MoveRecord[];
  /** Ходы ученика, о которых тренер ещё не знает: сделанные заранее, а в свою очередь — первый из них ждёт подтверждения. */
  planned: UciMove[];
  chat: ChatMessage[];
  /** Реплика, которая видна в облачке. null — облачка нет. */
  shown: string | null;
  outcome: GameOutcome | null;
  reason: string | null;
  opening: string | null;
  /** Тренер готовит реплику. */
  typing: boolean;
  /** Тренер отвечает на вопрос в чате. */
  answering: boolean;
  arrows: SquareArrow[];
  hintSquare: string | null;
  hintStep: number;
  problem: string | null;
  saveProblem: string | null;

  init(): Promise<void>;
  /** Заранее узнаёт, что незаконченной партии нет: тогда экран новой партии открывается сразу. Найденную партию не продолжает. */
  prepare(): Promise<void>;
  start(options: { color: Color; level: number; style?: Style; bot?: string; startFen?: string; opening?: string }): void;
  /** Ход на доске. Не в свою очередь это ход заранее. */
  play(from: string, to: string, promotion?: string): boolean;
  confirm(): void;
  /** Отменить ходы, о которых тренер ещё не знает. */
  forget(): void;
  takeBack(): void;
  playOn(): void;
  hint(): Promise<void>;
  ask(question: string): Promise<void>;
  resign(): void;
  /** Ещё одна партия с тем же соперником. Цвет меняется, а особая позиция разыгрывается ещё раз за ту же сторону. */
  rematch(): void;
  leave(): void;
  recover(): void;
};

type Snapshot = Pick<GameState, "startFen" | "moves" | "playerColor">;

export const currentFen = (game: Pick<GameState, "startFen" | "moves">): string =>
  game.moves.at(-1)?.fen ?? game.startFen;

/** Позиция, от которой считается следующий ход заранее. В режиме «Один» новый ход заменяет прежний. */
export const planFrom = (game: Pick<GameState, "startFen" | "moves" | "planned">): string =>
  useSettings.getState().premove === "many" ? lookAhead(currentFen(game), game.planned) : currentFen(game);

/** Ходит ученик: сейчас его очередь или тренер уже ответил на ошибку и ждёт решения. Пойти дальше — тоже решение. */
export const canMove = ({ phase, moves }: Pick<GameState, "phase" | "moves">): boolean =>
  phase === "player" || (phase === "mistake" && moves.at(-1)?.by === "coach");

const fenAt = (game: Snapshot, index: number): string => (index < 0 ? game.startFen : game.moves[index].fen);

function finished(chess: Chess, playerColor: Color): { outcome: GameOutcome; reason: string } | null {
  if (!chess.isGameOver()) return null;
  if (chess.isCheckmate()) return { outcome: chess.turn() === playerColor ? "loss" : "win", reason: "Мат." };
  if (chess.isStalemate()) return { outcome: "draw", reason: "Пат: ходов нет, но шаха тоже нет." };
  if (chess.isThreefoldRepetition()) return { outcome: "draw", reason: "Позиция повторилась три раза." };
  if (chess.isInsufficientMaterial()) return { outcome: "draw", reason: "Фигур не хватает, чтобы поставить мат." };
  return { outcome: "draw", reason: "Пятьдесят ходов без взятий и ходов пешками." };
}

/** Ответ тренера на ошибку закончил партию. Ход ещё можно вернуть, а играть дальше уже нечего. */
export const endOf = (game: Snapshot & Pick<GameState, "phase">): ReturnType<typeof finished> =>
  game.phase === "mistake" ? finished(replay(game), game.playerColor) : null;

/** Партия в том виде, в каком её хранит сайт. */
export function recordOf({ id, playerColor, level, style, bot, startFen, moves, chat, outcome, reason, opening }: Omit<SavedGame, "accuracy" | "summary">): SavedGame {
  return { id, playerColor, level, style, bot, startFen, moves, outcome, reason, opening, chat: chat.slice(-80), accuracy: accuracyOf(moves), summary: null };
}

const tookOn = (move: Move | null, square: string): boolean => Boolean(move?.captured && move.to === square);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Ход заранее превращает пешку в ферзя. */
const queening = ({ from, to, promotion = "q" }: UciMove): UciMove => ({ from, to, promotion });
const isAbort = (error: unknown): boolean => (error as Error)?.name === "AbortError";
/** Пауза тренера перед ходом: мгновенный ответ выглядит странно. */
const coachPause = (ms = 550) => pause(useSettings.getState().fastAnimation ? 250 : ms);
const forgetGame = (id: string): Promise<unknown> => api(`/api/games/${id}`, { method: "DELETE" }).catch(() => undefined);
const messageId = (): string => crypto.randomUUID().slice(0, 12);

/** Ученик ушёл от тренера на другую страницу. Партия идёт дальше, но вслух тренер уже не говорит. */
let away = false;
export const setAway = (gone: boolean): void => void (away = gone);

/**
 * Партия с тренером и партия с ботом живут отдельно: одну можно отложить и доиграть другую.
 * Бот молчит о ходах и не останавливает партию на ошибке. Оценки всё равно считаются: они нужны отчёту.
 */
const gameStore = (against: "coach" | "bot") => create<GameState>((set, get) => {
  const withBot = against === "bot";
  /** Отменяет всё, что относится к прошлому ходу: анализ, ответ, реплику. */
  let turn = new AbortController();
  /** Короткая реплика о прошлом ходе. Звучит, если новый ход обогнал полную: иначе разбор прошлого потерялся бы. */
  let owed: (() => void) | null = null;
  let talk: AbortController | null = null;
  /** Первые попытки в этой партии по номеру хода: после «Отменить» они переходят к новому ходу. */
  const tried = new Map<number, Attempt>();
  /** Ответ на вопрос в чате, который ещё не дописан. */
  let answerId: string | null = null;
  const thinking = new Map<string, Promise<Analysis>>();
  /** Позиция, над которой ученик думает после отмены или загрузки. */
  let pondered = { fen: "", stop: new AbortController() };
  /** Позиции, которые тренер взвесил сам. Он смотрел их дольше, чем их смотрят для отчёта. */
  const weighed = new Set<string>();
  /** Оценки для отчёта считаются отдельно, а попадают сюда: сохраняет партию, пока она на экране, только она сама. */
  const holder: Holder = {
    holds: (id) => get().id === id,
    take(index, graded) {
      const here = get().moves[index];
      if (here?.fen !== graded.fen || here.uci !== graded.uci || !ungraded(get()).includes(index)) return graded;
      const { cls, loss, best, notes, white, score } = graded;
      const record = { ...here, cls, loss, best, notes, ...(!weighed.has(here.fen) && { white, score }) };
      set((state) => ({ moves: state.moves.map((move) => (move === here ? record : move)) }));
      save();
      return record;
    },
  };

  /** Звук у тренера выключен: он молчит и на экране, а отвечает, только когда его спросили. */
  const silent = (): boolean => !withBot && !useSettings.getState().voice;
  /** О нынешнем ходе тренер промолчит. Звук включили посреди хода — он заговорит со следующего. */
  let hushed = false;
  /** Подсказку уже попросили, а движок ещё считает: второе нажатие не должно перескочить через её слова. */
  let hinting: AbortSignal | null = null;
  /** Дело пошло дальше: у бота и без звука облачко исчезает. Остаётся только ответ, которого ещё ждут. */
  const hush = (): Partial<GameState> => (withBot || silent() ? { shown: answerId } : {});

  function newTurn(): AbortSignal {
    turn.abort();
    owed = null;
    hushed = silent();
    turn = new AbortController();
    return turn.signal;
  }

  /** Анализ позиции игрока идёт заранее и хранится, чтобы оценка появлялась мгновенно. */
  function think(fen: string, signal?: AbortSignal): Promise<Analysis> {
    let analysis = thinking.get(fen);
    if (!analysis) {
      analysis = getEngine().analyse(fen, { ...THINK, signal });
      analysis.catch(() => thinking.delete(fen));
      thinking.set(fen, analysis);
      if (thinking.size > 12) thinking.delete(thinking.keys().next().value!);
    }
    return analysis;
  }

  /** Отменили ещё ход — прежняя позиция не нужна. Иначе после десяти отмен соперник ждал бы, пока движок досмотрит все. */
  function ponder(fen: string): Promise<Analysis> {
    if (pondered.fen !== fen) {
      pondered.stop.abort();
      pondered = { fen, stop: new AbortController() };
    }
    return think(fen, pondered.stop.signal);
  }

  function guard(signal: AbortSignal, work: Promise<unknown>): void {
    const engine = getEngine();
    work.catch((error: unknown) => {
      if (signal.aborted) return;
      // Движок общий: если его перезапустила другая партия, эта считает ход заново.
      if (isAbort(error)) return void (getEngine() !== engine && carryOn());
      console.error(error);
      set({ problem: "Шахматный движок остановился. Нажми «Продолжить», и партия пойдёт дальше.", typing: false });
    });
  }

  function save(): void {
    const { id, moves, phase } = get();
    if (!id || phase === "setup" || phase === "loading") return;
    // Все ходы отменены: такой партии ещё нет, и в списке ей не место.
    if (!moves.length) return void inTurn(id, () => forgetGame(id));
    saveGame(recordOf(get()))
      .then(() => {
        // Партия сохранена: при следующем заходе сразу прячем форму, пока ищем её в браузере.
        if (STATIC && !withBot) markReturning();
        set({ saveProblem: null });
      })
      .catch((error: Error) => set({ saveProblem: `Партия пока не сохранена. ${error.message}` }));
  }

  /** asked — об этом спросили: такие слова видны и без звука. aside — только в разговор: в облачке уже то, о чём спросили. */
  function say(text: string, extra: Partial<ChatMessage> = {}, { asked = false, aside = false } = {}): void {
    if (hushed && !asked) return set({ typing: false });
    const message: ChatMessage = { id: messageId(), from: "coach", text, at: get().moves.length, ...extra };
    if (aside) return set((state) => ({ chat: [...state.chat, message] }));
    set((state) => ({ chat: [...state.chat, message], shown: message.id, typing: false }));
    if (!withBot) aloud(text);
  }

  function aloud(text: string): void {
    if (useSettings.getState().voice && !away) speak(text);
  }

  const recentMoods = (): Mood[] => get().chat.filter((m) => m.from === "coach").map((m) => m.mood ?? "calm");

  async function comment(facts: TurnFacts, fens: string[], mood: Mood, signal: AbortSignal, arrows: SquareArrow[]): Promise<void> {
    if (hushed) return save();
    const hinted = () => get().hintStep > 0;
    if (!hinted()) set({ typing: true });
    let text: string | null = null;
    try {
      const recent = get().chat.filter((m) => m.from === "coach").slice(-2).map((m) => m.text.slice(0, 500));
      const reply = await api<{ text: string | null }>("/api/coach/move", {
        json: { facts, fens, recent },
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      });
      text = reply.text;
    } catch (error) {
      if (signal.aborted || hushed) return;
      if (!(error instanceof ApiError) && !(error instanceof DOMException)) console.error(error);
    }
    if (signal.aborted || hushed) return;
    owed = null;
    if (facts.hard) setLastMove({ hard: true }, fens.at(-1)!);
    say(text ?? templateComment(facts), { mood: seldom(mood, recentMoods()), cls: facts.player?.cls, arrows }, { aside: hinted() });
    save();
  }

  function finish(result: { outcome: GameOutcome; reason: string }): void {
    set({ phase: "over", outcome: result.outcome, reason: result.reason, arrows: [], hintSquare: null, typing: !withBot && !hushed, planned: [], problem: null, ...hush() });
    const bot = botOf(get().bot);
    if (bot) say({ win: bot.lost, loss: bot.won, draw: bot.draw }[result.outcome]);
    save();
    if (withBot || hushed) settle(recordOf(get()), holder).catch(() => undefined);
    else void sayLast(result, turn.signal);
  }

  /** Партия уже закончена и сохранена, а последние слова ждут оценку последнего хода: голос, чат и окно итога говорят одно. */
  async function sayLast({ outcome, reason }: { outcome: GameOutcome; reason: string }, signal: AbortSignal): Promise<void> {
    const words = await lastWords(recordOf(get()), holder);
    if (signal.aborted) return;
    say(`${reason} ${words}`, { id: CLOSING, mood: outcomeMood(outcome, replay(get()).isCheckmate()) });
    save();
  }

  async function updateOpening(): Promise<void> {
    const book = await library();
    const { startFen, moves } = get();
    const opening = openingOf(book, [startFen, ...moves.map((move) => move.fen)]);
    if (opening) set({ opening });
  }

  function setLastMove(patch: Partial<MoveRecord>, fen: string): void {
    set((state) => ({ moves: state.moves.map((move) => (move.fen === fen ? { ...move, ...patch } : move)) }));
  }

  /** Ход тренера, после которого получилась эта позиция. */
  function lastCoachMove(fen: string): Move | null {
    const state = get();
    const index = state.moves.findLastIndex((move) => move.fen === fen);
    return index === -1 ? null : moveFromUci(fenAt(state, index - 1), state.moves[index].uci);
  }

  /** Тренер делает ход на доске. Возвращает итог, если партия на этом закончилась. */
  function place(move: Move, patch: Partial<GameState>, undecided?: true): ReturnType<typeof finished> {
    buzz(move);
    const { moves, playerColor } = get();
    const { white, score } = moves.at(-1) ?? { white: 0.5, score: "0.0" };
    set({ ...patch, moves: [...moves, { uci: toUci(move), san: move.san, by: "coach", fen: move.after, white, score, arrows: patch.arrows, ...(undecided && { undecided }) }] });
    const end = finished(replay(get()), playerColor);
    if (end) setLastMove({ white: end.outcome === "draw" ? 0.5 : playerColor === "w" ? 0 : 1, score: end.outcome === "draw" ? "0.0" : "мат" }, move.after);
    return end;
  }

  /** Пока ученик думает: точная оценка новой позиции, а потом и хода тренера. Возвращает шансы ученика. */
  async function weigh(signal: AbortSignal, fen: string): Promise<number> {
    const line = (await think(fen)).lines[0];
    if (signal.aborted) return 0.5;
    const points = line ? expectedPoints(line) : 0.5;
    if (line) {
      setLastMove({ white: get().playerColor === "w" ? points : 1 - points, score: formatScore(line) }, fen);
      weighed.add(fen);
    }
    // Пока ученик думает, движок свободен: заранее оцениваем ходы тренера для отчёта о партии.
    gradeInBackground(recordOf(get()), holder);
    return points;
  }

  async function coachTurn(signal: AbortSignal, judged: { fenBefore: string; uci: string; judgement: Judgement; before: Analysis } | null): Promise<void> {
    const fenBefore = currentFen(get());
    set({ phase: "coach", hintStep: 0, hintSquare: null, typing: !withBot && !hushed });
    const { level, style, playerColor, startFen, moves } = get();
    const bot = botOf(get().bot);
    const book = await library();
    const options = { signal, isBook: book.has, style, gambits: book, played: [startFen, ...moves.map((move) => move.fen)] };
    const [uci] = await Promise.all([
      bot ? chooseBotMove(getEngine(), fenBefore, bot, options) : chooseOpponentMove(getEngine(), fenBefore, level, options),
      coachPause(),
    ]);
    if (signal.aborted) return;
    const move = moveFromUci(fenBefore, uci)!;
    const end = place(move, { phase: "player" });
    if (end) return finish(end);
    void updateOpening();
    save();

    const before = judged && lastCoachMove(judged.fenBefore);
    /** weighed — шансы уже посчитаны: видно, не отдал ли тренер что-нибудь этим ходом. */
    const factsWith = (threat: Threat | null, playerPoints: number, weighed = false) =>
      buildFacts({
        fen: move.after,
        playerColor,
        opening: get().opening,
        playerPoints,
        paused: false,
        hard: judged !== null && turnedHard(playerPoints, playerColor, get().moves),
        style,
        player: judged
          ? { fenBefore: judged.fenBefore, uci: judged.uci, cls: judged.judgement.cls, before: judged.before, mistake: judged.judgement.mistake, previous: before }
          : undefined,
        coach: { fenBefore, uci, threat, loss: weighed && judged ? playerPoints - judged.judgement.after : undefined },
      });
    const answered = judged && moveFromUci(judged.fenBefore, judged.uci);
    const mood = turnMood({
      cls: judged?.judgement.cls,
      captured: answered?.captured,
      traded: Boolean(answered && (tookOn(move, answered.to) || tookOn(before, answered.to))),
      playerChecks: answered?.san.includes("+"),
    });
    // Партию начал тренер: сначала он говорит, как будет играть. Обычный сразу называет ход.
    const hello = moves.length === 0 ? STYLE_WORDS[style].hello : null;
    owed = withBot || hushed ? null : () => {
      const facts = factsWith(null, judged?.judgement.after ?? 0.5);
      if (facts.hard) setLastMove({ hard: true }, move.after);
      say(templateComment(facts, hello), { mood: seldom(mood, recentMoods()), cls: judged?.judgement.cls });
    };

    const [next, ...rest] = get().planned;
    const early = next && tryMove(new Chess(move.after), queening(next));
    if (!early) set({ planned: [] });
    else if (!useSettings.getState().confirmMoves) return make(early, rest);

    if (withBot) return void (await weigh(signal, move.after));
    let threat: Threat | null = null;
    const flipped = threatPosition(move.after);
    if (flipped) threat = describeThreat(flipped, await getEngine().analyse(flipped, { depth: 11, movetime: 350, signal }));
    const playerPoints = await weigh(signal, move.after);
    if (signal.aborted) return;
    const arrows = threat ? [threat.arrow] : ideaArrows(fenBefore, uci);
    // Ученик уже попросил подсказку: её стрелку не стираем.
    const hinted = get().hintStep > 0;
    if (!hinted) set({ arrows });
    setLastMove({ arrows }, move.after);
    if (hello && !hushed) {
      owed = null;
      say(templateComment(factsWith(threat, playerPoints, true), hello), { arrows }, { aside: hinted });
      return save();
    }
    await comment(factsWith(threat, playerPoints, true), [judged?.fenBefore ?? fenBefore, fenBefore, move.after], mood, signal, arrows);
  }

  /**
   * Ошибка: тренер сразу играет сильнейший ответ, и на доске видно, чем плох ход.
   * Ход уже оценён и стоит последним. answer — как движок видит позицию после него.
   */
  async function answerMistake(signal: AbortSignal, fenBefore: string, move: Move, cls: MoveClass, answer?: Analysis | null): Promise<void> {
    set({ phase: "mistake", planned: [], arrows: [], typing: !hushed });
    save();
    const [before, after] = await Promise.all([think(fenBefore), answer ?? think(move.after)]);
    if (signal.aborted) return;
    const { playerColor, style, opening, moves } = get();
    const { white } = moves.at(-1)!;
    const uci = toUci(move);
    const punishment = punish(fenBefore, uci, before, after, { missed: cls === "miss" });
    const next = replay(get());
    if (punishment) next.move(punishment.reply.san);
    const drawn = punishment && drawWords(next);
    const notes = drawn ? [`Мой ответ: ${spokenMove(punishment.reply)}.`, drawn] : (punishment?.notes ?? moves.at(-1)!.notes ?? []);
    const fens = [fenBefore, move.after, ...(punishment ? [punishment.reply.after] : [])];
    const facts = buildFacts({
      fen: fens.at(-1)!,
      playerColor,
      opening,
      playerPoints: playerColor === "w" ? white : 1 - white,
      paused: true,
      style,
      player: { fenBefore, uci, cls, before, mistake: { notes, refutation: null } },
      coach: punishment ? { fenBefore: move.after, uci: toUci(punishment.reply), threat: null } : undefined,
    });
    owed = hushed ? null : () => say(templateComment(facts), { mood: seldom(mistakeMood(cls), recentMoods()), cls });
    // Слова ИИ приходят не сразу, а фигура их не ждёт.
    guard(signal, comment(facts, fens, mistakeMood(cls), signal, punishment?.arrows ?? []));
    if (!punishment) return;
    await coachPause(700);
    if (signal.aborted) return;
    const end = place(punishment.reply, { arrows: punishment.arrows }, true);
    void updateOpening();
    save();
    if (!end) await weigh(signal, punishment.reply.after);
  }

  /** Ученик решил играть дальше, и после перезагрузки вопрос об ошибке не повторится. */
  function decide(): void {
    if (get().phase === "mistake") setLastMove({ undecided: undefined, arrows: undefined }, currentFen(get()));
  }

  /** Ход сделан: теперь его видит и тренер. planned — что сделано заранее после него. */
  function make(move: Move, planned: UciMove[] = []): void {
    decide();
    const state = get();
    const { moves } = state;
    const remark = owed;
    const signal = newTurn();
    stopSpeaking();
    const last = moves.at(-1);
    const first = tried.get(moves.length);
    const helped = state.hintStep > 0 || undefined;
    set({
      phase: "judging", typing: !withBot && !hushed, planned, arrows: [], hintSquare: null, hintStep: 0, ...hush(),
      moves: [
        ...moves,
        { uci: toUci(move), san: move.san, by: "player", fen: move.after, white: last?.white ?? 0.5, score: last?.score ?? "0.0", first, helped },
      ],
    });
    // Не ждём оценки: если сейчас закрыть страницу, ход не пропадёт.
    save();
    guard(signal, playerTurn(signal, currentFen(state), move));
    remark?.();
  }

  async function playerTurn(signal: AbortSignal, fenBefore: string, move: Move): Promise<void> {
    const { playerColor, moves } = get();
    const uci = toUci(move);
    const [before, book] = await Promise.all([think(fenBefore), library()]);
    if (signal.aborted) return;
    const coachMove = moves.at(-2);
    const mine = moves.slice(0, -1).findLast((m) => m.by === "player");
    const position = replay(get());
    const judgement = await judgeMove({
      engine: getEngine(),
      fenBefore,
      move,
      before,
      previous: coachMove ? moveFromUci(fenAt(get(), moves.length - 3), coachMove.uci) : null,
      previousPoints: mine ? (playerColor === "w" ? mine.white : 1 - mine.white) : null,
      book,
      signal,
      bot: withBot,
      position,
    });
    if (signal.aborted) return;
    setLastMove(
      {
        cls: judgement.cls,
        loss: Math.round(judgement.loss * 1000) / 1000,
        white: playerColor === "w" ? judgement.after : 1 - judgement.after,
        score: judgement.score,
        best: judgement.bestUci ?? undefined,
        notes: judgement.mistake?.notes,
      },
      move.after,
    );
    void updateOpening();
    const end = finished(position, playerColor);
    if (end) return finish(end);

    if (judgement.puzzle) {
      api("/api/puzzles", { json: { ...judgement.puzzle, gameId: get().id } }).catch((error: Error) => console.error(error));
    }
    if (withBot || !isBad(judgement.cls)) {
      save();
      return coachTurn(signal, { fenBefore, uci, judgement, before });
    }

    await answerMistake(signal, fenBefore, move, judgement.cls, judgement.answer);
  }

  /** Продолжить с текущей позиции: после загрузки, возврата хода или сбоя движка. */
  function carryOn(): void {
    const state = get();
    const signal = newTurn();
    const chess = new Chess(currentFen(state));
    const last = state.moves.at(-1);
    set({ typing: false, problem: null, planned: [] });
    if (chess.turn() !== state.playerColor) {
      if (last?.by === "player" && (!last.cls || isBad(last.cls))) {
        const fenBefore = fenAt(state, state.moves.length - 2);
        const move = moveFromUci(fenBefore, last.uci)!;
        if (last.cls) return guard(signal, withBot ? coachTurn(signal, null) : answerMistake(signal, fenBefore, move, last.cls));
        set({ phase: "judging", typing: !withBot && !hushed });
        return guard(signal, playerTurn(signal, fenBefore, move));
      }
      return guard(signal, coachTurn(signal, null));
    }
    set({ phase: last?.undecided ? "mistake" : "player" });
    guard(signal, ponder(chess.fen()));
  }

  /** Партия, которую можно продолжить. */
  async function unfinished(): Promise<SavedGame | null> {
    const game = await api<SavedGame | null>(`/api/games?active=${withBot ? "bot" : 1}`);
    return game && game.moves.length > 0 && !(withBot && !botOf(game.bot)) ? game : null;
  }

  /** Убирает последний ход ученика и ответ тренера. Возвращает убранный ход. */
  function undo(): MoveRecord | null {
    const { moves, phase, startFen, opening } = get();
    if (phase === "over" || phase === "setup" || phase === "loading") return null;
    const index = moves.findLastIndex((move) => move.by === "player");
    if (index === -1) return null;
    stopSpeaking();
    const { cls, loss, white, first, helped } = moves[index];
    const attempt = first ?? (cls && !helped ? { cls, loss: loss ?? 0, white } : null);
    if (attempt) tried.set(index, attempt);
    set({ moves: moves.slice(0, index), opening: startFen === DEFAULT_POSITION ? null : opening, arrows: [], hintSquare: null, hintStep: 0, ...hush() });
    // Название дебюта тоже меняется, поэтому сохраняем после него.
    void updateOpening().finally(save);
    carryOn();
    return moves[index];
  }

  /** Проверяет ход для чата и описывает результат словами. */
  async function analyseForChat(raw: string, fens: string[]): Promise<{ result: string; fens: string[] }> {
    const { fen, previousFen } = { fen: currentFen(get()), previousFen: beforeLastMove(get()) };
    let args;
    try {
      // zod нужен только здесь, при ответе чата: отдельный кусок вместо страницы.
      const { analyseArgs } = await import("../coach/schema");
      args = analyseArgs.parse(JSON.parse(raw));
    } catch {
      return { result: "Не удалось понять, какой ход проверить.", fens };
    }
    const san = args.move.trim().replace(/[!?+#]+$/, "").replace(/0/g, "O");
    const order = args.position === "current" ? [fen, previousFen] : [previousFen, fen];
    for (const position of order) {
      const move = position ? tryMove(new Chess(position), san) : null;
      if (!position || !move) continue;
      const analysis = await think(position);
      const reply = await getEngine().analyse(move.after, { depth: 13, movetime: 700 });
      const uci = toUci(move);
      const best = analysis.lines[0];
      const line = analysis.lines.find((l) => l.pv[0] === uci) ?? (reply.lines[0] ? flipScore(reply.lines[0]) : null);
      const loss = best && line && best.pv[0] !== uci ? Math.max(0, expectedPoints(best) - expectedPoints(line)) : 0;
      const verdict =
        best?.pv[0] === uci ? "это лучший ход" : loss < 0.05 ? "хороший ход" : loss < 0.1 ? "ход чуть неточный" : loss < 0.2 ? "ошибка" : "грубая ошибка";
      const notes = loss >= 0.1 ? explainMistake(position, uci, analysis, reply).notes : moveNotes(moveMotifs(position, uci)!);
      const answers = reply.lines[0] ? lineToMoves(move.after, reply.lines[0].pv, 3).map(spokenMove).join(", затем ") : "";
      const mine = move.color === get().playerColor;
      const points = line ? expectedPoints(line) : 0.5;
      return {
        result: [
          `Ход ${spokenMove(move)} (${mine ? "ходит ученик" : "ходит тренер"}): ${verdict}.`,
          position === fen ? "Позиция: сейчас на доске." : "Позиция: перед последним ходом ученика.",
          `После него ${evaluationWords(mine ? points : 1 - points)}.`,
          notes.join(" "),
          answers && `Сильнейший ответ: ${answers}.`,
        ].filter(Boolean).join(" ").slice(0, 1500),
        fens: [...fens, move.after, ...(reply.lines[0] ? lineToMoves(move.after, reply.lines[0].pv, 3).map((m) => m.after) : [])],
      };
    }
    return { result: `Ход ${args.move} невозможен по правилам ни сейчас, ни перед последним ходом ученика.`, fens };
  }

  // Правила поменялись посреди хода: что было сделано по прежним, отменяется.
  useSettings.subscribe((now, before) => {
    if (now.premove !== before.premove || now.confirmMoves !== before.confirmMoves) set({ planned: [] });
    if (withBot || now.voice || !before.voice) return;
    hushed = true;
    owed = null;
    set({ typing: false, ...hush() });
  });

  return {
    phase: "loading",
    id: "",
    playerColor: "w",
    level: 700,
    style: "normal",
    bot: null,
    startFen: DEFAULT_POSITION,
    moves: [],
    planned: [],
    chat: [],
    shown: null,
    outcome: null,
    reason: null,
    opening: null,
    typing: false,
    answering: false,
    arrows: [],
    hintSquare: null,
    hintStep: 0,
    problem: null,
    saveProblem: null,

    async prepare() {
      if (get().phase !== "loading") return;
      // Не вышло — init прочитает ещё раз и скажет, что случилось.
      const none = await unfinished().then((game) => !game, () => false);
      if (none && get().phase === "loading") set({ phase: "setup" });
    },

    async init() {
      if (get().phase !== "loading") return;
      try {
        // Без настроек не понять, молчит ли тренер. А форме сразу нужны его уровень и имя: иначе уровень прыгал бы со стандартного.
        const [game] = await Promise.all([unfinished(), useSettings.getState().load()]);
        if (get().phase !== "loading") return;
        if (!game) {
          if (STATIC && !withBot) settleReturning(settingsChanged(useSettings.getState()));
          return set({ phase: "setup" });
        }
        if (STATIC && !withBot) markReturning();
        const said = game.chat.findLast(({ from }) => from === "coach");
        // Старое не всплывает: бот говорит до первого хода ученика, тренер — о том, что сейчас на доске.
        const fresh = withBot ? !game.moves.some(({ by }) => by === "player") : !silent() && Math.abs(game.moves.length - (said?.at ?? game.moves.length)) < 2;
        set({
          id: game.id, playerColor: game.playerColor, level: game.level, style: game.style ?? "normal", bot: game.bot ?? null, startFen: game.startFen,
          moves: game.moves, chat: game.chat, shown: (fresh && said?.id) || null, opening: game.opening, outcome: null, reason: null,
          arrows: (fresh && said?.arrows) || game.moves.at(-1)!.arrows || [],
        });
        // Заранее, пока есть сеть: на первом ходу её может уже не быть.
        void library();
        carryOn();
      } catch (error) {
        set({ phase: "setup", saveProblem: `Не удалось загрузить партию. ${(error as Error).message}` });
      }
    },

    start({ color, level, style = "normal", bot: botId, startFen = DEFAULT_POSITION, opening }) {
      const signal = newTurn();
      talk?.abort();
      answerId = null;
      tried.clear();
      weighed.clear();
      if (!withBot) away = false;
      stopSpeaking();
      const bot = botOf(botId);
      set({
        id: crypto.randomUUID(), playerColor: color, level, style, bot: bot?.id ?? null, startFen, moves: [], planned: [], chat: [], shown: null, outcome: null, reason: null,
        opening: opening ?? null, typing: false, answering: false, arrows: [], hintSquare: null, hintStep: 0, problem: null, saveProblem: null,
      });
      void updateOpening();
      if (bot) say(bot.hello);
      if (new Chess(startFen).turn() === color) {
        set({ phase: "player" });
        const { hello } = STYLE_WORDS[style];
        if (!bot) say(hello ? `${hello} Твой ход.` : startFen === DEFAULT_POSITION ? "Начинаем! Думай сколько нужно, время не ограничено. Твой ход." : "Продолжим с этой позиции. Твой ход.");
        guard(signal, think(startFen).then(() => undefined));
      } else {
        guard(signal, coachTurn(signal, null));
      }
    },

    play(from, to, promotion) {
      const state = get();
      const { phase, planned } = state;
      const { premove, confirmMoves } = useSettings.getState();
      const move = { from, to, promotion } as UciMove;
      if (phase === "judging" || phase === "coach") {
        if (premove === "off" || !premoveTargets(planFrom(state), from).includes(move.to)) return false;
        buzz();
        set({ planned: [...(premove === "many" ? planned : []), move] });
        return true;
      }
      const legal = canMove(state) && tryMove(new Chess(currentFen(state)), move);
      // Ответ тренера мог закончить партию вничью: ходы ещё есть, а играть уже нечего.
      if (!legal || endOf(state)) return false;
      buzz(legal);
      if (confirmMoves) set({ planned: [move] });
      else make(legal);
      return true;
    },

    confirm() {
      const state = get();
      const [next, ...rest] = state.planned;
      const move = canMove(state) && next && tryMove(new Chess(currentFen(state)), queening(next));
      if (move) make(move, rest);
    },

    forget() {
      set({ planned: [] });
    },

    takeBack() {
      const move = undo();
      if (!move) return;
      const spoken = spokenMove(moveFromUci(currentFen(get()), move.uci)!);
      if (!withBot) say(takeBackComment(move.cls && isBad(move.cls) ? { move: spoken, note: move.notes?.[0] } : null));
    },

    playOn() {
      const state = get();
      if (state.phase !== "mistake") return;
      const end = endOf(state);
      const signal = newTurn();
      stopSpeaking();
      set({ typing: false, arrows: [], planned: [] });
      // Тренер ещё не успел ответить: пусть ходит как обычно.
      if (!canMove(state)) return guard(signal, coachTurn(signal, null));
      decide();
      if (end) return finish(end);
      set({ phase: "player" });
      say("Хорошо, играем дальше. Твой ход.");
      save();
      guard(signal, weigh(signal, currentFen(state)));
    },

    async hint() {
      if (get().phase === "mistake") undo();
      if (get().phase !== "player") return;
      const fen = currentFen(get());
      const { signal } = turn;
      if (hinting === signal) return;
      hinting = signal;
      if (!withBot) set({ typing: true });
      let hints: Hint[];
      try {
        hints = buildHints(fen, await think(fen));
        // Бот не подсказывает словами: видны только фигура и стрелка.
        if (withBot) hints = hints.filter(({ square, arrow }) => square || arrow);
      } catch (error) {
        if (!isAbort(error)) set({ problem: "Подсказка не готова: движок остановился. Нажми «Продолжить».", typing: false });
        return;
      } finally {
        if (hinting === signal) hinting = null;
      }
      if (signal.aborted || currentFen(get()) !== fen) return;
      if (hints.length === 0) return set({ typing: false });
      const step = Math.min(get().hintStep, hints.length - 1);
      const hint = hints[step];
      set({ hintStep: step + 1, hintSquare: hint.square ?? null, arrows: hint.arrow ? [hint.arrow] : [] });
      // Подсказка из трёх ступеней — одна мысль: лицо меняется только на первой.
      const recent = recentMoods();
      if (!withBot) say(hint.text, { mood: step === 0 ? seldom("hint", recent) : recent.at(-1), arrows: hint.arrow ? [hint.arrow] : undefined }, { asked: true });
      save();
    },

    async ask(question) {
      const text = question.trim().slice(0, 500);
      if (!text || get().answering) return;
      stopSpeaking();
      talk = new AbortController();
      const { signal } = talk;
      const gameId = get().id;
      const dialogue = get().chat.slice(-6).map((m) => ({ from: m.from, text: m.text.slice(0, 1500) }));
      const id = (answerId = messageId());
      const questionId = messageId();
      const at = get().moves.length;
      const about = turn.signal;
      /** Спросили — и пошли дальше: в облачке уже слова о новом ходе, а ответ ждёт в разговоре. */
      const late = () => about.aborted && !silent();
      set((state) => ({ answering: true, chat: [...state.chat, { id: questionId, from: "player", text }] }));
      const update = (patch: Partial<ChatMessage>) =>
        set((state) =>
          state.chat.some((m) => m.id === id)
            ? { chat: state.chat.map((m) => (m.id === id ? { ...m, ...patch } : m)) }
            : { chat: [...state.chat, { id, from: "coach", text: "", at, answers: questionId, ...patch }], shown: late() ? state.shown : id },
        );
      let answer = "";
      try {
        const state = get();
        const fen = currentFen(state);
        const previousFen = beforeLastMove(state);
        const focus = state.phase === "mistake" && previousFen ? previousFen : fen;
        const over = new Chess(focus).isGameOver();
        // Пока отвечаем, ход могли отменить, и движок бросил эту позицию.
        const analysis = over ? null : await think(focus).catch((error) => (isAbort(error) ? think(focus) : Promise.reject(error)));
        const lines = (analysis?.lines ?? []).slice(0, 3).map((line) => {
          const points = expectedPoints(line);
          const mine = new Chess(focus).turn() === state.playerColor;
          return `${lineToMoves(focus, line.pv, 4).map(spokenMove).join(", затем ")}: ${evaluationWords(mine ? points : 1 - points)}`;
        });
        const last = state.moves.findLast((move) => move.by === "player");
        const lastWhite = state.moves.at(-1)?.white ?? 0.5;
        const facts = buildFacts({
          fen, playerColor: state.playerColor, opening: state.opening, paused: false, style: state.style,
          playerPoints: state.playerColor === "w" ? lastWhite : 1 - lastWhite,
          player: last?.cls && previousFen && analysis
            ? {
                fenBefore: previousFen, uci: last.uci, cls: last.cls, before: { fen: previousFen, best: null, lines: [] },
                mistake: last.notes ? { notes: last.notes, refutation: null } : null,
              }
            : undefined,
        });
        const context: ChatRequest["context"] = {
          facts, fen, previousFen, lines, dialogue,
          history: replay(state).pgn({ maxWidth: 0 }).replace(/\[.*?\]\s*/g, "").slice(-4000),
        };
        let fens = [fen, ...(previousFen ? [previousFen] : []), ...(analysis?.lines ?? []).flatMap((l) => lineToMoves(focus, l.pv, 4).map((m) => m.after))];
        const steps: ChatRequest["steps"] = [];
        for (;;) {
          const response = await apiFetch("/api/coach/chat", { json: { question: text, context, steps }, signal });
          let more = false;
          for await (const event of readEvents(response)) {
            if (event.type === "text") update({ text: (answer += event.delta) });
            else if (event.type === "error") throw new ApiError(502, event.message);
            else if (event.type === "analyse") {
              const calls = [];
              for (const call of event.calls) {
                const checked = await analyseForChat(call.args, fens);
                fens = checked.fens;
                calls.push({ ...call, result: checked.result });
              }
              steps.push({ reasoning: event.reasoning, content: event.content, calls });
              answer = "";
              if (!late()) update({ text: "" });
              more = true;
            }
          }
          if (!more || steps.length > 3) break;
        }
        answer = normalizeText(answer);
        if (!answer) throw new ApiError(502, "Ответ получился пустым");
        const possible = possibleMentions(fens);
        const unsure = mentions(answer).some((m) => !possible.has(m.piece + m.square));
        update({ text: answer, ...(unsure && { unsure, mood: "embarrassed" }) });
        if (!late()) aloud(answer);
      } catch (error) {
        if (signal.aborted || get().id !== gameId) return;
        const message = error instanceof ApiError ? error.message : "Не получилось ответить";
        const advice = { no_key: " Добавь его в разделе «Настройки».", no_money: "" }[(error as ApiError).code ?? ""] ?? " Попробуй спросить ещё раз.";
        update({ mood: "embarrassed", text: `Сейчас не могу ответить. ${message}.${advice}` });
      } finally {
        if (get().id === gameId) {
          answerId = null;
          set({ answering: false });
          save();
        }
      }
    },

    resign() {
      if (["setup", "loading", "over"].includes(get().phase)) return;
      // Ученик ещё не ходил: сдавать нечего.
      if (!get().moves.some(({ by }) => by === "player")) {
        const { id } = get();
        void inTurn(id, () => forgetGame(id));
        return get().leave();
      }
      // Мат или ничья уже на доске: сдача её не отменит.
      const end = endOf(get());
      newTurn();
      stopSpeaking();
      finish(end ?? { outcome: "loss", reason: "Партия закончилась сдачей." });
    },

    rematch() {
      const { phase, playerColor, level, style, bot, startFen, opening, start } = get();
      // Второе касание той же кнопки: новая партия уже идёт.
      if (phase !== "over") return;
      const again = { level, style, bot: bot ?? undefined };
      if (startFen === DEFAULT_POSITION) start({ ...again, color: other(playerColor) });
      else start({ ...again, color: playerColor, startFen, opening: opening ?? undefined });
    },

    leave() {
      newTurn();
      talk?.abort();
      answerId = null;
      tried.clear();
      stopSpeaking();
      set({ phase: "setup", arrows: [], typing: false, answering: false, moves: [], planned: [], chat: [], shown: null, bot: null, startFen: DEFAULT_POSITION, id: "", opening: null, outcome: null });
    },

    recover() {
      if (get().phase === "over") return set({ problem: null });
      resetEngine();
      thinking.clear();
      carryOn();
    },
  };

  function beforeLastMove(state: Snapshot): string | null {
    const index = state.moves.findLastIndex((move) => move.by === "player");
    return index === -1 ? null : fenAt(state, index - 1);
  }
});

export const useGame = gameStore("coach");
export const useBotGame = gameStore("bot");

async function* readEvents(response: Response): AsyncGenerator<ChatEvent> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += value ?? "";
    const rows = buffer.split("\n");
    buffer = rows.pop() ?? "";
    for (const row of rows) if (row) yield JSON.parse(row) as ChatEvent;
    if (done) return;
  }
}
