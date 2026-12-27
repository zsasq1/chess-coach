import type { Move } from "chess.js";
import { moveFromUci } from "../chess/notation";
import type { OpeningBook } from "../chess/openings";
import { isBad } from "../engine/classify";
import type { SearchOptions, UciEngine } from "../engine/uci";
import { judgeMove, type Judgement } from "./judge";
import { coachWatched, fenBefore, replay } from "./review";
import type { MoveRecord, SavedGame } from "./types";

type Moves = Pick<SavedGame, "moves" | "startFen" | "bot" | "friend">;
type Options = {
  engine: UciEngine;
  book: OpeningBook;
  signal?: AbortSignal;
  /** Уступать движок всем остальным. */
  background?: boolean;
  /** Зевок ученика, из которого выходит задача. */
  onPuzzle?: (puzzle: NonNullable<Judgement["puzzle"]>) => void;
};

/** Для отчёта нужны и ходы тренера. Ходов много, поэтому смотрим быстрее, чем в партии. */
const LOOK = { multiPv: 3, depth: 13, movetime: 250 } as const;
const REPLY = { depth: 13, movetime: 150 } as const;
/** Партию с другом оценивают два устройства, и числа в двух отчётах должны сойтись. Считаем столько же, но не по часам. */
const SAME_LOOK = { multiPv: 3, depth: 13, nodes: 160_000, fresh: true } as const;
const SAME_REPLY = { depth: 13, nodes: 80_000, fresh: true } as const;

export const isWhiteMove = (game: Moves, index: number): boolean => fenBefore(game, index).split(" ")[1] === "w";

/** Номера ходов, которые ещё не оценены. Ошибка без объяснения тоже считается неоценённой. */
export const ungraded = (game: Moves): number[] =>
  game.moves.flatMap((move, index) => (move.cls && (!isBad(move.cls) || move.notes?.length) ? [] : [index]));

/** Оценивает один ход любой стороны. */
export async function gradeMove(game: Moves, index: number, { engine, book, signal, background, onPuzzle }: Options): Promise<MoveRecord> {
  const record = game.moves[index];
  const fen = fenBefore(game, index);
  const white = isWhiteMove(game, index);
  const played = (i: number): Move | null => (i < 0 ? null : moveFromUci(fenBefore(game, i), game.moves[i].uci));
  const own = game.moves[index - 2];
  const limits: { look: SearchOptions; reply: SearchOptions } = game.friend ? { look: SAME_LOOK, reply: SAME_REPLY } : { look: LOOK, reply: REPLY };
  const judgement = await judgeMove({
    engine, book, signal, reply: { ...limits.reply, background }, by: record.by, bot: coachWatched(game),
    fenBefore: fen,
    move: played(index)!,
    before: await engine.analyse(fen, { ...limits.look, background, signal }),
    previous: played(index - 1),
    previousPoints: own ? (white ? own.white : 1 - own.white) : null,
    // Кончиться партия может только последним ходом.
    position: index === game.moves.length - 1 ? replay(game) : undefined,
  });
  if (judgement.puzzle && record.by === "player") onPuzzle?.(judgement.puzzle);
  return {
    ...record,
    cls: judgement.cls,
    loss: Math.round(judgement.loss * 1000) / 1000,
    white: white ? judgement.after : 1 - judgement.after,
    score: judgement.score,
    best: judgement.bestUci ?? undefined,
    notes: judgement.mistake?.notes,
  };
}

/** Дооценивает партию для отчёта. onProgress получает долю готовых ходов, 0…1. */
export async function gradeGame(game: Moves, options: Options & { onProgress?: (share: number) => void }): Promise<MoveRecord[]> {
  const moves = [...game.moves];
  const todo = ungraded(game);
  for (const [done, index] of todo.entries()) {
    options.onProgress?.(done / todo.length);
    moves[index] = await gradeMove({ ...game, moves }, index, options);
  }
  options.onProgress?.(1);
  return moves;
}
