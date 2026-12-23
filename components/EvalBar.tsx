import type { Color } from "chess.js";

/** Шкала показывает шансы белых. На телефоне лежит над доской, на компьютере стоит слева. */
export function EvalBar({
  white, score, orientation, review = false,
}: {
  white: number;
  score: string;
  orientation: Color;
  /** Разбор: шкала выше и с закруглёнными углами, на телефоне белые всегда слева. */
  review?: boolean;
}) {
  const share = Math.max(4, Math.min(96, white * 100));
  const whiteAhead = white >= 0.5;
  const turned = orientation === "b" ? (review ? "wide:rotate-180" : "rotate-180") : "";
  const label = Math.abs(white - 0.5) < 0.03 ? "Позиция равная" : `Преимущество ${whiteAhead ? "белых" : "чёрных"}`;
  return (
    <div
      role="meter"
      aria-label={`Оценка позиции. ${label}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(white * 100)}
      className={`relative w-full overflow-hidden bg-[#454340] wide:rounded-sm wide:h-full wide:w-7 ${review ? "h-5 rounded-md" : "h-4"} ${turned}`}
    >
      <div
        className="absolute inset-y-0 left-0 w-(--share) bg-paper transition-[width,height] duration-500 wide:inset-x-0 wide:top-auto wide:bottom-0 wide:h-(--share) wide:w-full"
        style={{ "--share": `${share}%` } as React.CSSProperties}
      />
      <span
        className={`absolute font-bold wide:text-[0.6875rem] wide:leading-5 tabular-nums ${review ? "text-[0.8125rem] leading-5" : "text-[0.6875rem] leading-4"} ${turned} ${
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
