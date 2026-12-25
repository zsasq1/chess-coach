/** Прогресс «Тренажёра доски»: лучший результат в каждом упражнении. */
export type BoardProgress = { best: Record<string, { misses: number; seconds: number }> };
export const NO_BOARD: BoardProgress = { best: {} };

/** Строка под названием в списке. null — ещё нечего показать. */
export const boardNote = ({ best }: BoardProgress): string | null => (Object.keys(best).length ? `Пройдено упражнений: ${Object.keys(best).length}` : null);
