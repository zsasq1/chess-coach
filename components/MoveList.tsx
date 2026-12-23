"use client";

import { useEffect, useRef } from "react";
import type { MoveRecord } from "@/lib/game/types";
import { MoveBadge } from "./MoveBadge";
import { San } from "./San";

type Row = { number: number; white?: number; black?: number };

export function MoveList({
  moves, startFen, current, onSelect, badges = true,
}: {
  moves: MoveRecord[];
  startFen: string;
  current: number;
  onSelect?: (index: number) => void;
  /** player — только у ходов ученика: во время партии оценка хода тренера была бы подсказкой. */
  badges?: boolean | "player";
}) {
  const active = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const element = active.current;
    const list = element?.closest("ol");
    if (!element || !list) return;
    // Прокручиваем только сам список, а не страницу.
    list.scrollTo({ top: element.offsetTop - list.clientHeight / 2, left: element.offsetLeft - list.clientWidth / 2 });
  }, [current, moves]);

  const parts = startFen.split(" ");
  const offset = parts[1] === "b" ? 1 : 0;
  const first = Number(parts[5]) || 1;
  const rows: Row[] = [];
  moves.forEach((_, index) => {
    const ply = index + offset;
    const row = (rows[Math.floor(ply / 2)] ??= { number: first + Math.floor(ply / 2) });
    if (ply % 2 === 0) row.white = index;
    else row.black = index;
  });

  const cell = (index: number | undefined) => {
    if (index === undefined) return <span className="wide:flex-1" />;
    const move = moves[index];
    const selected = index === current;
    return (
      <button
        type="button"
        ref={selected ? (element) => { active.current = element; } : undefined}
        aria-current={selected || undefined}
        disabled={!onSelect}
        onClick={() => onSelect?.(index)}
        // На телефоне нажимается вся высота шапки, а видимая плашка прежнего размера. 0.75rem — её поля: без них сдвинется столбец на компьютере.
        className="group flex items-center justify-center max-wide:h-11 max-wide:min-w-11 wide:flex-[1_1_0.75rem]"
      >
        <span className="flex h-8 items-center gap-1.5 rounded border-b-2 border-transparent px-1.5 font-semibold whitespace-nowrap group-aria-[current]:border-muted group-aria-[current]:bg-raised group-enabled:group-hover:bg-raised wide:flex-1">
          <San san={move.san} outline={(index + offset) % 2 === 1} />
          {badges && move.cls && (badges === true || move.by === badges) && <MoveBadge cls={move.cls} size={16} />}
        </span>
      </button>
    );
  };

  if (moves.length === 0) return <p className="px-1 py-2 text-muted">Ходы появятся здесь.</p>;
  return (
    <ol
      aria-label="Ходы партии"
      className="relative flex gap-2 overflow-x-auto wide:h-full wide:flex-col wide:gap-0 wide:overflow-x-hidden wide:overflow-y-auto"
    >
      {rows.map((row) => (
        <li key={row.number} className="flex shrink-0 items-center gap-1 wide:rounded wide:odd:bg-ground/50">
          <span className="min-w-6 pl-1 text-sm text-muted tabular-nums wide:w-9">{row.number}.</span>
          {cell(row.white)}
          {cell(row.black)}
        </li>
      ))}
    </ol>
  );
}
