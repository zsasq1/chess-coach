"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

/** С этого остатка видны десятые доли секунды. */
export const HURRY_MS = 20_000;

/** «9:58», «0:19.4», а когда время вышло — «0:00». next — через сколько мс изменится видимая цифра. */
export function clockFace(left: number): { text: string; next: number } {
  if (left <= 0) return { text: "0:00", next: Infinity };
  const tenths = left < HURRY_MS;
  const seconds = tenths ? Math.floor(left / 1000) : Math.ceil(left / 1000);
  return {
    text: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}${tenths ? `.${Math.floor((left % 1000) / 100)}` : ""}`,
    next: tenths ? left % 100 : left - (seconds - 1) * 1000,
  };
}

/**
 * Пишет время прямо в страницу, минуя React: доска и строки игроков об этом не знают.
 * Просыпается, только когда меняется видимая цифра. from — остаток в миг at, by — куда идёт время, 0 — стоит.
 */
function useTicking(node: RefObject<HTMLElement | null>, from: number, at: number, by: -1 | 0 | 1, face: typeof clockFace): void {
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const left = from + by * Math.max(0, performance.now() - at);
      const { text, next } = face(left);
      node.current!.textContent = text;
      node.current!.toggleAttribute("data-hurry", left < HURRY_MS);
      // Лишняя миллисекунда — чтобы точно перейти границу.
      if (by && next < Infinity) timer = setTimeout(tick, next + 1);
    };
    tick();
    return () => clearTimeout(timer);
  }, [node, from, at, by, face]);
}

/** Часы игрока. Идущие — светлые, стоящие — тусклые, а когда времени почти нет — красные. */
export function Clock({ left, at, running, label }: { left: number; at: number; running: boolean; label: string }) {
  const face = useRef<HTMLSpanElement>(null);
  useTicking(face, left, at, running ? -1 : 0, clockFace);
  return (
    <span
      role="timer"
      aria-label={label}
      data-running={running || undefined}
      className="grid h-10 w-[6.5rem] shrink-0 place-items-center rounded-lg bg-panel text-[1.625rem] leading-none font-bold text-muted tabular-nums transition-colors duration-200 not-tall:h-9 not-tall:w-23 tiny:w-21! not-tall:text-[1.375rem] wide:h-12! wide:w-28! wide:bg-ground/60 wide:text-[1.75rem]! data-running:bg-paper data-running:text-paper-ink has-data-hurry:text-alarm data-running:has-data-hurry:bg-alarm data-running:has-data-hurry:text-[#2a0a05]"
    >
      <span ref={face} />
    </span>
  );
}

const seconds = (whole: number): string => `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
const down = (left: number) => {
  const whole = Math.max(0, Math.ceil(left / 1000));
  return { text: seconds(whole), next: whole ? left - (whole - 1) * 1000 : Infinity };
};
const up = (gone: number) => ({ text: seconds(Math.floor(gone / 1000)), next: 1000 - (gone % 1000) });

/** Отсчёт внутри фразы: сколько осталось или, с up, сколько прошло. Вслух каждая секунда не читается. */
export function Countdown({ from, at, up: rising = false }: { from: number; at: number; up?: boolean }) {
  const face = useRef<HTMLSpanElement>(null);
  useTicking(face, from, at, rising ? 1 : -1, rising ? up : down);
  return <span ref={face} role="timer" aria-live="off" className="font-semibold tabular-nums" />;
}
