import { library, loadBook, openingOf } from "../chess/openings";
import { api } from "../client";
import { getEngine, resetEngine } from "../engine/browser";
import { gameAccuracy } from "../engine/score";
import { gradeMove, ungraded } from "./grade";
import { saveGame, updateGame } from "./save";
import type { MoveRecord, NewPuzzle, SavedGame } from "./types";

/** Партия, которая ещё на экране. Она забирает оценки себе и сохраняет их сама. */
export type Holder = {
  holds(id: string): boolean;
  /** Возвращает ход таким, каким он стал в партии. */
  take(index: number, graded: MoveRecord): MoveRecord;
};

/**
 * Оценки ходов для отчёта. Работа на партию одна, её делят фон, окно итога и сам отчёт: дважды ничего не считается.
 * Пока идёт партия, движок смотрит ходы по одному, и к её концу отчёт почти готов.
 * Оценки партии с другом до её конца живут только здесь: их не видно ни на экране, ни в «Партиях», ни в «Задачах».
 */
type Work = {
  game: SavedGame;
  holder?: Holder;
  /** Зевки, из которых выйдут задачи. */
  puzzles: Omit<NewPuzzle, "gameId">[];
  /** Ход, который оценивается сейчас. */
  step: Promise<void> | null;
  /** Фон, пока он работает. */
  run: Promise<void> | null;
  /** Движок упал или база дебютов не скачалась. Фон больше не пробует: досчитает окно итога или отчёт. */
  broken: boolean;
  /** Когда появился последний ход. */
  movedAt: number;
  saving: Promise<void>;
};
const works = new Map<string, Work>();

/** Оценки последних законченных партий: о партии ещё спросят окно итога, отчёт или запоздавший ответ сервера. */
const recent = new Map<string, MoveRecord[]>();
const RECENT = 4;

/** Ход на доске важнее: сначала он доедет до места, а потом начинается работа. */
const AFTER_MOVE_MS = 400;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Ход вернули и сделали другой — номер тот же, а ход уже не тот. by — потому что с одного устройства могли играть оба. */
const sameMove = (a: MoveRecord | undefined, b: MoveRecord): boolean => a?.uci === b.uci && a.fen === b.fen && a.by === b.by;

/** Оценки, которые уже есть: повторно пришедшая партия их не теряет. */
export const withGrades = (moves: MoveRecord[], known: MoveRecord[] = []): MoveRecord[] =>
  moves.map((move, i) => {
    if (move.cls || !known[i]?.cls || !sameMove(known[i], move)) return move;
    const { cls, loss, white, score, best, notes } = known[i];
    return { ...move, cls, loss, white, score, best, notes };
  });

export const accuracyOf = (moves: MoveRecord[]): number | null =>
  gameAccuracy(moves.filter(({ by, cls }) => by === "player" && cls).map(({ loss }) => loss ?? 0));

const held = ({ game, holder }: Work): boolean => holder?.holds(game.id) ?? false;

function workOn(game: SavedGame, holder?: Holder): Work {
  const known = works.get(game.id);
  const moves = withGrades(game.moves, known?.game.moves ?? recent.get(game.id));
  // Что посчитано раньше, но в партию ещё не попало.
  if (holder) for (const [i, move] of moves.entries()) if (move !== game.moves[i]) moves[i] = holder.take(i, move);
  if (known) {
    known.game = { ...game, moves };
    known.holder = holder ?? known.holder;
    return known;
  }
  const work: Work = { game: { ...game, moves }, holder, puzzles: [], step: null, run: null, broken: false, movedAt: 0, saving: Promise.resolve() };
  works.set(game.id, work);
  return work;
}

async function gradeNext(work: Work, background: boolean): Promise<void> {
  // Партию с другом оценивают два устройства: без базы дебютов числа разошлись бы.
  const book = await (work.game.friend ? loadBook() : library());
  const [index] = ungraded(work.game);
  if (index === undefined) return;
  const engine = getEngine();
  const puzzles: Work["puzzles"] = [];
  let graded: MoveRecord;
  try {
    graded = await gradeMove(work.game, index, { engine, book, background, onPuzzle: (puzzle) => puzzles.push(puzzle) });
  } catch (error) {
    // Движок общий: его перезапустил кто-то другой, и ход посчитается заново.
    if (getEngine() !== engine) return;
    // Упавший движок не оживёт. Новый нужен и отчёту, и партии с тренером.
    resetEngine();
    throw error;
  }
  // Пока движок думал, в партии появились новые ходы, а этот могли и вернуть.
  if (!sameMove(work.game.moves[index], graded) || !ungraded(work.game).includes(index)) return;
  work.puzzles.push(...puzzles);
  const record = held(work) ? work.holder!.take(index, graded) : graded;
  work.game = { ...work.game, moves: work.game.moves.map((move, i) => (i === index ? record : move)) };
}

const step = (work: Work, background: boolean): Promise<void> => (work.step ??= gradeNext(work, background).finally(() => (work.step = null)));

/** Страница скрыта — телефон лежит в кармане, и греть его незачем. */
const visible = async (): Promise<void> => {
  if (typeof document === "undefined") return;
  while (document.visibilityState === "hidden") await new Promise((resolve) => document.addEventListener("visibilitychange", resolve, { once: true }));
};

async function run(work: Work): Promise<void> {
  try {
    while (ungraded(work.game).length) {
      const rest = work.movedAt + AFTER_MOVE_MS - performance.now();
      if (rest > 0 && !work.game.outcome) await pause(rest);
      await visible();
      // Партию бросили, не закончив: отчёта у неё не будет.
      if (work.holder && !work.game.outcome && !held(work)) return void works.delete(work.game.id);
      await step(work, true);
    }
  } catch (error) {
    console.error(error);
    work.broken = true;
  }
}

/** Оценивает в фоне всё, что осталось. Повторный вызов присоединяется к начатому. */
function gradeQuietly(work: Work): Promise<void> {
  if (work.broken) return Promise.resolve();
  return (work.run ??= run(work).finally(() => {
    work.run = null;
    if (work.game.outcome) keep(work).catch((error: Error) => console.error(error));
  }));
}

/** Сохраняет законченную партию с теми оценками, что уже есть. */
function keep(work: Work): Promise<void> {
  const save = async () => {
    const { id, friend } = work.game;
    // Другой уже сохранил всё до конца.
    if (works.get(id) !== work) return;
    if (friend && !work.game.opening) {
      const book = await loadBook().catch(() => null);
      const { startFen, moves } = work.game;
      if (book) work.game = { ...work.game, opening: openingOf(book, [startFen, ...moves.map(({ fen }) => fen)]) };
    }
    // Задачи — первыми: оценённый ход второй раз не проверяется, и зевок потерялся бы. Но партия важнее задачи.
    for (const puzzle of work.puzzles.splice(0)) {
      await api("/api/puzzles", { json: { ...puzzle, gameId: id } }).catch((error: Error) => console.error(error));
    }
    const { moves } = work.game;
    const ready = ungraded(work.game).length === 0;
    // Точность в списке партий должна совпадать с отчётом, а он строится по всем ходам.
    if (friend) await saveGame({ ...work.game, accuracy: ready ? accuracyOf(moves) : null });
    // Партию с тренером или ботом сохраняет она сама. Её убрали с экрана — остались только оценки.
    else if (!held(work)) await updateGame(id, { moves, accuracy: accuracyOf(moves) });
    if (ready) retire(id, moves);
  };
  const saved = work.saving.then(save);
  work.saving = saved.catch(() => undefined);
  return saved;
}

/** Всё оценено: работа больше не нужна, остаются сами оценки. */
function retire(id: string, moves: MoveRecord[]): void {
  works.delete(id);
  recent.delete(id);
  recent.set(id, moves);
  if (recent.size > RECENT) recent.delete(recent.keys().next().value!);
}

/** Партия идёт: её ходы оцениваются в фоне, пока движок никому не нужен. */
export function gradeInBackground(game: SavedGame, holder?: Holder): void {
  const work = workOn(game, holder);
  // Без движка партия с тренером не идёт. Раз дошло сюда, он снова работает.
  if (holder) work.broken = false;
  // Друг: ход ещё едет по доске. Тренер свой ход уже взвесил, фигуры стоят.
  else work.movedAt = performance.now();
  void gradeQuietly(work);
}

/** Кладёт партию с другом в «Партии» сразу, вместе с тем, что успел посмотреть движок. rest — остальное он досмотрит в фоне. */
export async function keepFinished(game: SavedGame, rest: boolean): Promise<void> {
  const work = workOn(game);
  await keep(work);
  if (works.get(game.id) !== work) return;
  if (rest) void gradeQuietly(work);
  else if (!work.run && !work.step) works.delete(game.id);
}

/** Работа над партией, которую показывает окно итога. null — считать нечего: все оценки уже есть. */
async function finishedWork(game: SavedGame, holder?: Holder): Promise<Work | null> {
  if (holder) return workOn(game, holder);
  const known = works.get(game.id);
  // Свой последний ход виден здесь раньше, чем его подтвердил сервер: фон о нём ещё не знает.
  if (known && !known.game.outcome && known.game.moves.length < game.moves.length) return workOn({ ...game, outcome: null });
  if (known) return known;
  if (!ungraded(gradedSoFar(game)).length) return null;
  if (!game.friend) return workOn(game);
  // Страницу могли перезагрузить: тогда партия с другом уже лежит в «Партиях», и с оценками.
  const kept = await api<SavedGame>(`/api/games/${game.id}`).catch(() => null);
  const moves = withGrades(game.moves, kept?.moves);
  if (!ungraded({ ...game, moves }).length) {
    retire(game.id, moves);
    return null;
  }
  // Сохраняет её не окно, а архив: без итога работа только считает.
  return works.get(game.id) ?? workOn({ ...game, moves, outcome: null });
}

/** Досчитывает законченную партию и возвращает её с оценками. Движок упал — с теми, что есть. */
export async function gradeFinished(game: SavedGame, holder?: Holder): Promise<SavedGame> {
  const work = await finishedWork(game, holder);
  // Движок мог упасть ещё во время партии или прямо сейчас. Новый обычно справляется, а дважды подряд — уже не случайность.
  for (let attempt = 0; work && attempt < 2; attempt++) {
    work.broken = false;
    await gradeQuietly(work);
    if (!work.broken) break;
  }
  return gradedSoFar(game);
}

/** Партия с теми оценками, что есть к этой минуте. */
export const gradedSoFar = (game: SavedGame): SavedGame => ({ ...game, moves: withGrades(game.moves, works.get(game.id)?.game.moves ?? recent.get(game.id)) });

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
