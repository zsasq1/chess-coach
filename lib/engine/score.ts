export type Score = { cp: number | null; mate: number | null };

/**
 * Шансы на победу (0…1) по оценке движка для той же стороны.
 * Формула Lichess: https://lichess.org/page/accuracy
 */
export function expectedPoints(score: Score): number {
  if (score.mate !== null) return score.mate > 0 ? 1 : 0;
  const cp = Math.max(-1000, Math.min(1000, score.cp ?? 0));
  return 1 / (1 + Math.exp(-0.00368208 * cp));
}

const negate = (n: number | null): number | null => (n === null ? null : n === 0 ? 0 : -n);

export const flipScore = (score: Score): Score => ({ cp: negate(score.cp), mate: negate(score.mate) });

/** Точность одного хода в процентах (формула Lichess). */
export function moveAccuracy(loss: number): number {
  const raw = 103.1668 * Math.exp(-0.04354 * loss * 100) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

/** Один грубый зевок не должен обнулять всю партию. */
const FLOOR = 10;

/**
 * Точность партии. Обычное среднее слишком доброе: десять спокойных ходов прячут потерянного ферзя.
 * Поэтому, как на Lichess, берём середину между ним и средним гармоническим, которое ошибок не прощает.
 */
export function gameAccuracy(losses: number[]): number | null {
  if (losses.length === 0) return null;
  const moves = losses.map(moveAccuracy);
  const mean = moves.reduce((sum, value) => sum + value, 0) / moves.length;
  const harmonic = moves.length / moves.reduce((sum, value) => sum + 1 / Math.max(FLOOR, value), 0);
  return Math.round(((mean + harmonic) / 2) * 10) / 10;
}

export function formatScore(score: Score): string {
  if (score.mate !== null) return `М${Math.abs(score.mate)}`;
  const pawns = Math.abs(score.cp ?? 0) / 100;
  return pawns >= 10 ? pawns.toFixed(0) : pawns.toFixed(1);
}
