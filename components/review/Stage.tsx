import type { ReactNode } from "react";

/**
 * Экран разбора и анализа. На телефоне блоки идут сверху вниз с равными промежутками (.stage),
 * высота у них постоянная, поэтому доска не двигается. На компьютере слева шкала и доска,
 * справа панель той же высоты.
 */
export function Stage({ bar, coach, board, moves, children }: { bar: ReactNode; coach: ReactNode; board: ReactNode; moves: ReactNode; children: ReactNode }) {
  return (
    <div className="stage h-[max(calc(var(--screen)-var(--topbar)),34rem)] [--coach:5.25rem] [--gap:0.625rem] tall:[--coach:10.5rem] tall:[--gap:0.6875rem] wide:mx-auto wide:grid wide:h-auto wide:max-w-6xl wide:grid-cols-[auto_minmax(0,calc(100dvh-5.75rem))_minmax(20rem,36%)] wide:grid-rows-[auto_minmax(0,1fr)_auto] wide:justify-center wide:px-6">
      <div aria-hidden="true" className="hidden rounded-xl bg-panel wide:col-start-3 wide:row-span-3 wide:row-start-1 wide:ml-5 wide:block" />
      {bar && <div className="px-4 wide:col-start-1 wide:row-span-3 wide:row-start-1 wide:pr-2 wide:pl-0">{bar}</div>}
      <div className="stage-coach px-4 wide:col-start-3 wide:row-start-1 wide:ml-5 wide:flex wide:h-40 wide:flex-col wide:justify-end wide:pt-4">{coach}</div>
      {/* На совсем низком экране доска чуть уже: тренеру нужны хотя бы четыре строки. */}
      <div className="mx-auto w-full max-w-[max(18rem,calc(var(--screen)-var(--topbar)-15.5rem))] tall:max-w-[calc(var(--screen)-var(--topbar)-19rem)] wide:col-start-2 wide:row-span-3 wide:row-start-1 wide:max-w-none!">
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
  undo: <path {...STROKE} d="M9 6 4.500 10.500 9 15M4.500 10.500h9.500a5 5 0 0 1 0 10h-2.500" />,
  first: <><path {...STROKE} d="M5.500 5.500v13" /><path {...SOLID} d="M18.500 6v12L9.500 12z" /></>,
  flip: <path {...STROKE} d="M8 4.500v14M4 14.700l4 4 4-4M16 19.500v-14M12 9.300l4-4 4 4" />,
  back: <path {...STROKE} d="M15 5l-7 7 7 7" />,
  next: <path {...STROKE} d="M9 5l7 7-7 7" />,
};

/** Кнопка под доской: значок и подпись под ним. */
export function Tool({
  glyph, label, spoken, active, ...button
}: {
  glyph: keyof typeof GLYPHS;
  label: string;
  /** Полное название, если подпись сокращена. */
  spoken?: string;
  active?: boolean;
  id?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={spoken}
      aria-pressed={active || undefined}
      className="flex h-[var(--control)] min-w-0 flex-1 flex-col items-center justify-center gap-1.5 rounded-xl text-[0.8125rem] leading-none font-semibold whitespace-nowrap text-muted transition-[color,opacity,scale] duration-150 select-none hover:text-ink active:scale-94 disabled:pointer-events-none disabled:opacity-40 aria-pressed:text-go max-[24rem]:text-xs wide:text-xs"
      {...button}
    >
      <svg viewBox="0 0 24 24" className="size-6 shrink-0" aria-hidden="true">{GLYPHS[glyph]}</svg>
      {label}
    </button>
  );
}

const STEP = "grid size-11 shrink-0 place-items-center rounded-lg text-muted transition-[color,opacity] hover:text-ink disabled:pointer-events-none disabled:opacity-30 wide:h-10 wide:w-full wide:bg-raised/60";

/** Ход назад или вперёд по краям ленты. На компьютере эти кнопки стоят рядом под списком. */
export function StepButton({ to, disabled, onClick }: { to: "back" | "next"; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={to === "back" ? "Предыдущий ход" : "Следующий ход"} className={STEP} disabled={disabled} onClick={onClick}>
      <svg viewBox="0 0 24 24" className="size-7 wide:size-6" aria-hidden="true">{GLYPHS[to]}</svg>
    </button>
  );
}
