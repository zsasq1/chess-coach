"use client";

import { useSettings } from "@/lib/game/settings";
import { CoachBubble } from "../CoachBubble";

/** Пока движок оценивает ходы. share — доля готовых ходов, 0…1. Стоит там же, где потом откроется отчёт. */
export function Grading({ share }: { share: number }) {
  const { coachName } = useSettings();
  const percent = Math.round(share * 100);
  return (
    <div className="cascade mx-auto flex max-w-xl flex-col gap-4 px-4 pt-3 wide:pt-0">
      <CoachBubble mood="focus" name={coachName}>
        <p>Смотрю каждый ход партии. Это займёт несколько секунд.</p>
      </CoachBubble>
      <div className="flex h-18 flex-col justify-center gap-2.5">
        <p className="flex justify-between font-semibold" aria-hidden="true">
          Готовлю отчёт <span className="tabular-nums">{percent}%</span>
        </p>
        <div
          role="progressbar"
          aria-label="Отчёт готовится"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="h-3 overflow-hidden rounded-full bg-raised"
        >
          <div className="h-full rounded-full bg-go transition-[translate] duration-500 ease-soft" style={{ translate: `${percent - 100}% 0` }} />
        </div>
      </div>
    </div>
  );
}
