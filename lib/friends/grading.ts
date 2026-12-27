import { loadBook, openingOf } from "../chess/openings";
import { api } from "../client";
import { getEngine, resetEngine } from "../engine/browser";
import { gameAccuracy } from "../engine/score";
import { gradeMove, ungraded } from "../game/grade";
import { saveGame } from "../game/save";
import type { MoveRecord, NewPuzzle, SavedGame } from "../game/types";

/**
 * Оценки ходов в партиях с друзьями. Пока идёт партия, движок смотрит ходы по одному, и к её концу отчёт почти готов.
 * До конца партии оценки живут только здесь: их не видно ни на экране, ни в «Партиях», ни в «Задачах».
 */
type Work = {
  game: SavedGame;
  /** Зевки, из которых выйдут задачи. */
  puzzles: Omit<NewPuzzle, "gameId">[];
  /** Ход, который оценивается сейчас. Он один на фон и на открытый отчёт: дважды ничего не считается. */
  step: Promise<void> | null;
  running: boolean;
  /** Движок упал или база дебютов не скачалась. Фон больше не пробует: досчитает отчёт, когда его откроют. */
  broken: boolean;
  /** Когда появился последний ход. */
  movedAt: number;
  saving: Promise<void>;
};
const works = new Map<string, Work>();

/** Ход на доске важнее: сначала он доедет до места, а потом начинается работа. */
const AFTER_MOVE_MS = 400;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Оценки, которые уже есть: повторно пришедшая партия их не теряет. by — потому что с одного устройства могли играть оба. */
export const withGrades = (moves: MoveRecord[], known: MoveRecord[] = []): MoveRecord[] =>
  moves.map((move, i) => (!move.cls && known[i]?.cls && known[i].uci === move.uci && known[i].by === move.by ? known[i] : move));

export const accuracyOf = (moves: MoveRecord[]): number | null =>
  gameAccuracy(moves.filter(({ by, cls }) => by === "player" && cls).map(({ loss }) => loss ?? 0));

function workOn(game: SavedGame): Work {
  const known = works.get(game.id);
  if (known) {
    known.game = { ...game, moves: withGrades(game.moves, known.game.moves) };
    return known;
  }
  const work: Work = { game, puzzles: [], step: null, running: false, broken: false, movedAt: 0, saving: Promise.resolve() };
  works.set(game.id, work);
  return work;
}

async function gradeNext(work: Work, background: boolean): Promise<void> {
  const book = await loadBook();
  const [index] = ungraded(work.game);
  if (index === undefined) return;
  const engine = getEngine();
  try {
    const record = await gradeMove(work.game, index, { engine, book, background, onPuzzle: (puzzle) => work.puzzles.push(puzzle) });
    // Пока движок думал, в партии могли появиться новые ходы.
    work.game = { ...work.game, moves: work.game.moves.map((move, i) => (i === index ? record : move)) };
  } catch (error) {
    // Движок общий: его перезапустил кто-то другой, и ход посчитается заново.
    if (getEngine() !== engine) return;
    // Упавший движок не оживёт. Новый нужен и отчёту, и партии с тренером.
    resetEngine();
    throw error;
  }
}

const step = (work: Work, background: boolean): Promise<void> => (work.step ??= gradeNext(work, background).finally(() => (work.step = null)));

/** Страница скрыта — телефон лежит в кармане, и греть его незачем. */
const visible = async (): Promise<void> => {
  if (typeof document === "undefined") return;
  while (document.visibilityState === "hidden") await new Promise((resolve) => document.addEventListener("visibilitychange", resolve, { once: true }));
};

async function gradeQuietly(work: Work): Promise<void> {
  if (work.running || work.broken) return;
  work.running = true;
  try {
    while (ungraded(work.game).length) {
      const rest = work.movedAt + AFTER_MOVE_MS - performance.now();
      if (rest > 0 && !work.game.outcome) await pause(rest);
      await visible();
      await step(work, true);
    }
  } catch (error) {
    console.error(error);
    work.broken = true;
  } finally {
    work.running = false;
  }
  if (work.game.outcome) keep(work).catch((error: Error) => console.error(error));
}

/** Сохраняет законченную партию с теми оценками, что уже есть. */
function keep(work: Work): Promise<void> {
  const save = async () => {
    // Другой уже сохранил всё до конца.
    if (works.get(work.game.id) !== work) return;
    if (!work.game.opening) {
      const book = await loadBook().catch(() => null);
      const { startFen, moves } = work.game;
      if (book) work.game = { ...work.game, opening: openingOf(book, [startFen, ...moves.map(({ fen }) => fen)]) };
    }
    // Задачи — первыми: оценённый ход второй раз не проверяется, и зевок потерялся бы. Но партия важнее задачи.
    for (const puzzle of work.puzzles.splice(0)) {
      await api("/api/puzzles", { json: { ...puzzle, gameId: work.game.id } }).catch((error: Error) => console.error(error));
    }
    const ready = ungraded(work.game).length === 0;
    // Точность в списке партий должна совпадать с отчётом, а он строится по всем ходам.
    await saveGame({ ...work.game, accuracy: ready ? accuracyOf(work.game.moves) : null });
    if (ready) works.delete(work.game.id);
  };
  const saved = work.saving.then(save);
  work.saving = saved.catch(() => undefined);
  return saved;
}

/** Партия идёт: её ходы оцениваются в фоне. */
export function gradeInBackground(game: SavedGame): void {
  const work = workOn(game);
  work.movedAt = performance.now();
  void gradeQuietly(work);
}

/** Кладёт законченную партию в «Партии» сразу, вместе с тем, что успел посмотреть движок. rest — остальное он досмотрит в фоне. */
export async function keepFinished(game: SavedGame, rest: boolean): Promise<void> {
  const work = workOn(game);
  await keep(work);
  if (works.get(game.id) !== work) return;
  if (rest) void gradeQuietly(work);
  else if (!work.running && !work.step) works.delete(game.id);
}

/** Отчёт открыт: досчитывает то, до чего не дошёл фон, и ничего не считает второй раз. Сохраняет партию сам. */
export async function gradeForReport(game: SavedGame, { signal, onProgress }: { signal: AbortSignal; onProgress: (share: number) => void }): Promise<SavedGame> {
  const work = workOn(game);
  const total = ungraded(work.game).length;
  for (let left = total; left > 0; left = ungraded(work.game).length) {
    onProgress(1 - left / total);
    await step(work, false);
    if (signal.aborted) {
      // Отчёт закрыли, не дождавшись. Его ещё откроют, поэтому остальное тихо досчитает фон.
      void gradeQuietly(work);
      return work.game;
    }
  }
  onProgress(1);
  const graded = { ...work.game, accuracy: accuracyOf(work.game.moves) };
  // Не сохранилось — отчёт всё равно открыт, в следующий раз ходы посчитаются заново.
  keep(work).catch((error: Error) => console.error(error));
  return graded;
}
