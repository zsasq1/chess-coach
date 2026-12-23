import { gameAccuracy } from "../engine/score";
import type { MoveRecord } from "./types";

/**
 * «Точность → уровень» по партиям, где соперники известной силы играли между собой: scripts/calibrate-rating.mts.
 * Уровни те же, что у тренера на сайте.
 */
export const LEVEL_BY_ACCURACY: [accuracy: number, level: number][] = [
  [25, 100], [37, 400], [43, 600], [50, 800], [57, 1000], [66, 1200], [75, 1400], [82, 1600], [87, 1800], [90, 2000], [97, 2400],
];
const ENOUGH = 6;

/** Точность там, где партия ещё не решена. В выигранной и проигранной позиции легко не ошибаться, а первые ходы — из книги. */
export function fightAccuracy(moves: MoveRecord[], side: MoveRecord["by"], isWhite: boolean): number | null {
  const own = moves.filter((move) => move.by === side && move.cls && move.cls !== "book" && move.cls !== "forced");
  const points = (move: MoveRecord) => (isWhite ? move.white : 1 - move.white);
  const open = own.filter((move) => points(move) < 0.9 && points(move) + (move.loss ?? 0) > 0.1);
  // Всё решилось сразу: судим по остальной партии.
  const list = open.length >= ENOUGH ? open : own.length >= 2 * ENOUGH ? own : [];
  return gameAccuracy(list.map((move) => move.loss ?? 0));
}

/** Примерный рейтинг, на который похожа игра, 100–2400. Слишком короткая партия его не даёт. */
export function ratingFor(accuracy: number | null): number | null {
  if (accuracy === null) return null;
  const next = LEVEL_BY_ACCURACY.findIndex(([edge]) => edge >= accuracy);
  if (next === 0) return LEVEL_BY_ACCURACY[0][1];
  if (next === -1) return LEVEL_BY_ACCURACY.at(-1)![1];
  const [[a, low], [b, high]] = LEVEL_BY_ACCURACY.slice(next - 1, next + 1);
  return Math.round((low + ((accuracy - a) / (b - a)) * (high - low)) / 50) * 50;
}
