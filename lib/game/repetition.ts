/** Через сколько дней вернётся задача после каждого верного решения подряд. */
export const INTERVALS_DAYS = [1, 3, 7, 21];

export type Schedule = { stage: number; dueAt: Date; learned: boolean };

export function nextReview(stage: number, solved: boolean, now = new Date()): Schedule {
  if (!solved) return { stage: 0, dueAt: new Date(now.getTime() + 10 * 60_000), learned: false };
  const days = INTERVALS_DAYS[Math.min(stage, INTERVALS_DAYS.length - 1)];
  const next = Math.min(stage + 1, INTERVALS_DAYS.length);
  return { stage: next, dueAt: new Date(now.getTime() + days * 86_400_000), learned: next === INTERVALS_DAYS.length };
}
