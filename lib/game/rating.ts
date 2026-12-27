import { gameAccuracy } from "../engine/score";
import type { Attempt, MoveRecord, SavedGame } from "./types";

type Scale = [accuracy: number, level: number][];

/**
 * «Точность в борьбе → рейтинг» у живых людей: 235 открытых рапид-партий с chess.com, рейтинги 100–1900 (дальше продолжено
 * по той же кривой), ходы оценены так же, как в отчёте. Партии движка с движком сюда не годятся: на том же уровне он ошибается
 * намного чаще человека, и ученик с рейтингом 700 получал по ним 1350.
 */
const PEOPLE: Scale = [[54, 100], [62, 300], [67, 500], [71, 700], [74, 900], [76.5, 1100], [78.5, 1300], [80.5, 1500], [82.5, 1750], [84.5, 2000], [87, 2400]];
/**
 * То же для тренера и ботов: партии движка (scripts/calibrate-rating.mts), на треть сдвинутые к людям. По одним партиям
 * движка при равной точности рейтинг тренера был бы намного выше, по одним людям — всегда намного ниже его уровня.
 */
const ENGINE: Scale = [[35, 100], [46, 400], [52, 600], [57.5, 800], [63, 1000], [70, 1200], [76.5, 1400], [82, 1600], [85, 1800], [87, 2000], [92, 2400]];

const ENOUGH = 6;
/** Сколько ходов весит уровень соперника, пока партия короткая. */
const PRIOR = 6;
/** Какая доля отклонения от уровня остаётся всегда и при каком отклонении добавляется половина остального. */
const KEPT = 0.3;
const ABOVE = 2600;
const BELOW = 600;

/** Ходы, по которым судят о силе: там, где партия ещё не решена. В выигранной и проигранной позиции легко не ошибаться, а первые ходы — из книги. */
function fight(moves: MoveRecord[], side: MoveRecord["by"], isWhite: boolean): number[] {
  return moves.flatMap((move) => {
    // Отменённая ошибка тоже была ошибкой, а ход по подсказке — не свой.
    const tried: Partial<Attempt> | null = move.by !== side ? null : (move.first ?? (move.helped ? null : move));
    if (!tried?.cls || tried.cls === "book" || tried.cls === "forced") return [];
    const [white, loss] = [tried.white!, tried.loss ?? 0];
    const points = isWhite ? white : 1 - white;
    return points < 0.9 && points + loss > 0.1 ? [loss] : [];
  });
}

export const fightAccuracy = (moves: MoveRecord[], side: MoveRecord["by"], isWhite: boolean): number | null => gameAccuracy(fight(moves, side, isWhite));

function levelBy(scale: Scale, accuracy: number): number {
  const next = scale.findIndex(([edge]) => edge >= accuracy);
  if (next === 0) return scale[0][1];
  if (next === -1) return scale.at(-1)![1];
  const [[a, low], [b, high]] = scale.slice(next - 1, next + 1);
  return low + ((accuracy - a) / (b - a)) * (high - low);
}

/**
 * Примерный рейтинг, на который похожа игра. Как на chess.com, он отсчитывается от уровня участников: одна партия говорит
 * о силе немного, поэтому обычное отклонение сглаживается, а очень большому верим почти целиком. Точная формула chess.com не опубликована.
 */
export function ratingFor(side: MoveRecord["by"], level: number, accuracy: number, count: number): number {
  // Боты сильнее 2400 точнее уже не сыграют: безошибочная игра — это их уровень.
  const scale: Scale = side === "player" ? PEOPLE : [...ENGINE.slice(0, -1), [ENGINE.at(-1)![0], Math.max(ENGINE.at(-1)![1], level)]];
  const gap = levelBy(scale, accuracy) - level;
  const far = (gap / (gap > 0 ? ABOVE : BELOW)) ** 2;
  const trust = far / (1 + far);
  const known = count / (count + PRIOR);
  return Math.round((level + gap * (KEPT + (1 - KEPT) * trust) * (known + (1 - known) * trust)) / 50) * 50;
}

/** Рейтинг одной стороны за партию. Слишком короткая партия его не даёт. */
export function gameRating(game: Pick<SavedGame, "moves" | "level" | "playerColor" | "friend">, side: MoveRecord["by"]): number | null {
  const losses = fight(game.moves, side, (side === "player") === (game.playerColor === "w"));
  if (losses.length < ENOUGH) return null;
  // Друг — такой же человек, и меряем его так же, как ученика: от рейтинга его соперника. Иначе числа в двух отчётах разошлись бы.
  const [scale, level] = side === "coach" && game.friend ? (["player", game.friend.myRating ?? game.level] as const) : ([side, game.level] as const);
  return ratingFor(scale, level, gameAccuracy(losses)!, losses.length);
}
