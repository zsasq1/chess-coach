import type { Move } from "chess.js";
import { toUci } from "@/lib/chess/notation";
import type { OpeningBook } from "@/lib/chess/openings";
import { moveMotifs } from "@/lib/chess/tactics";
import { moveNotes } from "@/lib/coach/facts";
import { CLASS_LABEL, type MoveClass } from "@/lib/engine/classify";
import type { Analysis, UciEngine } from "@/lib/engine/uci";
import { judgeMove } from "@/lib/game/judge";
import { signedScore } from "@/lib/game/report";

/** Ход засчитывается, если он почти не уступает лучшему. */
const ENOUGH = 0.05;
/** Здесь важна сила хода, а не то, встречается ли он в книгах. */
const NO_BOOK: OpeningBook = { has: () => false, name: () => null };

export type Verdict = {
  good: boolean;
  cls: MoveClass;
  title: string;
  text: string;
  white: number;
  score: string;
};

/** Оценивает новую попытку ученика. was — оценка после хода, который был в партии. */
export async function judgeRetry({
  engine, fen, move, before, best, was, bot, signal,
}: {
  engine: UciEngine;
  fen: string;
  move: Move;
  before: Analysis;
  best: string | null;
  was: string;
  /** Соперник — бот или друг. */
  bot: boolean;
  signal: AbortSignal;
}): Promise<Verdict> {
  const uci = toUci(move);
  const { cls: judged, loss, after, score: plain, mistake } = await judgeMove({
    engine, fenBefore: fen, move, before, previous: null, previousPoints: null, book: NO_BOOK, bot, signal,
  });
  // «Неточность» при такой малой потере значит одно: отдана фигура, хотя партия и так решена.
  const good = uci === best || (loss < ENOUGH && judged !== "inaccuracy");
  const cls = uci === best && loss >= ENOUGH ? "best" : judged;
  const white = move.color === "w" ? after : 1 - after;
  const score = signedScore({ white, score: plain });
  if (!good) {
    const why = mistake?.notes[0] ?? "Ход неплохой, но есть заметно сильнее.";
    return { good, cls, white, score, title: `Не совсем: ${CLASS_LABEL[cls].toLowerCase()}`, text: `${why} Попробуй ещё раз.` };
  }
  const [note] = moveNotes(moveMotifs(fen, uci)!);
  const change = plain === "мат" || score === was ? null : `Оценка теперь ${score}, а в партии была ${was}.`;
  return {
    good, cls, white, score,
    title: uci === best || cls === "best" ? "Верно, это лучший ход!" : "Верно, ход почти лучший!",
    text: [note, change].filter(Boolean).join(" "),
  };
}
