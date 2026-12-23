"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CLASS_LABEL } from "@/lib/engine/classify";
import { signedScore } from "@/lib/game/report";
import type { SavedGame } from "@/lib/game/types";
import { classColor, MoveBadge } from "../MoveBadge";
import { moveName } from "./moveName";

/** Ближе этого к точке палец выбирает её, а не соседний ход: в длинной партии на ход приходится три пикселя. */
const SNAP = 6;

/** График шансов: светлая часть — белые. Проведи по нему, чтобы увидеть ходы; отпустишь — откроется разбор. */
export function ReviewGraph({ game, keys, onOpen }: { game: SavedGame; keys: number[]; onOpen: (index: number) => void }) {
  const { moves } = game;
  const total = moves.length;
  const plot = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<number | null>(null);

  const x = (index: number) => ((index + 1) / total) * 100;
  const y = (index: number) => (1 - (moves[index]?.white ?? 0.5)) * 100;
  // Линия выходит за поля до самых краёв, а точки остаются внутри полей и не обрезаются.
  let line = `M-20 ${y(-1)}H0`;
  for (let i = 0; i < total; i++) {
    const middle = (x(i - 1) + x(i)) / 2;
    line += `C${middle} ${y(i - 1)} ${middle} ${y(i)} ${x(i)} ${y(i)}`;
  }

  function seek(event: PointerEvent): number {
    const { left, width } = plot.current!.getBoundingClientRect();
    const far = (index: number) => Math.abs(left + (x(index) / 100) * width - event.clientX);
    const near = keys.reduce((best, key) => (far(key) < far(best) ? key : best), keys[0] ?? -1);
    if (near >= 0 && far(near) <= SNAP) return near;
    return Math.max(0, Math.min(total - 1, Math.round(((event.clientX - left) / width) * total) - 1));
  }

  function onKeyDown(event: KeyboardEvent) {
    const now = at ?? 0;
    const to = { ArrowLeft: now - 1, ArrowDown: now - 1, ArrowRight: now + 1, ArrowUp: now + 1, Home: 0, End: total - 1 }[event.key];
    if (to !== undefined) setAt(Math.max(0, Math.min(total - 1, to)));
    else if (event.key === "Enter" || event.key === " ") onOpen(now);
    else return;
    event.preventDefault();
  }

  const move = at === null ? null : moves[at];
  const text = (index: number) =>
    [moveName(game, index), moves[index].cls && CLASS_LABEL[moves[index].cls].toLowerCase(), signedScore(moves[index])].filter(Boolean).join(", ");

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="График партии: светлая часть — шансы белых. Стрелки выбирают ход, Enter открывает его разбор"
      aria-valuemin={1}
      aria-valuemax={total}
      aria-valuenow={(at ?? 0) + 1}
      aria-valuetext={text(at ?? 0)}
      onKeyDown={onKeyDown}
      onFocus={() => setAt((now) => now ?? 0)}
      onBlur={() => setAt(null)}
      onPointerDown={(event) => setAt(seek(event))}
      onPointerMove={(event) => setAt(seek(event))}
      onPointerLeave={() => setAt(null)}
      onPointerCancel={() => setAt(null)}
      onPointerUp={(event) => event.button === 0 && onOpen(seek(event))}
      className="relative h-18 cursor-pointer touch-pan-y rounded-lg select-none wide:h-32"
      data-testid="graph"
    >
      <div className="absolute inset-0 overflow-hidden rounded-[inherit] bg-raised">
        <div className="absolute inset-2">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full overflow-visible" aria-hidden="true">
            <path d={`${line}H120V200H-20z`} fill="var(--color-paper)" />
            <path d="M-20 50H120" stroke="#8f8c86" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
      </div>
      <div ref={plot} className="absolute inset-2">
        {move && <span className="absolute -inset-y-2 w-0.5 -translate-x-1/2 bg-brass" style={{ left: `${x(at!)}%` }} />}
        {keys.map((index) => (
          <span
            key={index}
            data-testid="graph-dot"
            className={`absolute size-2.5 -translate-1/2 rounded-full shadow-[0_0_0_1px_rgb(39_37_35/0.35)] transition-[scale] duration-200 ease-soft ${index === at ? "z-10 scale-150" : ""}`}
            style={{ left: `${x(index)}%`, top: `${y(index)}%`, background: classColor(moves[index].cls!) }}
          />
        ))}
        {move && (
          <span
            data-testid="graph-tip"
            aria-hidden="true"
            className="pointer-events-none absolute bottom-full z-20 mb-4 flex items-center gap-1.5 rounded-lg bg-panel px-2.5 py-1.5 text-[0.9375rem] font-semibold whitespace-nowrap shadow-lg ring-1 ring-line"
            // Сдвиг на ту же долю ширины держит подпись внутри графика у обоих краёв.
            style={{ left: `${x(at!)}%`, translate: `-${x(at!)}% 0` }}
          >
            {move.cls && <MoveBadge cls={move.cls} />}
            {moveName(game, at!)}
            <span className="text-muted tabular-nums">{signedScore(move)}</span>
          </span>
        )}
      </div>
    </div>
  );
}
