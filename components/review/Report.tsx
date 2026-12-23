"use client";

import type { ReviewSummary } from "@/lib/coach/schema";
import { CLASS_LABEL } from "@/lib/engine/classify";
import type { Report as ReportData } from "@/lib/game/report";
import { useSettings } from "@/lib/game/settings";
import type { SavedGame } from "@/lib/game/types";
import { CoachBubble } from "../CoachBubble";
import { CLASS_ORDER, MoveBadge } from "../MoveBadge";

/** Главный экран отчёта. Заготовка. */
export function Report({
  report, summary, onOpen, onSkills,
}: {
  game: SavedGame;
  report: ReportData;
  summary: ReviewSummary | null;
  /** Открыть разбор по ходам на этом ходе. */
  onOpen: (index: number) => void;
  /** Открыть окно навыков; focus — какой показать первым. */
  onSkills: (focus: string | null) => void;
}) {
  const { coachName } = useSettings();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <CoachBubble mood={report.mood} name={coachName}><p>{summary?.good ?? report.headline}</p></CoachBubble>
      <p>Точность {report.accuracy.player} и {report.accuracy.coach}</p>
      <ul>
        {CLASS_ORDER.map((cls) => (
          <li key={cls} className="flex gap-2">{report.counts.player[cls] ?? 0} <MoveBadge cls={cls} /> {report.counts.coach[cls] ?? 0} {CLASS_LABEL[cls]}</li>
        ))}
      </ul>
      <button type="button" className="btn" onClick={() => onSkills(null)}>Навыки +{report.skills.length}</button>
      <button type="button" className="btn btn-go btn-big" onClick={() => onOpen(0)}>Смотреть отчёт</button>
    </div>
  );
}
