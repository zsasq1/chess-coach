"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { loadPuzzles, type Lesson, type LessonPuzzle } from "@/data/lessons";
import { api } from "@/lib/client";
import { isPlaced, LESSON_GOAL, LESSON_STEPS, lessonStep, streak, suggestStep } from "@/lib/game/levels";
import { useSettings } from "@/lib/game/settings";
import { useData } from "@/lib/useData";
import { openView, useViewTop } from "@/lib/view";
import { CoachBubble } from "./CoachBubble";
import { LazyBoard } from "./LazyBoard";
import { RunStrip } from "./levels/RunStrip";
import { Stairs } from "./levels/Stairs";
import { useLevels } from "./levels/store";
import { useFile } from "./levels/useFile";
import { Loading, PageBody, Problem } from "./Page";
import { preloadBoard } from "./preloadBoard";
import { PuzzleBoard, puzzleTask } from "./PuzzleBoard";

/** Тема урока и её задачи. Ступень записана в адресе: ?step=3. */
export const LessonScreen = ({ lesson }: { lesson: Lesson }) => <Suspense><Screen lesson={lesson} /></Suspense>;

function Screen({ lesson }: { lesson: Lesson }) {
  const { data: puzzles, failed } = useFile(loadPuzzles, lesson.id);
  const { data, error } = useData<Record<string, string[]>>("/api/lessons");
  const { progress, problem, load } = useLevels();
  const [done, setDone] = useState<string[]>([]);
  const view = useSearchParams().get("step");
  const param = Number(view);
  useViewTop(view);
  useEffect(() => {
    void load();
    void preloadBoard();
  }, [load]);

  const solved = [...(data?.[lesson.id] ?? []), ...done];
  const steps = LESSON_STEPS.map((_, step) => (puzzles ?? []).filter(({ rating }) => lessonStep(rating) === step));
  const counts = steps.map((items) => items.filter(({ id }) => solved.includes(id)).length);
  // Без прогресса решать можно, но подходящую ступень ещё не угадать: ждём обе загрузки или их сбой.
  const ready = Boolean(puzzles && (data || error) && (progress || problem));
  const practising = Number.isInteger(param) && param >= 1 && param <= steps.length;

  if (practising && ready) {
    return <Practice key={param} lesson={lesson} step={param - 1} puzzles={steps[param - 1]} solved={solved} onSolved={(id) => setDone([...done, id])} />;
  }
  const last = puzzles?.find(({ id }) => id === solved.findLast((old) => puzzles.some((p) => p.id === old)));
  return (
    <PageBody title={lesson.name} back={{ href: "/lessons", label: "Все уроки" }}>
      {failed && <Problem text="Задачи не загрузились. Проверь интернет." onRetry={() => location.reload()} />}
      {error && <Problem text={`Прогресс не загрузился. ${error}`} />}
      {practising ? <Loading /> : <Intro lesson={lesson} counts={counts} ready={ready} suggested={suggestStep(progress, counts, last ? lessonStep(last.rating) : null)} placed={isPlaced(progress)} />}
    </PageBody>
  );
}

function Intro({ lesson, counts, ready, suggested, placed }: { lesson: Lesson; counts: number[]; ready: boolean; suggested: number; placed: boolean }) {
  const coachName = useSettings((state) => state.coachName);
  const [picked, setPicked] = useState<number | null>(null);
  const step = picked ?? suggested;
  const { example } = lesson;
  return (
    <div className="cascade grid grid-cols-[1.4fr_1fr] gap-4 wide:grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)] wide:grid-rows-[auto_1fr_auto] wide:gap-x-8">
      <div className="col-span-2 wide:col-span-1 wide:col-start-2">
        <CoachBubble mood="calm" name={coachName}>
          <div className="flex flex-col gap-2 text-[0.9375rem] leading-snug wide:text-base">
            {lesson.text.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </div>
        </CoachBubble>
      </div>
      <div className="overflow-hidden rounded-md wide:col-start-1 wide:row-span-2 wide:row-start-1 wide:max-w-[calc(var(--screen)-12rem)]">
        <LazyBoard id="lesson" fen={example.fen} orientation={example.side} movable={null} arrows={example.arrows} />
      </div>
      <p className="self-center text-[0.9375rem] leading-snug text-muted wide:col-start-1 wide:row-start-3 wide:self-start wide:text-base">{example.caption}</p>
      <div className="contents wide:col-start-2 wide:row-start-2 wide:flex wide:flex-col wide:gap-4">
        <div className="col-span-2 [animation:none]"><Stairs solved={counts} selected={step} suited={placed ? suggested : null} onPick={setPicked} /></div>
        {/* На маленьком экране кнопка видна сразу, не дожидаясь прокрутки. */}
        <div className="sticky bottom-0 col-span-2 -mx-4 animate-appear [--i:5] -my-3 bg-linear-to-t from-ground from-70% to-transparent px-4 pt-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] wide:static wide:m-0 wide:bg-none wide:p-0">
          <button type="button" className="btn btn-go btn-big w-full wide:min-h-13 wide:text-lg" disabled={!ready} onClick={() => openView(`?step=${step + 1}`)}>
            {counts[step] > 0 ? "Продолжить задачи" : "Решать задачи"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Practice({ lesson, step, puzzles, solved, onSolved }: { lesson: Lesson; step: number; puzzles: LessonPuzzle[]; solved: string[]; onSolved: (id: string) => void }) {
  const coachName = useSettings((state) => state.coachName);
  // Решённая задача, пока ученик не нажал «Следующая».
  const [held, setHeld] = useState<LessonPuzzle | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [marks, setMarks] = useState<boolean[]>([]);
  const [reached, setReached] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const count = puzzles.filter(({ id }) => solved.includes(id)).length;
  // Идём от лёгких к трудным; задачи с ошибкой возвращаются в конце.
  const puzzle = held ?? puzzles.find(({ id }) => !solved.includes(id) && !skipped.includes(id));
  const page = {
    title: lesson.name,
    back: { href: `/lessons/${lesson.id}`, label: "К уроку" },
    aside: <span className="text-muted">Ступень {step + 1}</span>,
  };

  async function finish(first: boolean) {
    if (!puzzle) return;
    setHeld(puzzle);
    setMarks([...marks, first]);
    if (first) {
      onSolved(puzzle.id);
      if (count + 1 === LESSON_GOAL) setReached(true);
    } else setSkipped([...skipped, puzzle.id]);
    try {
      await api("/api/lessons", { json: { theme: lesson.id, puzzleId: puzzle.id, solved: first } });
      setProblem(null);
    } catch (error) {
      setProblem(`Прогресс не сохранился. ${(error as Error).message}`);
    }
  }

  if (!held && (reached || !puzzle)) {
    const complete = count >= LESSON_GOAL;
    const next = complete && step + 1 < LESSON_STEPS.length;
    return (
      <PageBody {...page}>
        <div className="cascade flex max-w-xl flex-col gap-4">
          <CoachBubble mood={complete ? "champion" : "calm"} name={coachName}>
            <p className="animate-appear">
              {!complete
                ? "Остались только задачи, где была ошибка. Попробуй их ещё раз."
                : next
                  ? `Ступень ${step + 1} пройдена! Дальше задачи труднее.`
                  : "Последняя ступень пройдена. Эту тему ты знаешь!"}
            </p>
          </CoachBubble>
          <RunStrip marks={Array(Math.min(count, LESSON_GOAL)).fill(true)} total={LESSON_GOAL} label={`Решено ${Math.min(count, LESSON_GOAL)} из ${LESSON_GOAL}`} />
          {next && <Link href={`/lessons/${lesson.id}?step=${step + 2}`} className="btn btn-go btn-big wide:min-h-13 wide:text-lg">Ступень {step + 2}</Link>}
          {puzzle ? (
            <button type="button" className="btn btn-big wide:min-h-13" onClick={() => setReached(false)}>Ещё задачи этой ступени</button>
          ) : (
            skipped.length > 0 && (
              <button type="button" className={`btn btn-big wide:min-h-13 ${complete ? "" : "btn-go wide:text-lg"}`} onClick={() => { setSkipped([]); setReached(false); }}>
                Решить задачи с ошибками
              </button>
            )
          )}
          <Link href="/lessons" className="btn btn-big wide:min-h-13">Все уроки</Link>
        </div>
      </PageBody>
    );
  }

  const inRow = held ? streak(marks) : 0;
  return (
    <PageBody {...page} fit>
      <PuzzleBoard
        task={puzzleTask(puzzle!, "Найди лучший ход.")}
        onFinish={(first) => void finish(first)}
        onNext={() => setHeld(null)}
        mood={inRow > 0 && inRow % 3 === 0 ? "good_move" : "calm"}
        strip={<RunStrip marks={Array(Math.min(count, LESSON_GOAL)).fill(true)} total={LESSON_GOAL} label={`Решено ${Math.min(count, LESSON_GOAL)} из ${LESSON_GOAL}`} />}
        note={problem}
      />
    </PageBody>
  );
}
