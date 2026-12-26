import type { Move } from "chess.js";
import { moveFromUci } from "../chess/notation";
import type { OpeningBook } from "../chess/openings";
import { isBad } from "../engine/classify";
import type { UciEngine } from "../engine/uci";
import { judgeMove } from "./judge";
import { fenBefore, replay } from "./review";
import type { MoveRecord, SavedGame } from "./types";

type Moves = Pick<SavedGame, "moves" | "startFen" | "bot">;
type Options = { engine: UciEngine; book: OpeningBook; signal?: AbortSignal };

/** Для отчёта нужны и ходы тренера. Ходов много, поэтому смотрим быстрее, чем в партии. */
const LOOK = { multiPv: 3, depth: 13, movetime: 250 } as const;
const REPLY = { depth: 13, movetime: 150 } as const;

export const isWhiteMove = (game: Moves, index: number): boolean => fenBefore(game, index).split(" ")[1] === "w";

/** Номера ходов, которые ещё не оценены. Ошибка без объяснения тоже считается неоценённой. */
export const ungraded = (game: Moves): number[] =>
  game.moves.flatMap((move, index) => (move.cls && (!isBad(move.cls) || move.notes?.length) ? [] : [index]));

/** Оценивает один ход любой стороны. */
export async function gradeMove(game: Moves, index: number, { engine, book, signal }: Options): Promise<MoveRecord> {
  const record = game.moves[index];
  const fen = fenBefore(game, index);
  const white = isWhiteMove(game, index);
  const played = (i: number): Move | null => (i < 0 ? null : moveFromUci(fenBefore(game, i), game.moves[i].uci));
  const own = game.moves[index - 2];
  const judgement = await judgeMove({
    engine, book, signal, reply: REPLY, by: record.by, bot: Boolean(game.bot),
    fenBefore: fen,
    move: played(index)!,
    before: await engine.analyse(fen, { ...LOOK, signal }),
    previous: played(index - 1),
    previousPoints: own ? (white ? own.white : 1 - own.white) : null,
    // Кончиться партия может только последним ходом.
    position: index === game.moves.length - 1 ? replay(game) : undefined,
  });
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
