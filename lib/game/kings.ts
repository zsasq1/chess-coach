import type { Color } from "chess.js";
import { other } from "../chess/pieces";
import type { SavedGame } from "./types";

export type EndKing = {
  piece: "wK" | "bK";
  /** Клетка на экране: слева направо и сверху вниз, 0…7. */
  column: number;
  row: number;
  /** Проигравший падает, при ничьей оба кланяются. */
  act: "falls" | "bows" | "stands";
  /** В какую сторону: 1 — вправо, −1 — влево. */
  side: 1 | -1;
};

/** Что делают короли в окне итога. */
export function endKings({ outcome, playerColor }: Pick<SavedGame, "outcome" | "playerColor">, fen: string): EndKing[] {
  const loser: Color | null = outcome === "win" ? other(playerColor) : outcome === "loss" ? playerColor : null;
  const found = fen.split(" ")[0].split("/").flatMap((line, r) =>
    [...line.replace(/\d/g, (n) => ".".repeat(Number(n)))].flatMap((letter, f) => {
      if (letter !== "K" && letter !== "k") return [];
      const color: Color = letter === "K" ? "w" : "b";
      const [column, row] = playerColor === "w" ? [f, r] : [7 - f, 7 - r];
      return { color, column, row };
    }),
  );
  return found.map(({ color, column, row }) => {
    const rival = found.find((king) => king.color !== color);
    // Падает к середине доски, чтобы не свалиться за край, а кланяется другому королю.
    const right = outcome === "draw" && rival && rival.column !== column ? rival.column > column : column < 4;
    return { piece: `${color}K`, column, row, act: color === loser ? "falls" : outcome === "draw" ? "bows" : "stands", side: right ? 1 : -1 };
  });
}
