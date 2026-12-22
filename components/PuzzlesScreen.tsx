"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { figurine, plural } from "@/lib/chess/pieces";
import { api } from "@/lib/client";
import type { Puzzle } from "@/lib/game/types";
import { useSettings } from "@/lib/game/settings";
import { useData } from "@/lib/useData";
import { CoachBubble } from "./CoachBubble";
import { Loading, PageBody, Problem } from "./Page";
import { PuzzleBoard, type PuzzleTask } from "./PuzzleBoard";

const WHEN = ["завтра", "через 3 дня", "через неделю", "через 3 недели"];

export function PuzzlesScreen() {
  const { data, error, reload } = useData<{ due: Puzzle[]; total: number }>("/api/puzzles");
  const coachName = useSettings((state) => state.coachName);
  const [index, setIndex] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const puzzle = data?.due[index];

  const task = useMemo<PuzzleTask | null>(
    () =>
      puzzle
        ? {
            id: String(puzzle.id),
            fen: puzzle.fen,
            solution: puzzle.solution,
            accepted: puzzle.accepted,
            intro: `Эта позиция из твоей партии. Тогда был ход ${figurine(puzzle.played)}. ${puzzle.note} Найди ход сильнее.`,
          }
        : null,
    [puzzle],
  );

  async function finish(first: boolean) {
    if (!puzzle) return;
    try {
      const result = await api<{ stage: number }>(`/api/puzzles/${puzzle.id}`, { method: "PATCH", json: { solved: first } });
      setNote(first ? `Задача вернётся ${WHEN[Math.min(result.stage, WHEN.length) - 1]}.` : "Задача скоро вернётся, чтобы закрепить.");
    } catch (problem) {
      setNote(`Результат не сохранился. ${(problem as Error).message}`);
    }
  }

  const left = data ? data.due.length - index : 0;
  return (
    <PageBody
      title="Задачи из твоих ошибок"
      aside={task && <span className="text-muted">Сегодня: {left} {plural(left, "задача", "задачи", "задач")}</span>}
    >
      {error ? (
        <Problem text={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : task ? (
        <>
          <PuzzleBoard
            task={task}
            onFinish={(first) => void finish(first)}
            onNext={() => {
              setNote(null);
              setIndex(index + 1);
            }}
            nextLabel={index + 1 < data.due.length ? "Следующая задача" : "Закончить"}
          />
          {note && <p role="status" className="mt-3 text-muted">{note}</p>}
        </>
      ) : (
        <div className="max-w-xl">
          <CoachBubble mood={data.total === 0 ? "hint" : "laugh"} name={coachName}>
            <p>
              {data.total === 0
                ? "Здесь появятся позиции из твоих партий, где был серьёзный зевок и один ясный лучший ход."
                : "На сегодня всё решено. Задачи вернутся, когда придёт время их повторить."}
            </p>
          </CoachBubble>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href="/" className="btn btn-go">Сыграть партию</Link>
            <Link href="/lessons" className="btn">Решать задачи из уроков</Link>
          </div>
        </div>
      )}
    </PageBody>
  );
}
