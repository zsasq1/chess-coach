"use client";

import { useSettings } from "@/lib/game/settings";
import { CoachBubble } from "../CoachBubble";

/** Пока движок оценивает ходы. share — доля готовых ходов, 0…1. */
export function Grading({ share }: { share: number }) {
  const { coachName } = useSettings();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 p-4">
      <CoachBubble mood="focus" name={coachName}><p>Смотрю каждый ход партии. Это займёт несколько секунд.</p></CoachBubble>
      <progress className="w-full" value={share} aria-label="Отчёт готовится" />
    </div>
  );
}
