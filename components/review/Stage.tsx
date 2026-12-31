import type { ReactNode } from "react";
import { HoldButton } from "../HoldButton";

/**
 * Экран разбора и анализа. На телефоне блоки идут сверху вниз с равными промежутками (.stage),
 * высота у них постоянная, поэтому доска не двигается. На компьютере слева шкала и доска,
 * справа панель той же высоты.
 */
export function Stage({ bar, coach, board, moves, children }: { bar: ReactNode; coach: ReactNode; board: ReactNode; moves: ReactNode; children: ReactNode }) {
  return (
    <div className="stage h-[max(calc(var(--screen)-var(--topbar)),34rem)] [--coach:5.25rem] tall:[--coach:10.5rem] not-tall:[--gap:0.625rem] wide:mx-auto wide:grid wide:h-auto wide:max-w-6xl wide:grid-cols-[auto_minmax(0,calc(100dvh-5.75rem))_minmax(20rem,36%)] wide:grid-rows-[auto_minmax(0,1fr)_auto] wide:justify-center wide:px-6">
      <div aria-hidden="true" className="hidden rounded-xl bg-panel wide:col-start-3 wide:row-span-3 wide:row-start-1 wide:ml-5 wide:block" />
      {bar && <div className="px-4 wide:col-start-1 wide:row-span-3 wide:row-start-1 wide:pr-2 wide:pl-0">{bar}</div>}
      <div className="stage-coach px-4 wide:col-start-3 wide:row-start-1 wide:ml-5 wide:flex wide:h-40 wide:flex-col wide:justify-end wide:pt-4">{coach}</div>
      {/* На совсем низком экране доска чуть уже: тренеру нужны хотя бы четыре строки. */}
      <div className="mx-auto w-full max-w-[max(18rem,calc(var(--screen)-var(--topbar)-15.5rem))] tall:max-w-[calc(var(--screen)-var(--topbar)-var(--safe-bottom)-16.25rem)] wide:col-start-2 wide:row-span-3 wide:row-start-1 wide:max-w-none!">
        {board}
      </div>
      <div className="animate-appear [--from-y:0] wide:col-start-3 wide:row-start-2 wide:ml-5 wide:min-h-0 wide:px-4 wide:py-3">{moves}</div>
      <div className="cascade cascade-row flex gap-1 px-4 [--after:1] wide:col-start-3 wide:row-start-3 wide:ml-5 wide:pb-4">{children}</div>
    </div>
  );
}

const STROKE = { fill: "none", stroke: "currentColor", strokeWidth: 2.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const SOLID = { ...STROKE, fill: "currentColor", strokeWidth: 1.6 } as const;
const STAR = "M12 3.6l2.6 5.4 5.9.8-4.300 4.100 1 5.900L12 17l-5.200 2.800 1-5.900L3.500 9.800l5.900-.8z";

const GLYPHS = {
  star: <path {...SOLID} d={STAR} />,
  best: (
    <>
      <circle cx="12" cy="12" r="10.500" fill="currentColor" />
      <path d={STAR} transform="translate(12 11.700) scale(.68) translate(-12 -11.700)" fill="var(--color-ground)" />
    </>
  ),
  show: <path {...SOLID} strokeWidth="2.600" d="M7.500 5.200v13.600L18.800 12z" />,
  retry: <path {...STROKE} d="M19.500 12a7.500 7.500 0 1 1-2.300-5.400M19.800 3.200v4.500h-4.500" />,
  undo: <path {...SOLID} strokeWidth="1.400" d="M10 4.500 2.800 10.700 10 17v-3.800c5.200-.2 8.600 1.500 11.200 5.300-.6-6-4.200-9.700-11.200-10.200z" />,
  flag: <><path {...STROKE} d="M4.800 4.500v16.500" /><path {...SOLID} d="M5.500 4.500c4-2 7 2 14.500-.300v9.800c-7.500 2.300-10.500-1.700-14.500.300z" /></>,
  hint: (
    <>
      <path {...SOLID} strokeWidth="1" d="M12 6.800a5.200 5.200 0 0 1 3.200 9.300c-.7.6-.9 1-.9 1.900H9.700c0-.9-.2-1.300-.9-1.900A5.200 5.200 0 0 1 12 6.800z" />
      <path {...STROKE} strokeWidth="1.900" d="M10.200 21h3.600M12 2.200v.6M5.400 4.900l.4.400M18.600 4.900l-.4.400M2.700 11.500h.600M20.700 11.500h.600" />
    </>
  ),
  eye: <><path {...STROKE} strokeWidth="2.300" d="M2.500 12C5 7.800 8.300 5.700 12 5.700s7 2.100 9.500 6.300c-2.500 4.200-5.800 6.300-9.500 6.300S5 16.200 2.500 12z" /><circle cx="12" cy="12" r="3.400" fill="currentColor" /></>,
  blind: <path {...STROKE} strokeWidth="2.300" d="M9.300 6c.9-.2 1.800-.3 2.700-.3 3.700 0 7 2.100 9.500 6.300-.8 1.300-1.600 2.400-2.500 3.300M15.500 17.600c-1.100.5-2.300.7-3.500.7-3.700 0-7-2.100-9.500-6.300 1.200-2 2.600-3.500 4.100-4.600M4 3.500l16.500 17" />,
  last: <><path {...STROKE} d="M18.500 5.500v13" /><path {...SOLID} d="M5.500 6v12l9-6z" /></>,
  first: <><path {...STROKE} d="M5.500 5.500v13" /><path {...SOLID} d="M18.500 6v12L9.500 12z" /></>,
  flip: <path {...STROKE} d="M8 4.500v14M4 14.700l4 4 4-4M16 19.500v-14M12 9.300l4-4 4 4" />,
  draw: <path {...STROKE} strokeWidth="2.300" d="M4 6.200 6.700 4.500v7M18.500 4.500l-13 15M14.300 14.800c.3-1.400 1.400-2.100 2.700-2.100 1.500 0 2.600.9 2.600 2.200 0 1.900-3.100 2.900-5.300 5.100h5.500" />,
  back: <path {...STROKE} d="M15 5l-7 7 7 7" />,
  next: <path {...STROKE} d="M9 5l7 7-7 7" />,
};

/** Кнопка под доской: значок и подпись под ним. */
export function Tool({
  glyph, label, spoken, active, big, go, act, hold, ...button
}: {
  glyph: keyof typeof GLYPHS;
  label: string;
  /** Полное название, если подпись сокращена. */
  spoken?: string;
  active?: boolean;
  /** Партия: кнопок всего три, поэтому они крупнее. */
  big?: boolean;
  /** То, что тренер советует нажать. */
  go?: boolean;
  /** Что делает кнопка сейчас, если на этом месте бывают разные: по нему узнаём лишнее касание. */
  act?: string;
  /** Пока кнопку держат, нажатие повторяется. */
  hold?: boolean;
  id?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const Button = hold ? HoldButton : "button";
  return (
    <Button
      type="button"
      aria-label={spoken}
      aria-pressed={active || undefined}
      data-act={act}
      className={`flex h-[var(--control)] min-w-0 flex-1 flex-col items-center justify-center rounded-xl leading-none font-semibold whitespace-nowrap transition-[color,opacity,scale] duration-150 select-none hover:text-ink active:scale-94 disabled:pointer-events-none disabled:text-muted disabled:opacity-40 aria-pressed:text-go ${
        big ? "gap-1 text-[0.9375rem] max-[24rem]:text-sm tall:gap-2" : "gap-1.5 text-[0.8125rem] max-[24rem]:text-xs wide:text-xs"
      } ${go ? "text-go" : "text-[#d6d4cf]"}`}
      {...button}
    >
      <svg viewBox="0 0 24 24" className={`shrink-0 ${big ? "size-7" : "size-6"}`} aria-hidden="true">{GLYPHS[glyph]}</svg>
      {label}
    </Button>
  );
}

const STEP = "grid size-11 shrink-0 place-items-center rounded-lg text-muted transition-[color,opacity] hover:text-ink active:text-ink disabled:pointer-events-none disabled:opacity-30 wide:h-10 wide:w-full wide:bg-raised/60";

/** Ход назад или вперёд по краям ленты, а если держать — много ходов подряд. На компьютере эти кнопки стоят рядом под списком. */
export function StepButton({ to, disabled, onClick }: { to: "back" | "next"; disabled: boolean; onClick: () => void }) {
  return (
    <HoldButton aria-label={to === "back" ? "Предыдущий ход" : "Следующий ход"} className={STEP} disabled={disabled} onClick={onClick}>
      <svg viewBox="0 0 24 24" className="size-7 wide:size-6" aria-hidden="true">{GLYPHS[to]}</svg>
    </HoldButton>
  );
}
