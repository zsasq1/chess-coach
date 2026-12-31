"use client";

import { useEffect, useLayoutEffect, useRef, type ComponentProps } from "react";
import { create } from "zustand";

/** Обычное нажатие короче: ходы побегут, только если кнопку держат. */
const HOLD_MS = 350;
/** Первые ходы видно по одному, а длинная партия дальше пролистывается быстрее. */
const STEP_MS = 110;
const RUN_MS = 60;
const RUN_AFTER = 8;
/** За это время после отпускания приходит click. Он от того же касания, лишнего хода быть не должно. */
const ECHO_MS = 400;

/** Ходы бегут под удержанием: доска и лента не доигрывают каждый ход, иначе они отставали бы. */
export const useRushing = create<boolean>(() => false);

/** Кнопка, которая повторяет нажатие, пока её держат. Останавливается сама, когда становится disabled. */
export function HoldButton({ onClick, disabled = false, className = "", ...button }: Omit<ComponentProps<"button">, "onClick"> & { onClick: () => void }) {
  const step = useRef(onClick);
  const stop = useRef(() => {});
  const quietUntil = useRef(0);
  useLayoutEffect(() => {
    step.current = onClick;
  });
  useEffect(() => {
    if (disabled) stop.current();
  }, [disabled]);
  useEffect(() => () => stop.current(), []);

  function press() {
    stop.current();
    quietUntil.current = 0;
    let steps = 0;
    let timer = setTimeout(function repeat() {
      steps++;
      useRushing.setState(true);
      step.current();
      timer = setTimeout(repeat, steps < RUN_AFTER ? STEP_MS : RUN_MS);
    }, HOLD_MS);
    const released = new AbortController();
    stop.current = () => {
      clearTimeout(timer);
      released.abort();
      stop.current = () => {};
      if (!steps) return;
      quietUntil.current = performance.now() + ECHO_MS;
      useRushing.setState(false);
    };
    // Палец мог сойти с кнопки, а сама кнопка — погаснуть, поэтому отпускание ловит окно.
    for (const end of ["pointerup", "pointercancel", "blur"]) addEventListener(end, () => stop.current(), { signal: released.signal });
  }

  return (
    <button
      type="button"
      {...button}
      disabled={disabled}
      // Долгое касание не должно ни прокручивать страницу, ни выделять текст, ни открывать меню.
      className={`touch-none select-none ${className}`}
      onPointerDown={(event) => event.button === 0 && press()}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => performance.now() >= quietUntil.current && onClick()}
    />
  );
}
