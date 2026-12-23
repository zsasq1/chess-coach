import type { ReactNode } from "react";
import { awardFor, isPassed, levelRange, RANK_LEVELS, RANKS, rankOf, stepOf, type Award, type Progress } from "@/lib/game/levels";
import { BOARD_IMAGE, PieceImage } from "../PieceImage";

/** Поле вертикали: закрыто, открыто, здесь стоит пешка, уровень пройден или пешка уже превратилась. */
export type Look = { kind: "closed" | "open" | "pawn" | "queen" } | { kind: "passed"; award: Award };

const PAINT: Record<Look["kind"], string> = {
  closed: "rgb(31 30 28 / 0.74)",
  // Та же голубая точка, что и на доске: сюда можно пойти.
  open: "radial-gradient(circle, rgb(92 168 214 / 0.9) 15%, transparent 17%)",
  pawn: "color-mix(in srgb, var(--color-go) 82%, transparent)",
  passed: "color-mix(in srgb, var(--color-go) 26%, transparent)",
  queen: "color-mix(in srgb, var(--color-brass) 85%, transparent)",
};

export function lookOf(progress: Progress, level: number): Look {
  if (progress.started && level === progress.level) return { kind: "pawn" };
  const award = awardFor(progress.best[level] ?? 0);
  if (award) return { kind: "passed", award };
  return { kind: progress.started && level <= progress.open ? "open" : "closed" };
}

/** Пешка превратилась: пройден последний уровень разряда. Лёгкие уровни под ним можно было и пропустить. */
export const isPromoted = (progress: Progress, rank: number): boolean => isPassed(progress, rank * RANK_LEVELS + RANK_LEVELS - 1);

export function SquareFill({ look, children }: { look: Look; children?: ReactNode }) {
  const piece = look.kind === "pawn" ? "wP" : look.kind === "queen" ? "wQ" : look.kind === "passed" ? `w${look.award.piece}` : null;
  return (
    <span className="grid size-full place-items-center" style={{ background: PAINT[look.kind] }}>
      {children ?? (piece && <PieceImage piece={piece} className={look.kind === "passed" ? "size-[74%]" : "size-[92%]"} />)}
    </span>
  );
}

/** Рисунок доски без первой горизонтали: пешки начинают со второй. */
export const FILES_IMAGE = { background: `var(--color-board-dark) ${BOARD_IMAGE} 0 0 / 100% 114.2857%` };

/** «Второй разряд, уровень 3» */
export const levelName = (level: number): string => `${RANKS[rankOf(level)].name}, уровень ${stepOf(level)}`;

export const rangeName = (level: number): string => {
  const { from, to } = levelRange(level);
  return `${from}–${to}`;
};
