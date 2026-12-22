import type { Color } from "chess.js";

/** Шкала показывает шансы белых. На телефоне лежит над доской, на компьютере стоит слева. */
export function EvalBar({ white, score, orientation }: { white: number; score: string; orientation: Color }) {
  const share = Math.max(4, Math.min(96, white * 100));
  const whiteAhead = white >= 0.5;
  const flipped = orientation === "b";
  const label = Math.abs(white - 0.5) < 0.03 ? "Позиция равная" : `Преимущество ${whiteAhead ? "белых" : "чёрных"}`;
  return (
    <div
      role="meter"
      aria-label={`Оценка позиции. ${label}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(white * 100)}
      className={`relative h-4 w-full overflow-hidden bg-[#454340] wide:rounded-sm wide:h-full wide:w-7 ${flipped ? "rotate-180" : ""}`}
    >
      <div
        className="absolute inset-y-0 left-0 w-(--share) bg-paper transition-[width,height] duration-500 wide:inset-x-0 wide:top-auto wide:bottom-0 wide:h-(--share) wide:w-full"
        style={{ "--share": `${share}%` } as React.CSSProperties}
      />
      <span
        className={`absolute text-[0.6875rem] leading-4 font-bold wide:leading-5 tabular-nums ${flipped ? "rotate-180" : ""} ${
          whiteAhead
            ? "left-1.5 text-paper-ink wide:inset-x-0 wide:bottom-0 wide:text-center"
            : "right-1.5 text-paper wide:inset-x-0 wide:top-0 wide:right-0 wide:text-center"
        }`}
      >
        {score}
      </span>
    </div>
  );
}
