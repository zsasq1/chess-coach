import type { Color, PieceSymbol } from "chess.js";
import { VALUE } from "./pieces";

const ORDER = ["p", "n", "b", "r", "q"] as const satisfies PieceSymbol[];

export type Captured = {
  /** Съеденные фигуры каждого цвета: от пешек к ферзю. */
  lost: Record<Color, (typeof ORDER)[number][]>;
  /** На сколько очков у белых больше фигур, чем у чёрных. */
  ahead: number;
};

const count = (fen: string, color: Color, piece: string): number => {
  const letter = color === "w" ? piece.toUpperCase() : piece;
  return fen.split(" ")[0].split(letter).length - 1;
};

/** Что съедено за партию. fens — все позиции по порядку, с начальной. Пешка, ставшая ферзём, съеденной не считается. */
export function capturedPieces(fens: string[]): Captured {
  const lost: Captured["lost"] = { w: [], b: [] };
  fens.slice(1).forEach((fen, i) => {
    // Фигуру теряет тот, чей ход следующий.
    const color = fen.split(" ")[1] as Color;
    const gone = ORDER.find((piece) => count(fen, color, piece) < count(fens[i], color, piece));
    if (gone) lost[color].push(gone);
  });
  for (const pieces of Object.values(lost)) pieces.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const points = (color: Color) => ORDER.reduce((sum, piece) => sum + VALUE[piece] * count(fens.at(-1)!, color, piece), 0);
  return { lost, ahead: points("w") - points("b") };
}
