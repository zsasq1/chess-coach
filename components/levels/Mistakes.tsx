"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { figurine, plural } from "@/lib/chess/pieces";
import { api } from "@/lib/client";
import { streak } from "@/lib/game/levels";
import { useSettings } from "@/lib/game/settings";
import type { Puzzle } from "@/lib/game/types";
import { useData } from "@/lib/useData";
import { CoachBubble } from "../CoachBubble";
import { Loading, PageBody, Problem } from "../Page";
import { PuzzleBoard, type PuzzleTask } from "../PuzzleBoard";
import { RunStrip } from "./RunStrip";

const WHEN = ["завтра", "через 3 дня", "через неделю", "через 3 недели"];

/**
 * Одно предложение пояснения: больше в облачко рядом с просьбой не входит.
 * «Это вскрытый шах…» и «Откроется линия…» продолжают ответ соперника, без них он непонятен.
 */
const brief = (note: string): string => /^.+?[.!?](?: (?:Это|Откроется) .+?[.!?])?(?=\s|$)/.exec(note)?.[0] ?? note;

/** Позиции из партий ученика, где был зевок. Возвращаются через 1, 3, 7 и 21 день. */
export function Mistakes() {
  const { data, error, reload } = useData<{ due: Puzzle[]; total: number }>("/api/puzzles");
  const coachName = useSettings((state) => state.coachName);
  const [index, setIndex] = useState(0);
  const [marks, setMarks] = useState<boolean[]>([]);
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
            // Просьба первой: пояснение бывает длинным.
            intro: `Найди ход сильнее. В\u00a0партии был ход ${figurine(puzzle.played)}. ${brief(puzzle.note)}`,
          }
        : null,
    [puzzle],
  );

  async function finish(first: boolean) {
    if (!puzzle) return;
    setMarks([...marks, first]);
    try {
      const result = await api<{ stage: number }>(`/api/puzzles/${puzzle.id}`, { method: "PATCH", json: { solved: first } });
      setNote(first ? `Задача вернётся ${WHEN[Math.min(result.stage, WHEN.length) - 1]}.` : "Задача скоро вернётся, чтобы закрепить.");
    } catch (problem) {
      setNote(`Результат не сохранился. ${(problem as Error).message}`);
    }
  }

  const left = data ? data.due.length - index : 0;
  const answered = marks.length > index;
  const page = { title: "Твои ошибки", back: { href: "/puzzles", label: "Все задачи" } };
  if (error) return <PageBody {...page}><Problem text={error} onRetry={reload} /></PageBody>;
  if (!data) return <PageBody {...page}><Loading /></PageBody>;
  if (!task) {
    return (
      <PageBody {...page}>
        <div className="cascade max-w-xl">
          <CoachBubble mood="calm" name={coachName}>
            <p className="animate-appear">
              {data.total === 0
                ? "Здесь появятся позиции из твоих партий, где был серьёзный зевок и один ясный лучший ход."
                : "На сегодня всё решено. Задачи вернутся, когда придёт время их повторить."}
            </p>
          </CoachBubble>
          <div className="mt-5 flex flex-wrap gap-3 max-wide:mt-4 max-wide:gap-2.5">
            <Link href="/puzzles" className="btn btn-go btn-big max-wide:flex-auto max-wide:px-2">Решать по уровням</Link>
            <Link href="/" className="btn btn-big max-wide:flex-auto max-wide:px-2">Сыграть партию</Link>
          </div>
        </div>
      </PageBody>
    );
  }
  return (
    <PageBody {...page} aside={<span className="text-muted">Сегодня: {left} {plural(left, "задача", "задачи", "задач")}</span>} fit>
      <PuzzleBoard
        task={task}
        onFinish={(first) => void finish(first)}
        onNext={() => {
          setNote(null);
          setIndex(index + 1);
        }}
        nextLabel={index + 1 < data.due.length ? "Следующая задача" : "Закончить"}
        mood={answered && streak(marks) > 0 && streak(marks) % 3 === 0 ? "good_move" : "calm"}
        strip={data.due.length > 1 && <RunStrip marks={marks} total={data.due.length} />}
        note={note}
      />
    </PageBody>
  );
}
