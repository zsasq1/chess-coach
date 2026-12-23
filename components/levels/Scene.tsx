import type { ReactNode } from "react";
import { RANK_LEVELS, type Progress } from "@/lib/game/levels";
import { PieceImage } from "../PieceImage";
import { FILES_IMAGE, lookOf, SquareFill, type Look } from "./Square";

/** Последнее поле вертикали: здесь пешка превращается. */
export const PROMOTION = RANK_LEVELS + 1;

/**
 * Одна вертикаль доски на месте доски с задачей. Пешка идёт с поля from на поле to:
 * 0 — начальное, 1…5 — уровни, 6 — превращение. Движение одно и начинается не сразу, чтобы его заметили.
 */
export function Scene({ progress, rank, from, to, children }: { progress: Progress; rank: number; from: number; to: number; children: ReactNode }) {
  const promoted = to === PROMOTION;
  return (
    <div className="flex aspect-square w-full overflow-hidden bg-panel wide:rounded-md" data-testid="level-scene">
      <div
        className="relative grid h-full w-1/7 shrink-0 grid-rows-7"
        style={{ ...FILES_IMAGE, backgroundSize: "800% 114.2857%", backgroundPosition: `${(rank / 7) * 100}% 0` }}
      >
        {Array.from({ length: RANK_LEVELS + 2 }, (_, i) => RANK_LEVELS + 1 - i).map((square) => (
          // Награда на пройденном поле появляется, когда пешка с него ушла.
          <span key={square} className={square === from && to !== from ? "starting:opacity-0 transition-opacity delay-900 duration-500 ease-soft" : ""}>
            {square > 0 && <SquareFill look={square === PROMOTION ? { kind: promoted ? "queen" : "closed" } : under(progress, rank, square)}>
              {square === PROMOTION ? <PieceImage piece="wQ" className={promoted ? QUEEN : "size-[74%] opacity-20"} /> : undefined}
            </SquareFill>}
          </span>
        ))}
        <span
          className="absolute inset-x-0 h-1/7 starting:translate-y-[var(--start)] transition-transform delay-500 duration-900 ease-glide"
          style={{ bottom: `${(to / 7) * 100}%`, "--start": `${(to - from) * 100}%` } as React.CSSProperties}
        >
          <span className={`grid size-full place-items-center ${promoted ? "" : "bg-go"}`}>
            <PieceImage piece="wP" className={`size-[92%] ${promoted ? PAWN_LEAVES : ""}`} />
          </span>
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 p-4 text-center">{children}</div>
    </div>
  );
}

const PAWN_LEAVES = "opacity-0 blur-sm starting:opacity-100 starting:blur-none transition-[opacity,filter] delay-1300 duration-300 ease-soft";
const QUEEN = "size-[92%] starting:scale-75 starting:opacity-0 starting:blur-sm transition-[opacity,filter,scale] delay-1300 duration-500 ease-soft";

/** Под пешкой видно, что было на поле до неё: награда или открытый уровень. */
function under(progress: Progress, rank: number, square: number): Look {
  return lookOf({ ...progress, level: -1 }, rank * RANK_LEVELS + square - 1);
}
