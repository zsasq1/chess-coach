const TWICE = { ms: 500, px: 24 };

/**
 * Только для партии: в задачах быстро нажимать разные кнопки на одном месте — обычное дело.
 * Второе касание двойного нажатия, под которым уже оказалась другая кнопка: на месте «Подтвердить» встаёт «Отменить», и ход пропал бы.
 * Одну и ту же кнопку можно нажимать как угодно быстро.
 */
export function ignoreEcho(): () => void {
  let last: { button: Element | null; at: number; x: number; y: number } | null = null;
  const check = (event: MouseEvent) => {
    // У нажатия с клавиатуры места нет.
    if (event.detail === 0) return;
    const button = (event.target as Element).closest("button, a");
    const { timeStamp: at, clientX: x, clientY: y } = event;
    if (last?.button && button && button !== last.button && at - last.at < TWICE.ms && Math.hypot(x - last.x, y - last.y) < TWICE.px) {
      event.stopPropagation();
      event.preventDefault();
      return;
    }
    last = { button, at, x, y };
  };
  document.addEventListener("click", check, true);
  return () => document.removeEventListener("click", check, true);
}
