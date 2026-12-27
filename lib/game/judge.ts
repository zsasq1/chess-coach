import { Chess, type Move } from "chess.js";
import { moveFromUci, positionKey, toUci } from "../chess/notation";
import type { OpeningBook } from "../chess/openings";
import { VALUE } from "../chess/pieces";
import { hangingPieces, moveMotifs } from "../chess/tactics";
import { explainMistake, type Mistake } from "../coach/facts";
import { BLUNDER_LOSS, classifyMove, isBad, moveLoss, PAUSE_LOSS, type MoveClass } from "../engine/classify";
import { expectedPoints, flipScore, formatScore, type Score } from "../engine/score";
import type { Analysis, SearchOptions, UciEngine } from "../engine/uci";
import type { MoveRecord, NewPuzzle } from "./types";

/** Анализ позиции, в которой думает игрок. */
export const THINK = { multiPv: 4, depth: 15, movetime: 1500 } as const;
const REPLY = { depth: 14, movetime: 900 } as const;
/** Насколько соблазнительный ход должен быть слабее, чтобы верный считался сложным. */
const TRAP_LOSS = 0.05;

export type Judgement = {
  cls: MoveClass;
  loss: number;
  /** Шансы игрока после хода. */
  after: number;
  score: string;
  bestUci: string | null;
  mistake: Mistake | null;
  /** Как движок видит позицию после ошибки: отсюда тренер берёт ответ. */
  answer: Analysis | null;
  puzzle: Omit<NewPuzzle, "gameId"> | null;
};

type JudgeInput = {
  engine: UciEngine;
  fenBefore: string;
  move: Move;
  before: Analysis;
  previous: Move | null;
  /** Шансы игрока сразу после его прошлого хода. */
  previousPoints: number | null;
  book: OpeningBook;
  signal?: AbortSignal;
  /** Насколько глубоко смотреть позицию после хода. */
  reply?: SearchOptions;
  /** Чей это ход: от этого зависит, кто в объяснении «я», а кто «ты». */
  by?: MoveRecord["by"];
  /** Соперник — бот или друг, а не тренер. */
  bot?: boolean;
  /** Позиция после хода вместе с историей партии: без неё не видно троекратного повторения. */
  position?: Chess;
};

/** Ничья сразу после хода. Движок о ней не знает, и об ошибке говорим сами. */
export function drawWords(position: Chess): string | null {
  if (!position.isDraw()) return null;
  if (position.isStalemate()) return "Это пат: ходить нечем, а шаха нет. Партия сразу кончается ничьей.";
  if (position.isThreefoldRepetition()) return "Позиция повторилась в третий раз, а это сразу ничья.";
  return position.isInsufficientMaterial() ? "Фигур для мата больше не хватает, а это сразу ничья." : "Прошло пятьдесят ходов без взятий и ходов пешками, а это сразу ничья.";
}

function finalScore(chess: Chess): Score | null {
  if (chess.isCheckmate()) return { cp: null, mate: 1 };
  return chess.isGameOver() ? { cp: 0, mate: null } : null;
}

/** Три пешки: столько стоит лёгкая фигура. */
const PIECE_GAIN = 3;
/** На сколько сантипешек лучший ход должен быть сильнее, чтобы потеря была настоящей, а не отбитой тактикой. */
const REAL_DROP = 200;

/** Оценка без потолка: в решённой позиции шансы у всех ходов одинаковые, а фигуры ещё теряются. */
const uncapped = ({ cp, mate }: Score): number => (mate === null ? (cp ?? 0) : Math.sign(mate) * 100_000 - mate);

/** Ход отдал фигуру, не взял её даром или пропустил мат в один ход. */
function isCareless(fen: string, uci: string, best: Score & { pv: string[] }, seen: Score): boolean {
  if (best.mate === 1) return true;
  if (uncapped(best) - uncapped(seen) < REAL_DROP) return false;
  const [played, better] = [moveMotifs(fen, uci)!, moveMotifs(fen, best.pv[0])!];
  const { move } = played;
  const given = (hangingPieces(move.after, move.color)[0]?.gain ?? 0) - (move.captured ? VALUE[move.captured] : 0);
  return given >= PIECE_GAIN || better.captureGain - played.captureGain >= PIECE_GAIN;
}

/** Как ход выглядит на первый взгляд: что забрали минус самое ценное, что теперь можно забрать у нас. */
function glance(fen: string, uci: string): number {
  const move = moveFromUci(fen, uci)!;
  const promoted = move.promotion ? VALUE[move.promotion] - VALUE.p : 0;
  return (move.captured ? VALUE[move.captured] : 0) + promoted - (hangingPieces(move.after, move.color)[0]?.gain ?? 0);
}

/** Ход выглядел заметно хуже другого, а на деле тот слабее. Тем же движком не проверить: он помнит глубокий поиск. */
export function isHardToFind(fen: string, uci: string, lines: Analysis["lines"]): boolean {
  if (lines.length < 2) return false;
  const best = expectedPoints(lines[0]);
  const weaker = (points: number) => best - points >= TRAP_LOSS;
  const others = lines.filter((line) => line.pv[0] !== uci);
  // Чего нет среди лучших ходов, то не сильнее последнего из них.
  const floor = expectedPoints(lines.at(-1)!);
  const seen = new Set(lines.map((line) => line.pv[0]));
  const captures = weaker(floor)
    ? new Chess(fen).moves({ verbose: true }).filter((move) => move.captured && move.captured !== "p").map(toUci).filter((other) => !seen.has(other))
    : [];
  const tempting = [...others.filter((line) => weaker(expectedPoints(line))).map((line) => line.pv[0]), ...captures];
  if (tempting.length === 0) return false;
  const own = glance(fen, uci);
  return tempting.some((other) => glance(fen, other) - own >= 2);
}

export async function judgeMove(input: JudgeInput): Promise<Judgement> {
  const { engine, fenBefore, move, before, previous, previousPoints, book, signal, reply: limits = REPLY, by, bot } = input;
  const uci = toUci(move);
  const position = input.position ?? new Chess(move.after);
  const final = finalScore(position);
  let reply: Analysis | null = final ? { fen: move.after, best: null, lines: [] } : null;
  const look = async (): Promise<Analysis> => (reply ??= await engine.analyse(move.after, { ...limits, signal }));

  const top = before.lines[0];
  const known = before.lines.find((line) => line.pv[0] === uci);
  // Ход уже посчитан вместе с лучшими — второй раз движок не ждём.
  const answer = final || known ? null : (await look()).lines[0];
  const seen: Score = final ?? known ?? (answer ? flipScore(answer) : { cp: 0, mate: null });
  const beforePoints = top ? expectedPoints(top) : 0.5;
  // Жертву, которой учит сам тренер, быстрый поиск иногда принимает за зевок. Такие ходы проверены глубже, верим им.
  const mistaken = top && beforePoints - expectedPoints(seen) >= PAUSE_LOSS && book.taught?.(positionKey(move.after));
  const score = mistaken ? { cp: top.cp, mate: top.mate } : seen;
  const isMate = position.isCheckmate();
  const after = isMate ? 1 : expectedPoints(score);
  // Лучший ход движка может повторить позицию в третий раз: тогда он уже не лучший.
  const isBest = isMate || (top?.pv[0] === uci && (!final || after >= beforePoints));
  const motifs = moveMotifs(fenBefore, uci)!;
  const second = before.lines.find((line) => line.pv[0] !== uci && line !== top) ?? null;

  const summary = { before: beforePoints, after, isBest };
  const rated = {
    ...summary,
    secondBest: isBest && second ? expectedPoints(second) : null,
    legalMoves: new Chess(fenBefore).moves().length,
    inBook: book.has(positionKey(move.after)),
    isSacrifice: VALUE[move.piece] >= 3 && motifs.sacrifice >= 2 && position.moves({ verbose: true }).some((reply) => reply.to === move.to),
    isRecapture: Boolean(previous?.captured && move.captured && previous.to === move.to),
    opponentLoss: previousPoints === null ? 0 : Math.max(0, beforePoints - previousPoints),
    careless: Boolean(top && !isBest && isCareless(fenBefore, uci, top, score)),
  };
  const plain = classifyMove(rated);
  const cls =
    (plain === "best" || plain === "excellent") && !isMate && isHardToFind(fenBefore, uci, before.lines)
      ? classifyMove({ ...rated, isHard: true })
      : plain;
  const loss = moveLoss(summary);
  const drawn = drawWords(position);
  // О неточности обычно хватает намёка, а о потерянной фигуре говорим прямо.
  const slip = rated.careless && cls === "inaccuracy";
  // Пропущенный мат в один ход важнее всего остального.
  const missed = cls === "miss" || (slip && top?.mate === 1);
  if (isBad(cls) || slip) await look();
  const explain = (vague = false): Mistake => (drawn ? { notes: [drawn], refutation: null } : explainMistake(fenBefore, uci, before, reply!, { by, bot, missed, vague }));
  const mistake = isBad(cls) || slip ? explain() : null;
  return {
    cls,
    loss,
    after,
    score: isMate ? "мат" : formatScore(score),
    bestUci: top?.pv[0] ?? null,
    mistake,
    answer: mistake && reply,
    puzzle: mistake && loss >= BLUNDER_LOSS ? puzzleFrom(fenBefore, move, before, explain(true)) : null,
  };
}

/** Зевок становится задачей, только если правильный ответ однозначен. */
export function puzzleFrom(
  fen: string,
  move: Move,
  before: Analysis,
  mistake: Mistake,
): Omit<NewPuzzle, "gameId"> | null {
  const points = before.lines.map((line) => ({ uci: line.pv[0], points: expectedPoints(line) }));
  if (points.length < 2 || points[0].points < 0.25) return null;
  const best = points[0].points;
  const accepted = points.filter((p) => best - p.points <= 0.03);
  const next = points[accepted.length];
  if (accepted.length > 2 || !next || best - next.points < 0.1) return null;
  return {
    fen,
    solution: [accepted[0].uci],
    accepted: accepted.slice(1).map((p) => p.uci),
    played: move.san,
    note: mistake.notes.join(" ").slice(0, 500),
  };
}
