"use client";

import type { Color } from "chess.js";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useId, useState } from "react";
import { useSettings } from "@/lib/game/settings";
import { bestKey, EXERCISES, isBetter, NO_BOARD, scoreText, type BoardProgress, type Exercise, type Score } from "@/lib/training/board";
import { useProgress } from "@/lib/training/useProgress";
import { openView, useViewTop } from "@/lib/view";
import { CARD, CardBody } from "../Card";
import { CoachBubble } from "../CoachBubble";
import { Loading, PageBody, Problem } from "../Page";
import { preloadBoard } from "../preloadBoard";
import { FindSquare } from "./board/FindSquare";
import { KnightPath } from "./board/KnightPath";
import { ReadMove } from "./board/ReadMove";
import { Result } from "./board/Result";

const SCREENS = { find: FindSquare, knight: KnightPath, read: ReadMove };
type Save = (change: (now: BoardProgress) => BoardProgress) => Promise<void>;

/** Тренажёр доски. Упражнение записано в адресе: ?step=find. */
export const BoardScreen = () => <Suspense><Screen /></Suspense>;

function Screen() {
  const step = useSearchParams().get("step");
  const exercise = EXERCISES.find(({ id }) => id === step)?.id;
  const { progress, save, problem } = useProgress<BoardProgress>("board", NO_BOARD);
  useViewTop(step);
  useEffect(() => void preloadBoard(), []);

  if (exercise && progress) return <Attempts key={exercise} exercise={exercise} progress={progress} save={save} problem={problem} />;
  return (
    <PageBody title="Тренажёр доски" back={{ href: "/lessons", label: "Все уроки" }}>
      {exercise ? <Loading /> : <Intro progress={progress} save={save} problem={problem} />}
    </PageBody>
  );
}

function Intro({ progress, save, problem }: { progress: BoardProgress | null; save: Save; problem: string | null }) {
  const coachName = useSettings((state) => state.coachName);
  const side = progress?.side === "b" ? "b" : "w";
  return (
    <div className="grid gap-4 wide:grid-cols-[minmax(20rem,28rem)_minmax(0,1fr)] wide:items-start wide:gap-x-10">
      <div className="cascade flex flex-col gap-4">
        {problem && <Problem text={problem} />}
        <CoachBubble mood="calm" name={coachName}>
          <p className="text-[0.9375rem] leading-snug wide:text-base">
            Когда поля и ходы коня видно сразу, партия читается легче. За чёрных и без подписей труднее, поэтому у каждого выбора свой лучший результат.
          </p>
        </CoachBubble>
        <div className="flex flex-col gap-3">
          <Choice
            label="Сторона" value={progress?.side} options={[["w", "Белые"], ["random", "Случайно"], ["b", "Чёрные"]]}
            onChange={(side) => void save((now) => ({ ...now, side }))}
          />
          <Choice
            label="Буквы и цифры" value={progress?.labels} options={[[true, "Есть"], [false, "Нет"]]}
            onChange={(labels) => void save((now) => ({ ...now, labels }))}
          />
        </div>
      </div>
      <ul className="cascade flex flex-col gap-1 [--after:2]" aria-label="Упражнения">
        {EXERCISES.map(({ id, name, short, fen }) => {
          const best = progress?.best[bestKey(id, progress)];
          return (
            <li key={id}>
              <button type="button" className={`${CARD} w-[calc(100%+1rem)] cursor-pointer text-left`} onClick={() => openView(`?step=${id}`)}>
                <CardBody name={name} short={short} fen={fen} side={side} note={best ? `Лучший результат: ${scoreText(best)}` : null} />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Choice<T extends string | boolean>({ label, value, options, onChange }: {
  label: string;
  /** Нет — прежний выбор ещё не загрузился. */
  value?: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <fieldset>
      <legend className="mb-1.5 font-semibold">{label}</legend>
      <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-panel p-1">
        {options.map(([option, name]) => (
          <label
            key={name}
            className="grid h-11 cursor-pointer place-items-center rounded-lg font-semibold text-muted transition-colors duration-200 has-checked:bg-raised has-checked:text-ink has-focus-visible:outline-3 has-focus-visible:outline-brass"
          >
            <input type="radio" name={id} className="sr-only" checked={option === value} disabled={value === undefined} onChange={() => onChange(option)} />
            {name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const toss = (side: BoardProgress["side"]): Color => (side === "random" ? (Math.random() < 0.5 ? "w" : "b") : side);

/** Подходы один за другим, после каждого итог. */
function Attempts({ exercise, progress, save, problem }: { exercise: Exercise; progress: BoardProgress; save: Save; problem: string | null }) {
  const [{ attempt, side }, setRun] = useState(() => ({ attempt: 0, side: toss(progress.side) }));
  /** before — лучший результат до этого подхода. */
  const [result, setResult] = useState<{ score: Score; marks: boolean[]; before?: Score } | null>(null);

  function finish(score: Score, marks: boolean[]) {
    const key = bestKey(exercise, progress);
    const before = progress.best[key];
    setResult({ score, marks, before });
    if (!before || isBetter(score, before)) void save((now) => ({ ...now, best: { ...now.best, [key]: score } }));
  }
  function restart() {
    setResult(null);
    setRun({ attempt: attempt + 1, side: toss(progress.side) });
  }

  if (result) return <Result exercise={exercise} {...result} problem={problem} onRestart={restart} />;
  const Exercise = SCREENS[exercise];
  return <Exercise key={attempt} side={side} labels={progress.labels} onFinish={finish} onRestart={restart} />;
}
