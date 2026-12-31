"use client";

import { useEffect, useRef } from "react";
import type { MoveClass } from "@/lib/engine/classify";
import type { MoveRecord } from "@/lib/game/types";
import { useRushing } from "./HoldButton";
import { classColor, MoveBadge } from "./MoveBadge";
import { San } from "./San";

type Row = { number: number; white?: number; black?: number };

/** Поле слева и справа от хода и от номера в ленте (px-1.5): за край может уйти только оно. */
const PADDING = 6;
/** Растушёвка у краёв ленты в разборе. */
const FADE = 20;
/** Доли точки теряются при округлении, поэтому не единица. */
const WHOLE = 0.99;

/** Номера и ходы ленты по порядку. */
const parts = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>("li > *")];

/** Обычные хорошие ходы. В разборе цвет и значок достаются остальным, иначе лента пестрит. */
const PLAIN: MoveClass[] = ["best", "excellent", "good", "book", "forced"];

export function MoveList({
  moves, startFen, current, onSelect, badges = true, keys, snap = false, label = "Ходы партии", empty = "Ходы появятся здесь.",
}: {
  moves: (Pick<MoveRecord, "san" | "cls"> & Partial<Pick<MoveRecord, "by">>)[];
  startFen: string;
  current: number;
  onSelect?: (index: number) => void;
  /** player — только у ходов ученика: во время партии оценка хода тренера была бы подсказкой. */
  badges?: boolean | "player";
  /** Разбор: значок стоит перед ходом, а текущий ход — посередине. Здесь ходы, у которых значок есть всегда. */
  keys?: number[];
  /** Лента без растушёвки: у левого края стоит начало хода, поэтому текущий ход бывает чуть в стороне от середины. */
  snap?: boolean;
  label?: string;
  empty?: string;
}) {
  const review = keys !== undefined;
  const list = useRef<HTMLOListElement>(null);
  const active = useRef<HTMLElement | null>(null);
  const placed = useRef(false);
  useEffect(() => {
    const box = list.current;
    const element = active.current;
    if (!box || (!element && !review)) return;
    // Прокручиваем только сам список, а не страницу.
    if (!review) {
      box.scrollTo({ top: element!.offsetTop - box.clientHeight / 2, left: element!.offsetLeft - box.clientWidth / 2 });
      return;
    }
    const calm = !placed.current || useRushing.getState() || matchMedia("(prefers-reduced-motion: reduce)").matches;
    placed.current = true;
    let left = element ? element.offsetLeft + (element.offsetWidth - box.clientWidth) / 2 : 0;
    if (snap) {
      const starts = parts(box).map((part) => part.offsetLeft + PADDING - 1);
      // Пока слева пусто, ровнять нечего.
      if (starts[0] < left) left = starts.reduce((best, start) => (Math.abs(start - left) < Math.abs(best - left) ? start : best));
    }
    box.scrollTo({
      top: element ? element.offsetTop + (element.offsetHeight - box.clientHeight) / 2 : 0,
      left,
      behavior: calm ? "instant" : "smooth",
    });
  }, [current, moves, review, snap]);

  // В ленте на телефоне видны только целые ходы: от половинки фигуры у края остаётся грязь.
  useEffect(() => {
    const box = list.current;
    if (!box || !review) return;
    const watcher = new IntersectionObserver(
      (seen) => seen.forEach(({ target, intersectionRatio }) => target.toggleAttribute("data-cut", intersectionRatio < WHOLE)),
      { root: box, rootMargin: `0px ${snap ? PADDING : PADDING - FADE}px`, threshold: WHOLE },
    );
    parts(box).forEach((part) => watcher.observe(part));
    return () => watcher.disconnect();
  }, [moves.length, startFen, review, snap]);

  const position = startFen.split(" ");
  const offset = position[1] === "b" ? 1 : 0;
  const first = Number(position[5]) || 1;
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
    const loud = review && Boolean(badges) && move.cls !== undefined && !PLAIN.includes(move.cls);
    const marked = review
      ? Boolean(badges) && move.cls !== undefined && (loud || keys.includes(index))
      : badges && move.cls && (badges === true || move.by === badges);
    const badge = marked && <MoveBadge cls={move.cls!} size={review ? 18 : 16} />;
    return (
      <button
        type="button"
        ref={selected ? (element) => { active.current = element; } : undefined}
        aria-current={selected || undefined}
        disabled={!onSelect}
        onClick={() => onSelect?.(index)}
        // На телефоне нажимается вся высота шапки, а видимая плашка прежнего размера. 0.75rem — её поля: без них сдвинется столбец на компьютере.
        className="group flex items-center justify-center max-wide:data-cut:pointer-events-none max-wide:data-cut:opacity-0 max-wide:h-11 max-wide:min-w-11 wide:flex-[1_1_0.75rem]"
      >
        {review && <span className={`flex shrink-0 wide:w-5 ${marked ? "max-wide:mr-0.5" : ""}`}>{badge}</span>}
        <span
          className="flex h-8 items-center gap-1.5 rounded border-b-2 border-transparent px-1.5 font-semibold whitespace-nowrap group-aria-[current]:border-muted group-aria-[current]:bg-raised group-enabled:group-hover:bg-raised wide:flex-1"
          style={loud ? { color: `color-mix(in srgb, ${classColor(move.cls!)} 82%, white)` } : undefined}
        >
          <San san={move.san} outline={(index + offset) % 2 === 1} />
          {!review && badge}
        </span>
      </button>
    );
  };

  if (moves.length === 0) return <p className="px-1 py-2 text-muted">{empty}</p>;
  return (
    <ol
      ref={list}
      aria-label={label}
      // Пустые края в разборе нужны, чтобы и первый ход встал посередине ленты.
      className={`relative flex gap-2 overflow-x-auto wide:h-full wide:flex-col wide:gap-0 wide:overflow-x-hidden wide:overflow-y-auto ${
        review ? "max-wide:scroll-px-5 [scrollbar-width:none] max-wide:before:w-1/2 max-wide:before:shrink-0 max-wide:after:w-1/2 max-wide:after:shrink-0 wide:[scrollbar-width:thin]" : ""
      }`}
    >
      {rows.map((row) => (
        <li key={row.number} className="flex shrink-0 items-center gap-1 wide:rounded wide:odd:bg-ground/50">
          {/* Номер без своего хода не нужен. */}
          <span className={`min-w-6 pl-1 text-sm text-muted tabular-nums wide:w-9 ${review ? "max-wide:min-w-6.5 max-wide:pl-1.5 max-wide:data-cut:opacity-0 max-wide:[&:has(+[data-cut])]:opacity-0" : ""}`}>{row.number}.</span>
          {review && row.white === undefined ? <span className="text-muted max-wide:data-cut:opacity-0 wide:flex-1">…</span> : cell(row.white)}
          {cell(row.black)}
        </li>
      ))}
    </ol>
  );
}
