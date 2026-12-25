import type { Color } from "chess.js";
import type { CSSProperties, ReactNode } from "react";
import { useSettings } from "@/lib/game/settings";
import { EXERCISES, type Exercise } from "@/lib/training/board";
import { ToolRow } from "../../BottomBar";
import { CoachBubble } from "../../CoachBubble";
import { RunStrip } from "../../levels/RunStrip";
import { classColor } from "../../MoveBadge";
import { PageBody } from "../../Page";
import { Tool } from "../../review/Stage";
import { TrainerLayout } from "../../TrainerLayout";
import type { Finish, Run } from "./useRun";

export type ExerciseProps = { side: Color; labels: boolean; onFinish: Finish; onRestart: () => void };
export type Remark = { verdict?: string; good?: boolean; text: string };

export const PAINT = {
  right: "color-mix(in srgb, var(--color-go) 78%, transparent)",
  wrong: "color-mix(in srgb, var(--color-alarm) 72%, transparent)",
  hint: "color-mix(in srgb, var(--color-brass) 48%, transparent)",
  passed: "rgb(62 112 148 / 0.48)",
};

export const page = (exercise: Exercise) => ({
  title: EXERCISES.find(({ id }) => id === exercise)!.name,
  back: { href: "/lessons/board", label: "Все упражнения" },
});

/**
 * Экран подхода. task — то, что назвал тренер: крупно и без анимации, чтобы глаза сразу шли на доску.
 * lines — сколько строк бывает в реплике под ним: место занято сразу, поэтому ничего не прыгает.
 */
export function RunStage({
  exercise, run, total, task, remark, lines, board, choice, children, onRestart,
}: {
  exercise: Exercise;
  run: Run;
  total: number;
  task: ReactNode;
  remark: Remark;
  lines: number;
  board: ReactNode;
  choice?: ReactNode;
  children: ReactNode;
  onRestart: () => void;
}) {
  const coachName = useSettings((state) => state.coachName);
  const { verdict, good, text } = remark;
  return (
    <PageBody {...page(exercise)} aside={<span className="text-muted tabular-nums">{run.at + 1} из {total}</span>} fit>
      <TrainerLayout
        coach={
          <CoachBubble stage mood="calm" name={coachName}>
            {/* Значок фигуры крупнее букв, но строку не растягивает: у него нет своей высоты. */}
            <p
              className="text-[2.5rem] leading-none font-extrabold whitespace-nowrap tall:text-[3.25rem] tall:leading-none [&_span>span]:align-[0.04em] [&_span>span]:text-[1.2em] [&_span>span]:leading-[0]"
              data-testid="task"
            >
              {task}
            </p>
            <div className="mt-0.5 min-h-[calc(var(--lines)*1lh)] text-sm/snug tall:mt-1.5 tall:min-[24rem]:text-[0.9375rem]/snug" style={{ "--lines": lines } as CSSProperties}>
              <p key={`${verdict}${text}`} className="animate-appear">
                {verdict && <strong style={{ color: `color-mix(in srgb, ${classColor(good ? "best" : "mistake")} 72%, black)` }}>{verdict} </strong>}
                {text}
              </p>
            </div>
          </CoachBubble>
        }
        board={
          <>
            {board}
            <div className="px-4 pt-2 wide:px-0 wide:pt-3"><RunStrip marks={run.marks} total={total} /></div>
          </>
        }
      >
        <ToolRow label="Кнопки упражнения" choice={choice} className="h-[var(--control)] max-wide:-mx-4">
          <Tool big glyph="first" label="Сначала" disabled={run.busy || run.fresh} onClick={onRestart} />
          {children}
        </ToolRow>
      </TrainerLayout>
    </PageBody>
  );
}
