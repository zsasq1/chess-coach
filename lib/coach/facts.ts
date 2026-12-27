import { Chess, type Color, type Move, type PieceSymbol, type Square } from "chess.js";
import { lineToMoves, moveFromUci, spokenMove } from "../chess/notation";
import { other, PIECE, plural, VALUE } from "../chess/pieces";
import {
  exchangeGain,
  gamePhase,
  hangingPieces,
  lineOutcome,
  lineSwing,
  moveMotifs,
  offersPawn,
  piecesOf,
  targetsOf,
  undevelopedMinors,
  withTurn,
  type LineOutcome,
  type MoveMotifs,
  type Phase,
  type Placed,
} from "../chess/tactics";
import type { MoveClass } from "../engine/classify";
import { expectedPoints } from "../engine/score";
import type { Analysis, EngineLine } from "../engine/uci";
import type { Style } from "../game/styles";
import type { MoveRecord } from "../game/types";

export type SquareArrow = { from: string; to: string; kind: "threat" | "idea" | "hint" };

/** Всё, что тренер знает о ходе. Каждая строка в notes проверена движком и правилами. */
export type TurnFacts = {
  phase: Phase;
  moveNumber: number;
  playerColor: Color;
  opening: string | null;
  board: string;
  evaluation: string;
  /** slip — неточность, о которой нужно сказать прямо: потеряна фигура или пропущен мат. */
  player: { move: string; cls: MoveClass; notes: string[]; better: string | null; slip?: boolean } | null;
  coach: { move: string; notes: string[]; threat: string | null } | null;
  /** Тренер остановил партию и не должен называть лучший ход. */
  paused: boolean;
  /** Положение ученика стало тяжёлым, и тренер об этом ещё не говорил: одной похвалы мало. */
  hard?: boolean;
  /** Положение ученика почти безнадёжное: бодрая похвала звучала бы насмешкой. */
  lost?: boolean;
  /** С каким характером тренер играет эту партию. */
  style?: Style;
  secret: { piece: string; to: string } | null;
};

/** Ход словами, и если это шах, то и о нём. */
const withCheck = (move: Move): string => `${spokenMove(move)}${move.san.includes("+") ? " с шахом" : ""}`;

const cap = (text: string): string => text[0].toUpperCase() + text.slice(1);
const at = (p: Placed, form: "nom" | "acc" | "gen" = "nom"): string => `${PIECE[p.type][form]} ${p.square}`;

export function listPieces(pieces: Placed[], form: "nom" | "acc" = "acc"): string {
  const names = pieces.map((p) => at(p, form));
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} и ${names.at(-1)}`;
}

/** Что именно выиграно в варианте. Называем фигуры, только когда размен прозрачен. */
export function gainWords({ won, lost }: Pick<LineOutcome, "won" | "lost">): string {
  const names = won.map((type) => PIECE[type].acc);
  if (lost.length === 0 && names.length === 1) return names[0];
  if (lost.length === 0 && names.length === 2 && won[0] !== won[1]) return names.join(" и ");
  if (lost.length === 1 && names.length === 1) return `${names[0]} за ${PIECE[lost[0]].acc}`;
  return "материал";
}

export function mateWords(n: number): string {
  const count = Math.abs(n);
  return `мат в ${count} ${plural(count, "ход", "хода", "ходов")}`;
}

export function describeBoard(fen: string): string {
  const chess = new Chess(fen);
  const order = ["k", "q", "r", "b", "n", "p"] as const;
  const side = (color: Color) => {
    const pieces = piecesOf(chess, color);
    return order
      .map((type) => {
        const squares = pieces.filter((p) => p.type === type).map((p) => p.square);
        return squares.length ? `${PIECE[type].nom}: ${squares.join(", ")}` : null;
      })
      .filter(Boolean)
      .join("; ");
  };
  return `Белые — ${side("w")}. Чёрные — ${side("b")}. Ход ${chess.turn() === "w" ? "белых" : "чёрных"}.`;
}

/** Шансы, ниже которых позиция трудная, и шансы, с которых она снова терпимая. Зазор — чтобы не повторять это из-за мелких колебаний. */
const HARD = 0.3;
const EASIER = 0.4;
const HOPELESS = 0.1;

/** Пора ли сказать, что позиция трудная: один раз, пока она не выправится. moves — партия до этой реплики. */
export function turnedHard(playerPoints: number, playerColor: Color, moves: Pick<MoveRecord, "white" | "hard">[]): boolean {
  if (playerPoints >= HARD) return false;
  const told = moves.findLastIndex(({ hard }) => hard);
  return told === -1 || moves.slice(told + 1).some(({ white }) => (playerColor === "w" ? white : 1 - white) >= EASIER);
}

export function evaluationWords(playerPoints: number): string {
  if (playerPoints >= 0.93) return "у ученика выигранная позиция";
  if (playerPoints >= 0.72) return "у ученика заметное преимущество";
  if (playerPoints >= 0.57) return "у ученика немного лучше";
  if (playerPoints > 0.43) return "примерно равно";
  if (playerPoints >= HARD) return "у тренера немного лучше";
  if (playerPoints > 0.07) return "у тренера заметное преимущество";
  return "у тренера выигранная позиция";
}

/** Чего не видно по самому ходу. Чего не знаем, того не утверждаем. */
export type Known = {
  /** Отданная фигура — настоящая жертва: оценка от этого не упала. */
  sound?: boolean;
  /** Соперник уже ответил: взял он обратно или нет. */
  retaken?: boolean;
  /** Ход берёт в ответ, и вот что перед этим забрал на том же поле соперник. */
  lost?: PieceSymbol;
};

/** Что полезного делает ход. Самое важное первым. */
export function moveNotes(m: MoveMotifs, { sound, retaken, lost }: Known = {}): string[] {
  const { move } = m;
  const mover: Placed = { type: move.promotion ?? move.piece, color: move.color, square: move.to };
  const notes: string[] = [];
  if (m.mate) return ["Это мат!"];
  if (m.promotes) notes.push(`Пешка превращается в ${PIECE[move.promotion!].acc}.`);
  if (m.fork.length) notes.push(`${cap(at(mover))} нападает сразу на ${listPieces(m.fork)}: это вилка.`);
  if (m.skewer) {
    notes.push(
      `Это сквозной удар: ${at(m.skewer.front)} уйдёт, и под боем останется ${at(m.skewer.behind)}.`,
    );
  }
  if (move.captured) {
    const victim = PIECE[move.captured].acc;
    if (lost && VALUE[move.captured] <= VALUE[lost]) notes.push("Это ответное взятие.");
    else if (m.captureGain >= VALUE[move.captured]) notes.push(`Взятие выигрывает ${victim}${m.guarded ? "." : ": забрать обратно нельзя."}`);
    else if (m.captureGain > 0) {
      // Соперник забирает обратно ровно ту фигуру, которая взяла.
      const even = VALUE[move.captured] - m.captureGain === VALUE[mover.type];
      notes.push(even ? `Размен выгоден: ${victim} за ${PIECE[mover.type].acc}.` : "Размен выгоден: ход выигрывает материал.");
    }
    else if (m.captureGain === 0 && retaken !== false) notes.push("Это равный размен.");
  }
  if (m.sacrifice >= 2 && sound) notes.push(`Это жертва: ${at(mover)} под боем, но взамен появляется атака.`);
  if (m.discovered.length) notes.push(`Открылась линия, и теперь под боем ${listPieces(m.discovered, "nom")}.`);
  if (m.pin) {
    const pinned = PIECE[m.pin.front.type];
    notes.push(
      `${cap(at(mover))} связывает ${at(m.pin.front, "acc")}: за ${pinned.fem ? "ней" : "ним"} стоит ${at(m.pin.behind)}.`,
    );
  }
  if (m.rescues) {
    const moved = m.rescues.square === move.from;
    const saved = PIECE[m.rescues.type].nom;
    notes.push(moved ? `${cap(saved)} уходит из-под боя.` : `Теперь ${saved} ${m.rescues.square} в безопасности.`);
  }
  if (m.attacks && !m.fork.length && m.attacks.square !== m.pin?.front.square) {
    notes.push(`Ход нападает на ${at(m.attacks, "acc")}.`);
  }
  if (m.castles) notes.push("Король спрятан, а ладья вступает в игру.");
  if (m.develops) notes.push(`${cap(PIECE[move.piece].nom)} выходит в игру.`);
  if (m.center) notes.push("Пешка борется за центр.");
  if (m.check && notes.length === 0) notes.push("Шах заставляет отвечать сразу.");
  return notes;
}

/** Гамбит бывает в начале партии. Позже отданная пешка быстрой игры не даёт. */
const GAMBIT_MOVES = 12;

/** Гамбитёр отдал пешку нарочно. */
export const isGift = (move: Move, style?: Style): boolean =>
  style === "gambit" && new Chess(move.before).moveNumber() <= GAMBIT_MOVES && offersPawn(move);

/** Столько своих шансов можно отдать за атаку и за пешку гамбита. Больше — это уже зевок, а не замысел. */
const FAIR = 0.05;
const GIFT = 0.12;

/** С меньшими шансами отданная фигура — уже не жертва ради атаки: терять и так нечего. */
export const ALIVE = 0.35;

/**
 * О своих ходах тренер говорит в духе характера: гамбитёр отдаёт пешку нарочно, а жадный ничем не жертвует.
 * loss — сколько шансов ход отдал ученику, points — сколько осталось. Пока неизвестно, о жертве молчим: слабый тренер и сам зевает.
 */
function ownNotes(m: MoveMotifs, { loss = 1, points, style, lost }: { loss?: number; points: number; style?: Style; lost?: PieceSymbol }): string[] {
  const notes = moveNotes(m, { sound: loss < FAIR && points >= ALIVE, lost }).map((note) => (note === "Это ответное взятие." ? "Забираю в ответ." : note));
  if (m.mate) return notes;
  if (isGift(m.move, style) && !m.move.captured && loss < (m.move.piece === "p" ? GIFT : FAIR)) return ["Отдаю пешку ради быстрой игры.", ...notes];
  if (style !== "greedy" || m.sacrifice < 2) return notes;
  // Жадный про жертвы не говорит, даже если вышла настоящая.
  const rest = notes.filter((note) => !note.startsWith("Это жертва"));
  return m.move.captured ? [`Не удержался, хотя ${PIECE[m.move.piece].nom} теперь под боем.`, ...rest] : rest;
}

type Me = (coach: string, rival: string) => string;
type Say = (aboutPlayer: string, aboutCoach: string, aboutBot: string) => string;

export type Mistake = { notes: string[]; refutation: SquareArrow | null };

type MistakeOptions = {
  /** Чей это ход. Тренер — тоже соперник, и о своих ошибках говорит «я». */
  by?: "player" | "coach";
  /** Соперник — бот или друг: тренер только разбирает партию и «я» о сопернике не говорит. */
  bot?: boolean;
  /** Главное здесь — упущенный шанс: сначала говорим о нём. */
  missed?: boolean;
  /** Тренер уже ответил на доске: «забираю», а не «могу забрать». Только для ошибок ученика. */
  acted?: boolean;
  /** Задача: не намекать, что здесь можно было найти. */
  secret?: boolean;
  /** Пояснение к будущей задаче: не называть фигуру, которую можно было забрать. */
  vague?: boolean;
  /** Ученик защищается, а не ищет выигрыш: если материал не теряется, говорим, у кого теперь лучше. */
  defence?: boolean;
};

/** «твоего слона a3», «мою ладью h8». */
const owned = (whose: "мо" | "тво", p: Pick<Placed, "type" | "square">): string => `${whose}${PIECE[p.type].fem ? "ю" : "его"} ${PIECE[p.type].acc} ${p.square}`;

/** Мат дальше этого новичку не посчитать: полезнее сказать о том, что ближе. */
const FAR_MATE = 5;

/** Почему ход плохой. Лучший ход здесь не называем. */
export function explainMistake(fenBefore: string, uci: string, before: Analysis, after: Analysis, options: MistakeOptions = {}): Mistake {
  const { by = "player", bot = false, missed = false, acted = false, secret = false, vague = false, defence = false } = options;
  /** Слово для тренера и для бота. О боте говорим «соперник»: имя пришлось бы склонять, а род — угадывать. */
  const me: Me = (coach, rival) => (bot ? rival : coach);
  const take = acted ? "забираю" : me("я могу забрать", "соперник может забрать");
  /** Одна и та же мысль с разных сторон: ошибся ученик, тренер или бот. */
  const say: Say = (aboutPlayer, aboutCoach, aboutBot) => (by === "player" ? aboutPlayer : me(aboutCoach, aboutBot));
  const move = moveFromUci(fenBefore, uci)!;
  const us = move.color;
  const them = other(us);
  const fenAfter = move.after;
  const danger: string[] = [];
  const chances: string[] = [];
  const reply = after.lines[0];
  let refutation: SquareArrow | null = null;

  if (reply?.pv.length) {
    const replyMove = moveFromUci(fenAfter, reply.pv[0])!;
    const arrow: SquareArrow = { from: replyMove.from, to: replyMove.to, kind: "threat" };
    const motifs = moveMotifs(fenAfter, reply.pv[0])!;
    const outcome = lineOutcome(fenAfter, reply.pv, them);
    const { swing } = outcome;
    const spoken = `${spokenMove(replyMove)}${motifs.check ? " с шахом" : ""}`;
    const yours = `Ты можешь ответить: ${spoken}`;
    const answer = say(`${acted ? "Мой ответ" : me("Я отвечу", "Соперник может ответить")}: ${spoken}`, yours, yours);
    if (reply.mate !== null && reply.mate > 0) {
      const mate = mateWords(reply.mate);
      const done = reply.mate === 1 ? `Мой ответ: ${spokenMove(replyMove)}. Это мат.` : `${answer}. Дальше ${mateWords(reply.mate - 1)}.`;
      danger.push(say(
        acted ? done : `Теперь у ${me("меня", "соперника")} есть ${mate}.`,
        `Тут я зевнул: теперь у тебя есть ${mate}.`,
        `Соперник зевает: теперь у тебя есть ${mate}.`,
      ));
    } else if (replyMove.captured && motifs.captureGain >= 1 && swing >= 1) {
      const victim = PIECE[replyMove.captured];
      // При взятии на проходе пешка стоит не там, куда приходит взявшая.
      const spot = (replyMove.isEnPassant() ? replyMove.to[0] + replyMove.from[1] : replyMove.to) as Square;
      const name = `${victim.nom} ${spot}`;
      const it = victim.fem ? "её" : "его";
      const byWhom = `${PIECE[replyMove.piece].ins}${motifs.check ? " с шахом" : ""}`;
      const wasHanging = hangingPieces(fenBefore, us).some((p) => p.square === spot);
      const undefended = new Chess(fenAfter).attackers(spot, us).length === 0;
      const stays = new Chess(fenBefore).attackers(spot, us).length === 0 ? "стоит" : "остаётся";
      if (move.to === spot) {
        danger.push(say(
          `${cap(name)} попадает под бой: ${take} ${it} ${byWhom}.`,
          `Я подставил ${victim.acc} ${spot}: ${it} можно забрать ${byWhom}.`,
          `Соперник подставляет ${victim.acc} ${spot}: ${it} можно забрать ${byWhom}.`,
        ));
      } else if (wasHanging) {
        danger.push(say(
          `${cap(name)} под боем, и этот ход ${it} не спасает: ${acted ? take : me("я могу взять", "соперник может взять")} ${it} ${byWhom}.`,
          `Я не заметил, что ${name} под боем: ${it} можно забрать ${byWhom}.`,
          `Соперник не замечает, что ${name} под боем: ${it} можно забрать ${byWhom}.`,
        ));
      } else if (undefended) {
        danger.push(say(
          `${stays === "стоит" ? cap(name) : `После этого хода ${name}`} ${stays} без защиты: ${take} ${it} ${byWhom}.`,
          `Тут я ошибся: ${name} ${stays} без защиты, и ${it} можно забрать ${byWhom}.`,
          `Соперник ошибается: ${name} ${stays} без защиты, и ${it} можно забрать ${byWhom}.`,
        ));
      } else {
        danger.push(say(
          `После этого хода ${me("я выигрываю материал: забираю", "соперник выигрывает материал: забирает")} ${victim.acc} ${replyMove.to} ${byWhom}.`,
          `Тут я теряю материал: ${victim.acc} ${replyMove.to} можно забрать ${byWhom}.`,
          `Соперник теряет материал: ${victim.acc} ${replyMove.to} можно забрать ${byWhom}.`,
        ));
      }
    } else if (motifs.fork.length && swing >= 1) {
      const piece = PIECE[replyMove.piece];
      const where = `${piece.nom} на ${replyMove.to} ${acted ? "нападает" : "нападёт"} сразу на ${listPieces(motifs.fork)}`;
      const fork = `вилку: ${piece.fem ? "твоя" : "твой"} ${where}.`;
      danger.push(say(`${acted ? "Это вилка" : `У ${me("меня", "соперника")} появляется вилка`}: ${where}.`, `Я пропустил ${fork}`, `Соперник пропускает ${fork}`));
    } else if (motifs.skewer && swing >= 2) {
      const line = `${at(motifs.skewer.front)} и ${at(motifs.skewer.behind)} стоят на одной линии`;
      const strike = "и ты можешь ударить сквозь них.";
      danger.push(say(
        `Твои ${line}, и ${acted ? "я бью" : me("я могу ударить", "соперник может ударить")} сквозь них.`,
        `Мои ${line}, ${strike}`,
        `У соперника ${line}, ${strike}`,
      ));
    } else if (motifs.pin && swing >= 2) {
      const pinned = at(motifs.pin.front, "acc");
      const pinning = `Ты можешь связать ${pinned} и потом выиграть материал.`;
      danger.push(say(`${acted ? `Я связываю ${pinned} и потом выиграю` : `${me("Я могу", "Соперник может")} связать ${pinned} и потом выиграть`} материал.`, pinning, pinning));
    } else if (outcome.promotes) {
      danger.push(`${answer}, и ${say(me("моя пешка пройдёт", "потом провести пешку"), "твоя пешка пройдёт", "твоя пешка пройдёт")} в ферзи.`);
    } else if (motifs.discovered.some((p) => p.type === "k") && swing >= 2) {
      const reward = gainWords(outcome);
      const open = `Ты можешь ответить: ${spokenMove(replyMove)}. Это вскрытый шах, а дальше можно выиграть ${reward}.`;
      danger.push(say(
        `${acted ? "Мой ответ" : me("Я отвечу", "Соперник может ответить")}: ${spokenMove(replyMove)}. Это вскрытый шах, а дальше ${me("я выиграю", "соперник выиграет")} ${reward}.`,
        open, open,
      ));
    } else if (motifs.discovered.length && swing >= 2) {
      danger.push(`${answer}. Откроется линия, и под боем ${motifs.discovered.length > 1 ? "окажутся" : "окажется"} ${listPieces(motifs.discovered, "nom")}.`);
    } else if (weakSpots(fenAfter, replyMove).length > 1 && swing >= 1) {
      danger.push(`${answer}, и под боем сразу ${listPieces(weakSpots(fenAfter, replyMove), "nom")}.`);
    } else if (swing >= 2) {
      danger.push(`${answer}, и потом ${say(me("выиграю", "выиграть"), "выиграть", "выиграть")} ${gainWords(outcome)}.`);
    }
    if (danger.length) refutation = arrow;
  }

  const best = before.lines[0];
  if (!secret && best?.pv.length && best.pv[0] !== uci) {
    const chance = lineOutcome(fenBefore, best.pv, us);
    const bestMotifs = moveMotifs(fenBefore, best.pv[0])!;
    // Сделанный ход мог выиграть то же самое: тогда упрекать не в чем.
    const extra = chance.swing - lineOutcome(fenBefore, [uci, ...(reply?.pv ?? [])], us).swing;
    const takes = bestMotifs.move.captured && bestMotifs.captureGain >= 1 && chance.swing >= 1 && extra >= 1;
    const pawn = bestMotifs.move.captured === "p";
    const { to, from, captured } = bestMotifs.move;
    /** Что можно было забрать. При взятии на проходе пешка стоит не там, куда пойдёт взявшая. */
    const prey = captured && { type: captured, square: (bestMotifs.move.isEnPassant() ? to[0] + from[1] : to) as Square };
    if (best.mate !== null && best.mate > 0 && best.mate <= FAR_MATE) {
      const mate = mateWords(best.mate);
      chances.push(say(`В этой позиции был ${mate}.`, `У меня был ${mate}, но я его не увидел.`, `У соперника был ${mate}, но этот ход его упускает.`));
    } else if (move.promotion && move.from === bestMotifs.move.from && move.to === bestMotifs.move.to) {
      chances.push(say("Превращать пешку стоило в другую фигуру.", "Превращать пешку мне стоило в другую фигуру.", "Превращать пешку сопернику стоило в другую фигуру."));
    } else if (takes && move.captured && move.to === bestMotifs.move.to) {
      chances.push(say("Забрать здесь стоило по-другому.", "Забрать здесь мне стоило по-другому.", "Забрать здесь сопернику стоило по-другому."));
    } else if (takes && prey && vague) {
      chances.push(`Одну из ${me(pawn ? "моих пешек" : "моих фигур", pawn ? "пешек соперника" : "фигур соперника")} можно было выгодно забрать.`);
    } else if (takes && prey && move.captured) {
      chances.push(say(
        `Выгоднее было забрать ${me(owned("мо", prey), `у соперника ${PIECE[prey.type].acc} ${prey.square}`)}.`,
        `Мне выгоднее было забрать ${owned("тво", prey)}.`,
        `Сопернику выгоднее было забрать ${owned("тво", prey)}.`,
      ));
    } else if (takes && prey) {
      chances.push(say(
        me(`${cap(owned("мо", prey))} можно было выгодно забрать.`, `У соперника можно было выгодно забрать ${PIECE[prey.type].acc} ${prey.square}.`),
        `Я не заметил, что могу выгодно забрать ${owned("тво", prey)}.`,
        `${cap(owned("тво", prey))} можно было выгодно забрать.`,
      ));
    } else if (bestMotifs.fork.length && chance.swing >= 1 && extra >= 1) {
      chances.push(say(
        `Здесь был ход с вилкой: сразу на две ${me("мои фигуры", "фигуры соперника")}.`,
        "Здесь у меня была вилка, но я её не увидел.",
        "Здесь у соперника была вилка, но этот ход её упускает.",
      ));
    } else if (chance.promotes && !move.promotion) {
      chances.push(say("Здесь твоя пешка могла пройти в ферзи.", "Здесь моя пешка могла пройти в ферзи.", "Здесь пешка соперника могла пройти в ферзи."));
    } else if (chance.swing >= 2 && extra >= 2) {
      chances.push(say(`Здесь можно было выиграть ${gainWords(chance)}.`, `Здесь я мог выиграть ${gainWords(chance)}.`, `Здесь соперник мог выиграть ${gainWords(chance)}.`));
    } else if (danger.length === 0 && leftHanging(fenBefore, move)) {
      chances.push(say(
        "Одна из твоих фигур была под боем, и ей нужна помощь.",
        "Одна из моих фигур была под боем, а я ей не помог.",
        "Одна из фигур соперника была под боем и осталась без помощи.",
      ));
    }
  }

  const notes = missed ? [...chances, ...danger] : [...danger, ...chances];
  const spokenReply = acted && !danger.length && reply?.pv.length ? `Мой ответ: ${withCheck(moveFromUci(fenAfter, reply.pv[0])!)}.` : null;
  if (secret && spokenReply) notes.push(`${spokenReply} ${defence ? `После него ${standing(reply!, me)[0]}.` : "Большого выигрыша не получилось."}`);
  else if (notes.length === 0) {
    const quiet = quietMistake(fenBefore, uci, after, say, me);
    notes.push(quiet);
    // «Мне играть легче» — ещё не объяснение: добавляем, чем был полезен ход посильнее.
    const useful = quiet.includes("ответ: ") && !vague && by === "player" && best?.pv.length && best.pv[0] !== uci && quietChance(fenBefore, best.pv[0], me);
    if (useful) notes.push(useful);
  }
  // Ход тренера уже на доске, и о нём нужно сказать.
  if (spokenReply && !notes.some((note) => note.includes("ответ: "))) notes.splice(1, 0, spokenReply);
  return { notes, refutation };
}

/** Стрелки, которые показывают, на что нацелен ход тренера. */
export function ideaArrows(fenBefore: string, uci: string): SquareArrow[] {
  const motifs = moveMotifs(fenBefore, uci);
  if (!motifs) return [];
  const targets = motifs.fork.length ? motifs.fork : motifs.pin ? [motifs.pin.behind] : motifs.attacks ? [motifs.attacks] : [];
  return targets.slice(0, 3).map((target) => ({ from: motifs.move.to, to: target.square, kind: "idea" }));
}

export type Punishment = {
  /** Сильнейший ответ: тренер сразу делает его на доске. */
  reply: Move;
  /** Почему ход плохой. Ответ уже сделан, и слова об этом знают. */
  notes: string[];
  /** Что будет дальше: на что напали или что заберут следующим ходом. */
  arrows: SquareArrow[];
};

/** Чем тренер наказывает ошибку ученика. null — ответа нет: партия закончилась самим ходом. */
export function punish(fenBefore: string, uci: string, before: Analysis, after: Analysis, options: Pick<MistakeOptions, "missed" | "secret" | "defence"> = {}): Punishment | null {
  const line = after.lines[0]?.pv ?? [];
  const [reply, escape, next] = lineToMoves(moveFromUci(fenBefore, uci)!.after, line, 3);
  if (!reply) return null;
  const { notes } = explainMistake(fenBefore, uci, before, after, { ...options, acted: true });
  const ideas = ideaArrows(reply.before, line[0]);
  // Стрелка на пустое поле непонятна: забрать должны то, что уже там стоит.
  const follows = !ideas.length && !reply.captured && next && ((next.captured && next.to !== escape.to) || next.san.includes("#"));
  return { reply, notes, arrows: follows ? [{ from: next.from, to: next.to, kind: "threat" }] : ideas };
}

/** Фигура была под боем и после хода там и осталась. */
export const leftHanging = (fen: string, move: Move): boolean => {
  const still = new Set(hangingPieces(move.after, move.color).map((p) => p.square));
  return hangingPieces(fen, move.color).some((p) => p.gain >= 2 && still.has(p.square === move.from ? move.to : p.square));
};

/** Что ещё, кроме крупных фигур, оказалось под ударом после ответа: слабые пешки тоже теряются. */
function weakSpots(fen: string, move: Move): Placed[] {
  const already = new Set(targetsOf(new Chess(fen), move.from).map((p) => p.square));
  return targetsOf(new Chess(move.after), move.to).filter((p) => p.type !== "k" && !already.has(p.square) && exchangeGain(move.after, p.square, move.color) > 0);
}

/** Чем был полезен лучший ход, если он ничего не выигрывал. Сам ход не называем. */
function quietChance(fen: string, uci: string, me: Me): string | null {
  const { move, castles, rescues, attacks, check, develops } = moveMotifs(fen, uci)!;
  if (castles) return "Полезнее было спрятать короля.";
  if (rescues) return `Сначала стоило помочь фигуре под боем: это ${at(rescues)}.`;
  if (attacks) return `Здесь можно было напасть на ${me(owned("мо", attacks), at(attacks, "acc"))}.`;
  if (check) return "Здесь был полезный шах.";
  if (develops) return "Полезнее было вывести новую фигуру.";
  return move.captured ? "Здесь был полезный размен." : null;
}

/** Материал никто не выигрывает: говорим о развитии, короле или о том, у кого теперь лучше. */
function quietMistake(fenBefore: string, uci: string, after: Analysis, say: Say, me: Me): string {
  const chess = new Chess(fenBefore);
  const { move, develops, castles } = moveMotifs(fenBefore, uci)!;
  const waiting = undevelopedMinors(chess, move.color).length;
  const rights = chess.getCastlingRights(move.color);
  const queens = piecesOf(chess, other(move.color)).some((p) => p.type === "q");
  const reply = after.lines[0];
  const answered = reply?.pv.length ? moveFromUci(move.after, reply.pv[0]) : null;
  // Взятие или шах в ответ говорят об ошибке больше, чем общие правила.
  const forced = Boolean(answered && (answered.captured || answered.san.includes("+")));
  if (!forced && gamePhase(chess) === "opening" && waiting >= 2 && !develops && !castles) {
    const pieces = `${waiting} ${plural(waiting, "фигура", "фигуры", "фигур")} ещё не вышли в игру`;
    return say(`Ход теряет время: ${pieces}.`, `Тут я теряю время: ${pieces}.`, `Соперник теряет время: ${pieces}.`);
  }
  const early = queens && gamePhase(chess) !== "endgame" && (rights.k || rights.q);
  if (early && move.piece === "k" && !castles) {
    return say(
      "Король сделал ход, и рокировки больше не будет.",
      "Мой король сделал ход, и рокировки у меня больше не будет.",
      "Король соперника сделал ход, и рокировки у него больше не будет.",
    );
  }
  if (!forced && !develops && early && !castles) {
    return say(
      "Король всё ещё в центре. Пора подумать о рокировке.",
      "Мой король застрял в центре, а я не спешу его спрятать.",
      "Король соперника застрял в центре, а рокировки всё нет.",
    );
  }
  if (!answered) return say("Этот ход упускает часть твоих шансов.", "Этот ход упускает часть моих шансов.", "Этот ход упускает часть шансов соперника.");
  const [mine, yours] = standing(reply, me);
  const answer = withCheck(answered);
  const strong = `Твой сильный ответ: ${answer}. После него ${yours}.`;
  return say(`${me("Мой сильный ответ", "Сильный ответ")}: ${answer}. После него ${mine}.`, strong, strong);
}

/** У кого теперь лучше: если отвечает соперник и если ученик. */
function standing(reply: EngineLine, me: Me): [string, string] {
  const points = expectedPoints(reply);
  const level = points >= 0.93 ? 0 : points >= 0.72 ? 1 : points >= 0.57 ? 2 : 3;
  const of = me("у меня", "у соперника");
  const mine = [`${of} выигранная позиция`, `${of} заметное преимущество`, `${me("мне", "сопернику")} играть легче`, "твоё преимущество уменьшится"];
  const yours = ["у тебя выигранная позиция", "у тебя заметное преимущество", "тебе играть легче", me("моё преимущество уменьшится", "преимущество соперника уменьшится")];
  return [mine[level], yours[level]];
}

export type Threat = { text: string; arrow: SquareArrow };

/** Чем грозит тренер: что он сделал бы, если бы мог пойти ещё раз. */
export function threatPosition(fen: string): string | null {
  const chess = new Chess(fen);
  if (chess.isCheck() || chess.isGameOver()) return null;
  const flipped = withTurn(fen, other(chess.turn()));
  return flipped && !flipped.isGameOver() ? flipped.fen() : null;
}

export function describeThreat(fen: string, analysis: Analysis): Threat | null {
  const line = analysis.lines[0];
  if (!line?.pv.length) return null;
  const move = moveFromUci(fen, line.pv[0]);
  const motifs = move && moveMotifs(fen, line.pv[0]);
  if (!move || !motifs) return null;
  const arrow: SquareArrow = { from: move.from, to: move.to, kind: "threat" };
  if (line.mate !== null && line.mate > 0 && line.mate <= 3) {
    return { text: `Я угрожаю поставить ${mateWords(line.mate)}.`, arrow };
  }
  if (lineSwing(fen, line.pv, move.color) < 2) return null;
  // Фигуру, которая грозит, саму можно забрать: важнее это, а не угроза.
  if (exchangeGain(fen, move.from, other(move.color)) >= 3) return null;
  if (motifs.captureGain >= 2) {
    return { text: `Я угрожаю забрать ${PIECE[move.captured!].acc} ${move.to}.`, arrow };
  }
  if (motifs.fork.length) {
    return { text: `Я готовлю вилку: ${spokenMove(move)} с нападением на ${listPieces(motifs.fork)}.`, arrow };
  }
  return null;
}

export type FactsInput = {
  fen: string;
  playerColor: Color;
  opening: string | null;
  /** Шансы игрока в текущей позиции. */
  playerPoints: number;
  player?: {
    fenBefore: string;
    uci: string;
    cls: MoveClass;
    before: Analysis;
    mistake: Mistake | null;
    /** Ход тренера перед этим: по нему видно ответное взятие. */
    previous?: Move | null;
  };
  /** loss — сколько шансов тренер этим ходом отдал. Нет — ещё не посчитано. */
  coach?: { fenBefore: string; uci: string; threat: Threat | null; loss?: number };
  paused: boolean;
  hard?: boolean;
  style?: Style;
};

export function buildFacts(input: FactsInput): TurnFacts {
  const chess = new Chess(input.fen);
  let player: TurnFacts["player"] = null;
  let secret: TurnFacts["secret"] = null;
  const played = input.player ? moveFromUci(input.player.fenBefore, input.player.uci)! : null;
  const answer = input.coach ? moveFromUci(input.coach.fenBefore, input.coach.uci)! : null;
  /** Что забрали предыдущим ходом на том же поле. */
  const takenOn = (last: Move | null | undefined, now: Move) => (last?.captured && last.to === now.to ? last.captured : undefined);
  if (input.player && played) {
    const { fenBefore, uci, cls, before, mistake, previous } = input.player;
    const move = played;
    const best = before.lines[0]?.pv[0] ? moveFromUci(fenBefore, before.lines[0].pv[0]) : null;
    const differs = best !== null && best.san !== move.san;
    player = {
      move: spokenMove(move),
      cls,
      notes: mistake?.notes ?? moveNotes(moveMotifs(fenBefore, uci)!, {
        sound: cls === "brilliant",
        retaken: answer ? Boolean(answer.captured && answer.to === move.to) : undefined,
        lost: takenOn(previous, move),
      }),
      better: differs && cls === "inaccuracy" ? spokenMove(best) : null,
      slip: (cls === "inaccuracy" && Boolean(mistake)) || undefined,
    };
    if (input.paused && differs) secret = { piece: best.piece, to: best.to };
  }
  return {
    phase: gamePhase(chess),
    moveNumber: chess.moveNumber(),
    playerColor: input.playerColor,
    opening: input.opening,
    board: describeBoard(input.fen),
    evaluation: evaluationWords(input.playerPoints),
    player,
    coach: input.coach && answer
      ? {
          move: withCheck(answer),
          notes: ownNotes(moveMotifs(input.coach.fenBefore, input.coach.uci)!, { loss: input.coach.loss, points: 1 - input.playerPoints, style: input.style, lost: takenOn(played, answer) }),
          threat: input.coach.threat?.text ?? null,
        }
      : null,
    paused: input.paused,
    hard: input.hard,
    lost: input.playerPoints < HOPELESS || undefined,
    style: input.style,
    secret,
  };
}

export const pointsFor = (color: Color, turn: Color, analysis: Analysis): number => {
  const line = analysis.lines[0];
  if (!line) return 0.5;
  const points = expectedPoints(line);
  return color === turn ? points : 1 - points;
};

export type { Square };
