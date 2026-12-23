import type { Color } from "chess.js";
import { BOARD_IMAGE, pieceImage } from "./PieceImage";

/**
 * Маленькая доска для списков: те же картинки, что и на большой.
 * Вся доска — один элемент: фигуры лежат слоями фона, каждая ровно в своей клетке.
 */
export function MiniBoard({ fen, orientation, className = "" }: { fen: string; orientation: Color; className?: string }) {
  const rows = fen.split(" ")[0].split("/").map((row) => [...row.replace(/\d/g, (n) => ".".repeat(Number(n)))]);
  // При размере слоя в 1/8 доски 0% — первая клетка, 100% — восьмая.
  const place = (n: number) => `${((orientation === "w" ? n : 7 - n) * 100) / 7}%`;
  const pieces = rows.flatMap((row, r) =>
    row.flatMap((letter, f) => {
      if (letter === ".") return [];
      const type = letter.toUpperCase();
      return { image: pieceImage((letter === type ? "w" : "b") + type), position: `${place(f)} ${place(r)}`, size: "12.5% 12.5%" };
    }),
  );
  const layers = [...pieces, { image: BOARD_IMAGE, position: "0 0", size: "100% 100%" }];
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
