import type { Color } from "chess.js";

const GLYPH: Record<string, string> = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };

/** Маленькая доска для списков: рисуется сразу и ничего не загружает. */
export function MiniBoard({ fen, orientation, className }: { fen: string; orientation: Color; className?: string }) {
  const rows = fen.split(" ")[0].split("/").map((row) => row.replace(/\d/g, (n) => ".".repeat(Number(n))).split(""));
  const cells = rows.flatMap((row, r) => row.map((piece, f) => ({ piece, r, f })));
  const flip = (n: number) => (orientation === "w" ? n : 7 - n);
  return (
    <svg viewBox="0 0 80 80" className={`rounded ${className ?? ""}`} aria-hidden="true">
      <rect width="80" height="80" fill="var(--color-board-light)" />
      {cells.map(({ piece, r, f }) => (
        <g key={`${r}${f}`}>
          {(r + f) % 2 === 1 && <rect x={flip(f) * 10} y={flip(r) * 10} width="10" height="10" fill="var(--color-board-dark)" />}
          {piece !== "." && (
            <text
              x={flip(f) * 10 + 5}
              y={flip(r) * 10 + 5.6}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="10.500"
              fill={piece === piece.toUpperCase() ? "#eef3f6" : "#a87c3f"}
              stroke="#17130e"
              strokeWidth=".9"
              paintOrder="stroke"
            >
              {`${GLYPH[piece.toLowerCase()]}\uFE0E`}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
