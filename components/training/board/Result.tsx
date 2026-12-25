import Link from "next/link";
import { useSettings } from "@/lib/game/settings";
import { isBetter, missesText, scoreText, timeText, type Exercise, type Score } from "@/lib/training/board";
import { CoachBubble } from "../../CoachBubble";
import { RunStrip } from "../../levels/RunStrip";
import { PageBody } from "../../Page";
import { TrainerLayout } from "../../TrainerLayout";
import { page } from "./RunStage";

/** Итог подхода на месте доски. */
export function Result({ exercise, score, marks, before, problem, onRestart }: {
  exercise: Exercise;
  score: Score;
  marks: boolean[];
  before?: Score;
  problem: string | null;
  onRestart: () => void;
}) {
  const coachName = useSettings((state) => state.coachName);
  const record = Boolean(before && isBetter(score, before));
  const text = !before
    ? "Первый результат есть. Теперь его можно улучшать: сначала меньше ошибок, потом быстрее."
    : record
      ? `Новый рекорд! Прежний был такой: ${scoreText(before)}.`
      : `Рекорд пока прежний: ${scoreText(before)}. Попробуешь ещё раз?`;
  return (
    <PageBody {...page(exercise)} fit>
      <TrainerLayout
        coach={
          <CoachBubble stage mood={record ? "champion" : "calm"} name={coachName} text="text-lg/snug max-wide:text-base/snug coach-lg:text-lg/snug">
            <p className="animate-appear">{problem ?? text}</p>
          </CoachBubble>
        }
        board={
          <>
            <div className="flex aspect-square w-full flex-col items-center justify-center gap-1 bg-panel p-4 text-center wide:rounded-md" data-testid="run-result">
              {record && <p className="mb-3 animate-appear rounded-full bg-brass px-4 py-1.5 font-bold text-go-ink [--i:2]">Новый рекорд</p>}
              <p className="animate-appear text-5xl font-extrabold tabular-nums first-letter:uppercase [--i:4]">{missesText(score.misses)}</p>
              <p className="animate-appear text-2xl font-semibold text-muted tabular-nums [--i:6]">{timeText(score.seconds)}</p>
            </div>
            <div className="px-4 pt-2 wide:px-0 wide:pt-3"><RunStrip marks={marks} total={marks.length} /></div>
          </>
        }
      >
        <div className="cascade cascade-row flex items-stretch gap-2.5 [--after:6] wide:min-h-13 wide:gap-2">
          <Link href="/lessons/board" className="btn btn-big flex-1 px-2 whitespace-nowrap wide:px-4">Все упражнения</Link>
          <button type="button" className="btn btn-go btn-big flex-1 px-2 wide:text-lg" onClick={onRestart}>Ещё раз</button>
        </div>
      </TrainerLayout>
    </PageBody>
  );
}
