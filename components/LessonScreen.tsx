"use client";

import { useEffect, useMemo, useState } from "react";
import { loadPuzzles, type Lesson, type LessonPuzzle } from "@/data/lessons";
import { api } from "@/lib/client";
import { useSettings } from "@/lib/game/settings";
import { useData } from "@/lib/useData";
import { CoachBubble } from "./CoachBubble";
import { LazyBoard } from "./LazyBoard";
import { Loading, PageBody, Problem } from "./Page";
import { PuzzleBoard, type PuzzleTask } from "./PuzzleBoard";

export function LessonScreen({ lesson }: { lesson: Lesson }) {
  const coachName = useSettings((state) => state.coachName);
  const progress = useData<Record<string, string[]>>("/api/lessons");
  const [puzzles, setPuzzles] = useState<LessonPuzzle[] | null>(null);
  const [practising, setPractising] = useState(false);
  const [session, setSession] = useState<{ done: string[]; skipped: string[] }>({ done: [], skipped: [] });
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadPuzzles(lesson.id)
      .then((list) => active && setPuzzles(list))
      .catch(() => active && setProblem("Задачи не загрузились. Обнови страницу."));
    return () => {
      active = false;
    };
  }, [lesson.id]);

  const saved = progress.data?.[lesson.id];
  const solvedBefore = useMemo(() => new Set(saved ?? []), [saved]);
  // Идём от лёгких к трудным; задачи с ошибкой возвращаются в следующий раз.
  const current = puzzles?.find((p) => !solvedBefore.has(p.id) && !session.done.includes(p.id) && !session.skipped.includes(p.id));
  const [shown, setShown] = useState<LessonPuzzle | null>(null);
  const puzzle = shown ?? current;
  const solved = new Set([...solvedBefore, ...session.done]).size;

  const task = useMemo<PuzzleTask | null>(() => {
    if (!puzzle) return null;
    const [setup, ...solution] = puzzle.moves.split(" ");
    return { id: puzzle.id, fen: puzzle.fen, setup, solution, intro: "Найди лучший ход." };
  }, [puzzle]);

  async function finish(first: boolean) {
    if (!puzzle) return;
    setShown(puzzle);
    setSession((s) => (first ? { ...s, done: [...s.done, puzzle.id] } : { ...s, skipped: [...s.skipped, puzzle.id] }));
    try {
      await api("/api/lessons", { json: { theme: lesson.id, puzzleId: puzzle.id, solved: first } });
      setProblem(null);
    } catch (error) {
      setProblem(`Прогресс не сохранился. ${(error as Error).message}`);
    }
  }

  return (
    <PageBody
      title={lesson.name}
      back={{ href: "/lessons", label: "Все уроки" }}
      aside={puzzles && <span className="text-muted">Решено {solved} из {puzzles.length}</span>}
    >
      {(problem || progress.error) && <Problem text={problem ?? progress.error!} />}
      {!practising ? (
        <div className="grid grid-cols-1 gap-5 wide:grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)] wide:gap-8">
          <div className="mx-auto w-full max-w-[min(100%,calc(var(--screen)-13rem))] wide:max-w-[calc(var(--screen)-11rem)]">
            <LazyBoard id="lesson" fen={lesson.example.fen} orientation={lesson.example.side} movable={null} arrows={lesson.example.arrows} />
            <p className="mt-2 text-muted">{lesson.example.caption}</p>
          </div>
          <div className="flex flex-col gap-5">
            <CoachBubble mood="idea" name={coachName}>
              <div className="flex flex-col gap-3">
                {lesson.text.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
              </div>
            </CoachBubble>
            <button type="button" className="btn btn-go min-h-12 text-lg" disabled={!puzzles || (!progress.data && !progress.error)} onClick={() => setPractising(true)}>
              {solved > 0 ? "Продолжить задачи" : "Решать задачи"}
            </button>
          </div>
        </div>
      ) : task ? (
        <PuzzleBoard task={task} onFinish={(first) => void finish(first)} onNext={() => setShown(null)} />
      ) : puzzles ? (
        <div className="max-w-xl">
          <CoachBubble mood="victory" name={coachName}><p>Все задачи этой темы пройдены. Отличная работа!</p></CoachBubble>
        </div>
      ) : (
        <Loading />
      )}
    </PageBody>
  );
}
