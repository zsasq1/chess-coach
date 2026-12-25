"use client";

import { Chess } from "chess.js";
import { useMemo, useState } from "react";
import { tryMove } from "@/lib/chess/notation";
import { buzz } from "@/lib/haptics";
import { explainMove, loadMoveTasks, pickMoves, type MoveTask } from "@/lib/training/board";
import { LazyBoard } from "../../LazyBoard";
import { useFile } from "../../levels/useFile";
import { Loading, PageBody, Problem } from "../../Page";
import { Tool } from "../../review/Stage";
import { San } from "../../San";
import { page, RunStage, type ExerciseProps } from "./RunStage";
import { REST_MS, useRun } from "./useRun";

/** «Прочитай ход»: тренер показывает запись, ученик делает этот ход. */
export function ReadMove(props: ExerciseProps) {
  const { data, failed } = useFile(loadMoveTasks, props.side);
  if (data) return <Reading {...props} pick={() => pickMoves(data)} />;
  return (
    <PageBody {...page("read")}>
      {failed ? <Problem text="Ходы не загрузились. Проверь интернет." onRetry={() => location.reload()} /> : <Loading />}
    </PageBody>
  );
}

function Reading({ side, labels, onFinish, onRestart, pick }: ExerciseProps & { pick: () => MoveTask[] }) {
  const [tasks] = useState(pick);
  const run = useRun(tasks.length, onFinish);
  const [slip, setSlip] = useState<{ from: string; to: string } | null>(null);
  const [hint, setHint] = useState(false);
  const { fen, san } = tasks[run.at];
  const move = useMemo(() => new Chess(fen).move(san), [fen, san]);

  function play(from: string, to: string, promotion?: string): boolean {
    const played = run.busy ? null : tryMove(new Chess(fen), { from, to, promotion } as never);
    if (!played) return false;
    const right = played.san === san;
    if (right) {
      buzz(move);
      run.pass(REST_MS);
    } else run.miss();
    setSlip(right ? null : { from, to });
    setHint(false);
    return right;
  }

  return (
    <RunStage
      exercise="read"
      run={run}
      total={tasks.length}
      task={<San san={san} outline={side === "b"} />}
      remark={
        run.resting ? { verdict: "Верно!", good: true, text: "" }
        : slip ? { verdict: "Не совсем.", text: explainMove(move) }
        : hint ? { text: explainMove(move) }
        : { text: "Сделай этот ход." }
      }
      lines={3}
      board={
        <LazyBoard
          id="trainer"
          fen={run.resting ? move.after : fen}
          orientation={side}
          movable={run.busy ? null : side}
          onMove={play}
          labels={labels}
          askPromotion
          lastMove={run.resting ? move : slip && { ...slip, wrong: true }}
          hintSquare={hint ? move.from : null}
        />
      }
      onRestart={onRestart}
    >
      <Tool
        big glyph="hint" label="Подсказка" disabled={run.busy || hint}
        onClick={() => {
          run.miss();
          setSlip(null);
          setHint(true);
        }}
      />
    </RunStage>
  );
}
