import { Chess, type Move } from "chess.js";
import { positionKey, toUci } from "../chess/notation";
import type { OpeningBook } from "../chess/openings";
import { VALUE } from "../chess/pieces";
import { moveMotifs } from "../chess/tactics";
import { explainMistake, type Mistake } from "../coach/facts";
import { BLUNDER_LOSS, classifyMove, isBad, moveLoss, type MoveClass } from "../engine/classify";
import { expectedPoints, flipScore, formatScore, type Score } from "../engine/score";
import type { Analysis, SearchOptions, UciEngine } from "../engine/uci";
import type { NewPuzzle } from "./types";

/** Анализ позиции, в которой думает игрок. */
export const THINK = { multiPv: 4, depth: 15, movetime: 1500 } as const;
const REPLY = { depth: 14, movetime: 900 } as const;

export type Judgement = {
  cls: MoveClass;
  loss: number;
  /** Шансы игрока после хода. */
  after: number;
  score: string;
  bestUci: string | null;
  mistake: Mistake | null;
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
};

function finalScore(chess: Chess): Score | null {
  if (chess.isCheckmate()) return { cp: null, mate: 1 };
  return chess.isGameOver() ? { cp: 0, mate: null } : null;
}

export async function judgeMove(input: JudgeInput): Promise<Judgement> {
  const { engine, fenBefore, move, before, previous, previousPoints, book, signal, reply: limits = REPLY } = input;
  const uci = toUci(move);
  const position = new Chess(move.after);
  const final = finalScore(position);
  const reply: Analysis = final
    ? { fen: move.after, best: null, lines: [] }
    : await engine.analyse(move.after, { ...limits, signal });

  const top = before.lines[0];
  const known = before.lines.find((line) => line.pv[0] === uci);
  const score: Score = final ?? known ?? (reply.lines[0] ? flipScore(reply.lines[0]) : { cp: 0, mate: null });
  const beforePoints = top ? expectedPoints(top) : 0.5;
  const isMate = position.isCheckmate();
  const after = isMate ? 1 : expectedPoints(score);
  const isBest = isMate || top?.pv[0] === uci;
  const motifs = moveMotifs(fenBefore, uci)!;
  const second = before.lines.find((line) => line.pv[0] !== uci && line !== top) ?? null;

  const summary = { before: beforePoints, after, isBest };
  const cls = classifyMove({
    ...summary,
    secondBest: isBest && second ? expectedPoints(second) : null,
    legalMoves: new Chess(fenBefore).moves().length,
    inBook: book.has(positionKey(move.after)),
    isSacrifice: VALUE[move.piece] >= 3 && motifs.sacrifice >= 2 && !isMate,
    isRecapture: Boolean(previous?.captured && move.captured && previous.to === move.to),
    opponentLoss: previousPoints === null ? 0 : Math.max(0, beforePoints - previousPoints),
  });
  const loss = moveLoss(summary);
  const mistake = isBad(cls) ? explainMistake(fenBefore, uci, before, reply) : null;
  return {
    cls,
    loss,
    after,
    score: isMate ? "мат" : formatScore(score),
    bestUci: top?.pv[0] ?? null,
    mistake,
    puzzle: mistake && loss >= BLUNDER_LOSS ? puzzleFrom(fenBefore, move, before, mistake) : null,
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
