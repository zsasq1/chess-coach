import type { Color } from "chess.js";
import { BOARD_IMAGE, LAST_MOVE, pieceImage } from "./PieceImage";

/**
 * Маленькая доска для списков: те же картинки, что и на большой.
 * Вся доска — один элемент: фигуры лежат слоями фона, каждая ровно в своей клетке.
 */
export function MiniBoard({
  fen, orientation, lastMove, kings = true, className = "",
}: {
  fen: string;
  orientation: Color;
  /** Клетки последнего хода: "e2", "e4". */
  lastMove?: string[];
  /** false — королей рисует тот, кто показывает доску: слой фона сам не двигается. */
  kings?: boolean;
  className?: string;
}) {
  const rows = fen.split(" ")[0].split("/").map((row) => [...row.replace(/\d/g, (n) => ".".repeat(Number(n)))]);
  // При размере слоя в 1/8 доски 0% — первая клетка, 100% — восьмая.
  const place = (n: number) => `${((orientation === "w" ? n : 7 - n) * 100) / 7}%`;
  const cell = (image: string, file: number, row: number) => ({ image, position: `${place(file)} ${place(row)}`, size: "12.5% 12.5%" });
  const pieces = rows.flatMap((row, r) =>
    row.flatMap((letter, f) => {
      const type = letter.toUpperCase();
      if (letter === "." || (type === "K" && !kings)) return [];
      return cell(pieceImage((letter === type ? "w" : "b") + type), f, r);
    }),
  );
  const marks = (lastMove ?? []).map((square) => cell(`linear-gradient(${LAST_MOVE}, ${LAST_MOVE})`, square.charCodeAt(0) - 97, 8 - Number(square[1])));
  const layers = [...pieces, ...marks, { image: BOARD_IMAGE, position: "0 0", size: "100% 100%" }];
  return (
    <div
      aria-hidden="true"
      className={`aspect-square rounded bg-board-dark bg-no-repeat ${className}`}
      style={{
        backgroundImage: layers.map(({ image }) => image).join(", "),
        backgroundPosition: layers.map(({ position }) => position).join(", "),
        backgroundSize: layers.map(({ size }) => size).join(", "),
      }}
    />
  );
}
