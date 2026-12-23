import type { LessonPuzzle } from "../lessons";

export type LevelPuzzle = LessonPuzzle & { theme: string };
type File<T> = () => Promise<{ default: T }>;

/** Каждый разряд лежит в своём файле: пять уровней по двадцать задач. Телефон загружает только нужный. */
const FILES: File<LevelPuzzle[][]>[] = [
  () => import("./rank-1.json"),
  () => import("./rank-2.json"),
  () => import("./rank-3.json"),
  () => import("./rank-4.json"),
  () => import("./rank-5.json"),
  () => import("./rank-6.json"),
  () => import("./rank-7.json"),
  () => import("./rank-8.json"),
];

export const loadRank = async (rank: number): Promise<LevelPuzzle[][]> => (await FILES[rank]()).default;

/** Задачи для подбора уровня: всех рейтингов понемногу. */
export const loadPlacement = async (): Promise<LevelPuzzle[]> => (await import("./placement.json")).default;
