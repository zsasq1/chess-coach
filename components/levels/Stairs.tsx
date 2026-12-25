import { LESSON_GOAL, LESSON_STEPS } from "@/lib/game/levels";

const RATINGS = LESSON_STEPS.map(({ from, to }) => `рейтинг ${from}–${to}`);

/** Ступени сложности урока. Каждая заполняется снизу по мере решения. names — чем ступени отличаются. */
export function Stairs({
  solved, selected, suited, onPick, names = RATINGS,
}: { solved: number[]; selected: number; suited: number | null; onPick: (step: number) => void; names?: string[] }) {
  return (
    <div role="group" aria-label="Сложность">
      <div className="cascade cascade-row flex items-end gap-1.5 [--after:3]">
        {solved.map((count, step) => (
          <button
            key={step}
            type="button"
            aria-pressed={step === selected}
            aria-label={`Ступень ${step + 1}, ${names[step]}, решено ${Math.min(count, LESSON_GOAL)} из ${LESSON_GOAL}`}
            className="relative flex-1 overflow-hidden rounded-md bg-raised text-lg font-bold text-muted aria-pressed:text-ink aria-pressed:outline-3 aria-pressed:outline-paper"
            style={{ height: `${2.75 + step * 0.5}rem` }}
            onClick={() => onPick(step)}
          >
            <span className="absolute inset-x-0 bottom-0 bg-go-edge" style={{ height: `${Math.min(100, (count / LESSON_GOAL) * 100)}%` }} aria-hidden="true" />
            <span className="relative">{step + 1}</span>
          </button>
        ))}
      </div>
      <p className="mt-2 flex animate-appear flex-wrap [--i:4] justify-between gap-x-3 leading-snug" aria-live="polite">
        <span><b>Ступень {selected + 1}</b> <span className="text-muted">· {names[selected]}</span></span>
        <span className="text-muted">
          {solved[selected] > 0 ? `Решено ${Math.min(solved[selected], LESSON_GOAL)} из ${LESSON_GOAL}` : selected === suited ? "Подходит тебе" : ""}
        </span>
      </p>
    </div>
  );
}
