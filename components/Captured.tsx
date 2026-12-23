"use client";

import type { Color } from "chess.js";
import { useMemo } from "react";
import { capturedPieces } from "@/lib/chess/captured";
import { other, PIECE } from "@/lib/chess/pieces";

/** Силуэты для мелкого размера: рисунок фигур с доски здесь не разобрать. */
const SHAPES = {
  p: "M12 3.500a3.700 3.700 0 0 1 2.300 6.600l1.700.1v2h-1.900c.2 2.700 1.200 4.300 3.400 5.900v2.900h-11v-2.900c2.200-1.600 3.200-3.200 3.400-5.900H8v-2l1.700-.1A3.700 3.700 0 0 1 12 3.500z",
  n: "M7.500 21c-.2-3.600 1.300-5.300 3.600-7.500-1.900.3-3 .9-4 2-.8.8-2 .7-2.600-.2l-.7-1.200c-.4-.7-.3-1.400.2-2l2.700-3.900.2-1.600-.5-3.100 3 1.700c6-.9 9.700 3.300 9.700 9.800v6z",
  b: "M12 2.500a1.500 1.500 0 0 1 1 2.600c2.600 1.800 4.200 4 4.200 6.500 0 1.700-.8 3-2 3.900l.8 2.500h2.500v3h-13v-3H8l.8-2.500c-1.200-.9-2-2.200-2-3.900 0-2.500 1.600-4.700 4.200-6.500a1.500 1.500 0 0 1 1-2.600z",
  r: "M5.500 4h3v2h2V4h3v2h2V4h3v5l-2 1.500.6 7.500h1.400v3h-13v-3h1.400l.6-7.500L5.500 9z",
  q: "M12 3a1.600 1.600 0 0 1 .8 3l2.300 5 2.800-3.800a1.500 1.500 0 1 1 1.900.8L17.500 17h.5v4H6v-4h.5L4.200 8a1.500 1.500 0 1 1 1.900-.8L8.900 11l2.300-5A1.600 1.600 0 0 1 12 3z",
};

/** Съеденные фигуры под доской: слева то, что взял ученик, справа то, что взял тренер. */
export function Captured({ fens, player, className = "" }: { fens: string[]; player: Color; className?: string }) {
  const { lost, ahead } = useMemo(() => capturedPieces(fens), [fens]);
  const side = (taken: Color) => {
    const edge = taken === "b" ? ahead : -ahead;
    const names = lost[taken].map((piece) => PIECE[piece].nom).join(", ");
    return (
      <p className="flex items-center" data-testid={taken === player ? "lost" : "won"}>
        <span className="sr-only">{taken === player ? "Потеряно" : "Взято у тренера"}: {names || "ничего"}</span>
        {lost[taken].map((piece, i, all) => (
          <svg
            // Ключ по виду фигуры: проступает только новая, остальные стоят на месте.
            key={piece + all.slice(0, i).filter((one) => one === piece).length}
            viewBox="0 0 24 24"
            className={`h-full shrink-0 animate-appear [--from-blur:3px] [--from-y:0] ${i && all[i - 1] === piece ? (piece === "p" ? "-ml-3" : "-ml-2.5") : i ? "-ml-0.5" : ""}`}
            aria-hidden="true"
          >
            <path
              d={SHAPES[piece]}
              className={taken === "w" ? "fill-ink stroke-ground" : "fill-black stroke-[#8f8c86]"}
              strokeWidth={1.300}
              strokeLinejoin="round"
            />
          </svg>
        ))}
        {edge > 0 && <span className="px-1 text-sm leading-none font-semibold text-muted tabular-nums"><span className="sr-only">, перевес </span>+{edge}</span>}
      </p>
    );
  };
  return <div className={`h-5 justify-between ${className}`}>{side(other(player))}{side(player)}</div>;
}
