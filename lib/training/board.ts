import type { Color, Move } from "chess.js";
import { figurine, PIECE, plural } from "../chess/pieces";

export type Exercise = "find" | "knight" | "read";
export type Score = { misses: number; seconds: number };

/** Прогресс «Тренажёра доски»: лучшие результаты и выбранные условия. random — в каждом подходе сторона выпадает заново. */
export type BoardProgress = { best: Record<string, Score>; side: Color | "random"; labels: boolean };
export const NO_BOARD: BoardProgress = { best: {}, side: "random", labels: true };

export const EXERCISES: { id: Exercise; name: string; short: string; fen: string }[] = [
  { id: "find", name: "Найди поле", short: "20 полей: найди их на доске", fen: "8/8/8/8/8/8/8/8" },
  { id: "knight", name: "Путь коня", short: "8 целей: найди короткий путь", fen: "8/8/8/8/8/8/8/N7" },
  { id: "read", name: "Прочитай ход", short: "10 ходов: прочитай и сделай", fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R" },
];

/** У каждого сочетания условий свой лучший результат: за чёрных и без подписей труднее. */
export const bestKey = (exercise: Exercise, { side, labels }: Pick<BoardProgress, "side" | "labels">): string =>
  `${exercise}-${side}${labels ? "" : "-blind"}`;

/** Строка под названием в списке. null — ещё нечего показать. */
export const boardNote = ({ best }: BoardProgress): string | null => {
  const done = new Set(Object.keys(best).map((key) => key.split("-")[0])).size;
  return done ? `Пройдено упражнений: ${done} из ${EXERCISES.length}` : null;
};

/** Сначала меньше ошибок, потом быстрее. */
export const isBetter = (a: Score, b: Score): boolean => a.misses < b.misses || (a.misses === b.misses && a.seconds < b.seconds);

export const missesText = (n: number): string => (n ? `${n} ${plural(n, "ошибка", "ошибки", "ошибок")}` : "без ошибок");
export const timeText = (seconds: number): string => (seconds < 60 ? `${seconds} с` : `${Math.floor(seconds / 60)} мин ${seconds % 60} с`);
export const scoreText = ({ misses, seconds }: Score): string => `${missesText(misses)}, ${timeText(seconds)}`;

type Random = () => number;

function shuffle<T>(items: T[], random: Random): T[] {
  const mixed = [...items];
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  return mixed;
}

const FILES = "abcdefgh";
const at = (file: number, rank: number): string => FILES[file] + (rank + 1);
const place = (square: string): [file: number, rank: number] => [FILES.indexOf(square[0]), Number(square[1]) - 1];
export const SQUARES: string[] = Array.from({ length: 64 }, (_, i) => at(i % 8, Math.floor(i / 8)));

const FIND_ROUNDS = 5;

/** 20 разных полей. Каждая четвёрка проходит все четверти доски, и соседние поля всегда из разных четвертей: глазам приходится искать. */
export function pickSquares(random: Random = Math.random): string[] {
  const quarter = (square: string) => place(square).reduce((sum, n, i) => sum + (n > 3 ? 1 + i : 0), 0);
  const pools = [0, 1, 2, 3].map((q) => shuffle(SQUARES.filter((square) => quarter(square) === q), random));
  const picked: string[] = [];
  for (let round = 0; round < FIND_ROUNDS; round++) {
    const next = shuffle(pools, random).map((pool) => pool[round]);
    if (picked.length && quarter(next[0]) === quarter(picked.at(-1)!)) next.reverse();
    picked.push(...next);
  }
  return picked;
}

/** Куда попал палец: что в поле верно, а что нет. */
export function missText(pressed: string, wanted: string): string {
  if (pressed[0] === wanted[0]) return `Это ${pressed}: буква верная, а цифра другая.`;
  if (pressed[1] === wanted[1]) return `Это ${pressed}: цифра верная, а буква другая.`;
  return `Это ${pressed}. Сначала найди букву, потом цифру.`;
}

export const jumpsFrom = (square: string): string[] => {
  const [file, rank] = place(square);
  return SQUARES.filter((to) => {
    const [f, r] = place(to);
    return Math.abs(f - file) * Math.abs(r - rank) === 2;
  });
};

/** Сколько прыжков до этого поля от каждого поля доски. */
function jumpsTo(goal: string): Map<string, number> {
  const jumps = new Map([[goal, 0]]);
  // Map отдаёт и те поля, которые добавлены во время обхода.
  for (const [square, count] of jumps) for (const next of jumpsFrom(square)) if (!jumps.has(next)) jumps.set(next, count + 1);
  return jumps;
}

/** Самый короткий путь коня, вместе с первым и последним полем. */
export function shortestPath(from: string, to: string): string[] {
  const jumps = jumpsTo(to);
  const path = [from];
  for (let left = jumps.get(from)! - 1; left >= 0; left--) path.push(jumpsFrom(path.at(-1)!).find((next) => jumps.get(next) === left)!);
  return path;
}
export const jumpCount = (from: string, to: string): number => shortestPath(from, to).length - 1;

const EMPTY_ROWS = Array<string>(8).fill("8");
export const EMPTY_BOARD = `${EMPTY_ROWS.join("/")} w - - 0 1`;

/** Доска, на которой стоит один конь. */
export function knightBoard(square: string, side: Color): string {
  const [file, rank] = place(square);
  const row = `${file || ""}${side === "w" ? "N" : "n"}${7 - file || ""}`;
  return `${EMPTY_ROWS.with(7 - rank, row).join("/")} ${side} - - 0 1`;
}

/** Длина заданий «Пути коня». Шесть прыжков бывает только из угла в противоположный угол. */
export const KNIGHT_JUMPS = [2, 2, 3, 3, 4, 4, 5, 6];

/** Девять полей: начало и восемь целей. Следующее задание начинается там, где закончилось прошлое. */
export function pickRoute(random: Random = Math.random): string[] {
  const route = [shuffle(["a1", "h1", "a8", "h8"], random)[0]];
  // Собираем с конца: последнее задание из угла в угол, а остальные приводят к нему.
  for (const jumps of KNIGHT_JUMPS.toReversed()) {
    const far = jumpsTo(route[0]);
    route.unshift(shuffle(SQUARES.filter((square) => far.get(square) === jumps && !route.includes(square)), random)[0]);
  }
  return route;
}

export type MoveKind = "pawn" | "pawnTakes" | "piece" | "takes" | "castling" | "which" | "promotion";
export type MoveTask = { fen: string; san: string };
export type MoveTasks = Record<Color, Record<MoveKind, MoveTask[]>>;

/** Сколько каких ходов в подходе «Прочитай ход». */
export const READ_PLAN: Record<MoveKind, number> = { pawn: 1, pawnTakes: 1, piece: 2, takes: 2, castling: 1, which: 2, promotion: 1 };

/** Файл с ходами загружается отдельно от страницы. */
export const loadMoveTasks = async (side: Color): Promise<MoveTasks[Color]> => (await import("@/data/board-moves.json")).default[side];

export function pickMoves(tasks: MoveTasks[Color], random: Random = Math.random): MoveTask[] {
  const kinds = Object.entries(READ_PLAN) as [MoveKind, number][];
  return shuffle(kinds.flatMap(([kind, count]) => shuffle(tasks[kind], random).slice(0, count)), random);
}

/** Буква или цифра, которая говорит, какая из двух фигур ходит: b в Nbd2. */
export const whichPiece = (san: string): string => /^[KQRBN]([a-h1-8])x?[a-h][1-8]/.exec(san)?.[1] ?? "";

/** Объясняет запись по частям: какая фигура, на какое поле и что значат остальные знаки. */
export function explainMove(move: Move): string {
  const { piece, to, from, promotion, captured, san } = move;
  if (move.isKingsideCastle()) return `O-O — короткая рокировка: король идёт на ${to}.`;
  if (move.isQueensideCastle()) return `O-O-O — длинная рокировка: король идёт на ${to}.`;
  if (piece === "p") {
    const where = captured ? `с вертикали ${from[0]} бьёт на ${to}` : `идёт на ${to}`;
    return `Без значка ходит пешка: ${where}${promotion ? ` и становится ${PIECE[promotion].ins}` : ""}.`;
  }
  const { nom, fem } = PIECE[piece];
  const which = whichPiece(san);
  const one = which && ` Ходит ${fem ? "та" : "тот"}, что на ${/\d/.test(which) ? "горизонтали" : "вертикали"} ${which}.`;
  return `${figurine(san, move.color === "b")[0]}\uFE0E — это ${nom}${captured ? ", x\u00a0— взятие" : ""}. ${fem ? "Её" : "Его"} поле\u00a0— ${to}.${one}`;
}
