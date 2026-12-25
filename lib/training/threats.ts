/** Прогресс тренажёра «Что задумал соперник?»: решённые позиции. */
export type ThreatsProgress = { solved: string[] };
export const NO_THREATS: ThreatsProgress = { solved: [] };

/** Строка под названием в списке. null — ещё нечего показать. */
export const threatsNote = ({ solved }: ThreatsProgress): string | null => (solved.length ? `Решено: ${solved.length}` : null);
