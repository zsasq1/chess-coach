import type { Move } from "chess.js";

/** На айфоне и в Firefox вибрации для сайтов нет. */
export const canVibrate = (): boolean => typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

/** Толчок при ходе. Взятие и шах чуть заметнее. */
export function buzz(move?: Move): void {
  if (!canVibrate()) return;
  navigator.vibrate(move && /[+#]/.test(move.san) ? [25, 50, 25] : move?.captured ? 30 : 15);
}
