import { LESSON_GOAL } from "../game/levels";

/** Прогресс тренажёра «Что задумал соперник?»: позиции каждой ступени, решённые без ошибок. */
export type ThreatsProgress = { solved: string[][] };
export const NO_THREATS: ThreatsProgress = { solved: [] };

export function solveThreat({ solved }: ThreatsProgress, step: number, id: string): ThreatsProgress {
  const next = Array.from({ length: Math.max(solved.length, step + 1) }, (_, i) => solved[i] ?? []);
  next[step] = [...next[step].filter((old) => old !== id), id];
  return { solved: next };
}

/** Какую ступень открыть: самую высокую из начатых, а если она пройдена — следующую. */
export function suggestThreats(counts: number[]): number {
  const started = Math.max(0, counts.findLastIndex((count) => count > 0));
  const open = counts.findIndex((count, step) => step >= started && count < LESSON_GOAL);
  return open === -1 ? started : open;
}

/** Строка под названием в списке. null — ещё нечего показать. */
export const threatsNote = ({ solved }: ThreatsProgress): string | null => (solved.flat().length ? `Решено: ${solved.flat().length}` : null);
