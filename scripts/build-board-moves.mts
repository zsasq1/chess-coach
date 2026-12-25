/**
 * Собирает data/board-moves.json: ходы для упражнения «Прочитай ход».
 * Берёт ходы, которые уже есть в проекте: решения задач Lichess (CC0) и варианты дебютов.
 * Рокировок и уточнений вроде Nbd2 там мало, их добавляем из позиций перед задачами.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { Chess, type Color, type Move } from "chess.js";
import type { LessonPuzzle } from "../data/lessons.ts";
import { COURSES } from "../data/openings.ts";
import { parseUci } from "../lib/chess/notation.ts";
import { other } from "../lib/chess/pieces.ts";
import { whichPiece, type MoveKind, type MoveTasks } from "../lib/training/board.ts";

const COUNT: Record<MoveKind, number> = { pawn: 12, pawnTakes: 12, piece: 20, takes: 20, castling: 12, which: 16, promotion: 12 };

function kindOf(move: Move): MoveKind | null {
  // Взятие на проходе здесь только запутает: на поле, куда бьёт пешка, никого нет.
  if (move.isEnPassant()) return null;
  if (move.isKingsideCastle() || move.isQueensideCastle()) return "castling";
  if (move.promotion) return "promotion";
  if (move.piece === "p") return move.captured ? "pawnTakes" : "pawn";
  if (whichPiece(move.san)) return "which";
  return move.captured ? "takes" : "piece";
}

const puzzles = ["data/lessons", "data/puzzles"].flatMap((folder) =>
  readdirSync(folder).filter((name) => name.endsWith(".json")).flatMap((name) => (JSON.parse(readFileSync(`${folder}/${name}`, "utf8")) as LessonPuzzle[][]).flat()),
);
const played = [
  ...COURSES.flatMap(({ lines }) => lines).flatMap(({ moves }) => {
    const chess = new Chess();
    return moves.map(({ san }) => chess.move(san));
  }),
  // Первый ход задачи — ошибка соперника, его не берём.
  ...puzzles.flatMap(({ fen, moves }) => {
    const chess = new Chess(fen);
    return moves.split(" ").map((uci) => chess.move(parseUci(uci))).filter((_, i) => i % 2);
  }),
];
/** Ход, после которого фигура не остаётся под боем: плохому не учим. */
const extra = puzzles.flatMap(({ fen }) =>
  new Chess(fen).moves({ verbose: true }).filter((move) => {
    const kind = kindOf(move);
    return kind === "castling" || (kind === "which" && !new Chess(move.after).isAttacked(move.to, other(move.color)));
  }),
);

const seen = new Set<string>();
/** Чем ходы одного вида отличаются на глаз: фигура, длинная ли рокировка, буква или цифра в уточнении, превращение. */
const lookOf = ({ piece, san, promotion }: Move) => [piece, san.startsWith("O-O-O"), /[a-h]/.test(whichPiece(san)), promotion].join();

/** Берёт такие ходы по очереди, чтобы в файле хватало разных. */
function choose(moves: Move[], count: number): Move[] {
  const groups = Map.groupBy(moves, lookOf);
  const chosen: Move[] = [];
  while (chosen.length < count) {
    const before = chosen.length;
    for (const group of groups.values()) {
      // Шаг по списку, чтобы задачи были из разных тем и разной сложности.
      const move = group.splice(Math.floor(group.length * 0.37), 1)[0];
      if (!move || chosen.length === count || seen.has(move.before)) continue;
      seen.add(move.before);
      chosen.push(move);
    }
    if (before === chosen.length && [...groups.values()].every((group) => !group.length)) throw new Error("Не хватает ходов");
  }
  return chosen;
}

const tasksOf = (color: Color) =>
  Object.fromEntries(
    Object.entries(COUNT).map(([kind, count]) => {
      const all = [...played, ...extra].filter((move) => move.color === color && kindOf(move) === kind);
      return [kind, choose(all, count).map(({ before, san }) => ({ fen: before, san }))];
    }),
  );
const tasks = { w: tasksOf("w"), b: tasksOf("b") } as MoveTasks;
writeFileSync("data/board-moves.json", JSON.stringify(tasks).replaceAll('{"fen"', '\n{"fen"') + "\n");
for (const color of ["w", "b"] as const) for (const [kind, list] of Object.entries(tasks[color])) console.log(color, kind, list.map(({ san }) => san).join(" "));
