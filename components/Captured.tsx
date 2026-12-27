"use client";

import type { Color } from "chess.js";
import { useMemo } from "react";
import { capturedPieces } from "@/lib/chess/captured";
import { other, PIECE } from "@/lib/chess/pieces";

/** Силуэты для мелкого размера: рисунок фигур с доски здесь не разобрать. mark — линии внутри силуэта. */
const SHAPES = {
  p: { body: "M12 2.500a4.300 4.300 0 0 1 2.900 7.500h1.600v2.300h-2.100c.3 2.600 1.500 4.300 3.600 5.700v3.500H6v-3.500c2.100-1.400 3.300-3.100 3.600-5.700H7.500V10h1.600A4.300 4.300 0 0 1 12 2.500z", mark: "" },
  n: {
    body: "M6.800 21.500c-.3-3.700 1.300-5.700 4-8.200-1.500.2-2.700.8-3.700 1.900-.8.9-2.100.9-2.900 0l-1-1.200c-.6-.7-.6-1.500-.1-2.300l2.700-4.200.3-2-.7-3.500 3.500 1.900c7-1 11.600 3.600 11.600 11.100v6.500z",
    mark: "M8.700 7.900v.1M14.500 7.300c2.300 1.500 3.200 4 3.100 7.200",
  },
  b: {
    body: "M12 1.500a1.900 1.900 0 0 1 1.200 3.300c2.900 1.900 4.700 4.300 4.700 7 0 1.700-.7 3-1.900 4l.5 2.200c1.300.3 2.700.4 4 .4v3.100c-3.200 0-6.200-.2-8.500-1.500-2.300 1.300-5.300 1.500-8.500 1.500v-3.100c1.300 0 2.700-.1 4-.4l.5-2.200c-1.200-1-1.900-2.300-1.900-4 0-2.700 1.800-5.100 4.700-7A1.900 1.900 0 0 1 12 1.500z",
    mark: "M12 7.700v5.600M9.500 10.200h5",
  },
  r: { body: "M4.500 3h3.800v2.200h1.900V3h3.600v2.200h1.900V3h3.800v5.500l-2.300 1.700.6 6.800h1.700v4.500h-15V17h1.700l.6-6.800-2.300-1.700z", mark: "M8 10.200h8M7.500 17h9" },
  q: {
    body: "M12 2a1.900 1.900 0 0 1 .9 3.500l2.300 5.300 2.900-4.100a1.900 1.900 0 1 1 2.300.9l-2 9.400v4.500H5.600V17l-2-9.400a1.900 1.900 0 1 1 2.300-.9l2.900 4.100 2.300-5.300A1.900 1.900 0 0 1 12 2z",
    mark: "M6.300 17h11.400",
  },
};

/** Съеденные фигуры под доской: слева то, что взял ученик, справа то, что взял тренер. only — одна из сторон, для строки игрока. */
export function Captured({ fens, player, from, only, className = "" }: {
  fens: string[];
  player: Color;
  /** У кого взято, в родительном падеже. */
  from: string;
  only?: "won" | "lost";
  className?: string;
}) {
  const { lost, ahead } = useMemo(() => capturedPieces(fens), [fens]);
  const side = (taken: Color) => {
    const edge = taken === "b" ? ahead : -ahead;
    const names = lost[taken].map((piece) => PIECE[piece].nom).join(", ");
    // Чёрные фигуры на тёмном фоне держатся на светлом контуре.
    const [body, mark] = taken === "w" ? ["fill-ink stroke-ground", "stroke-ground"] : ["fill-[#111110] stroke-[#c4c1ba]", "stroke-[#c4c1ba]"];
    return (
      // Когда фигур много, они сдвигаются плотнее. Сильнее сжимается та сторона, где их больше.
      <p className="flex min-w-0 items-center" style={{ flexShrink: Math.max(0, lost[taken].length - 1) }} data-testid={taken === player ? "lost" : "won"}>
        <span className="sr-only">{taken === player ? "Потеряно" : `Взято у ${from}`}: {names || "ничего"}</span>
        {lost[taken].map((piece, i, all) => {
          const next = all[i + 1];
          return (
            // Ключ по виду фигуры: проступает только новая, остальные стоят на месте.
            <span
              key={piece + all.slice(0, i).filter((one) => one === piece).length}
              className={!next ? "shrink-0" : `min-w-0 ${next !== piece ? "w-5.25" : piece === "p" ? "w-2.25" : "w-3.25"}`}
              aria-hidden="true"
            >
              <svg viewBox="0 0 24 24" className="size-5.5 animate-appear overflow-visible [--from-blur:3px] [--from-y:0]" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round">
                <path d={SHAPES[piece].body} className={body} />
                <path d={SHAPES[piece].mark} className={mark} fill="none" />
              </svg>
            </span>
          );
        })}
        {edge > 0 && <span className="shrink-0 px-1 text-sm leading-none font-semibold text-muted tabular-nums"><span className="sr-only">, перевес </span>+{edge}</span>}
      </p>
    );
  };
  return <div className={`h-5.5 justify-between gap-2 ${className}`}>{only !== "lost" && side(other(player))}{only !== "won" && side(player)}</div>;
}
