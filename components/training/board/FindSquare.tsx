"use client";

import { useEffect, useState } from "react";
import { buzz } from "@/lib/haptics";
import { EMPTY_BOARD, missText, pickSquares, SQUARES } from "@/lib/training/board";
import { LazyBoard } from "../../LazyBoard";
import { Tool } from "../../review/Stage";
import { PAINT, RunStage, type ExerciseProps } from "./RunStage";
import { useRun } from "./useRun";

const FLASH_MS = 500;

/** «Найди поле»: тренер называет поле, ученик на него нажимает. Следующее появляется сразу. */
export function FindSquare({ side, labels, onFinish, onRestart }: ExerciseProps) {
  const [squares] = useState(() => pickSquares());
  const run = useRun(squares.length, onFinish);
  const [found, setFound] = useState<string | null>(null);
  const [slip, setSlip] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const wanted = squares[run.at];

  useEffect(() => {
    if (!found) return;
    const timer = setTimeout(() => setFound(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [found]);

  function press(square: string): boolean {
    if (run.busy || run.isEcho(square)) return false;
    if (square !== wanted) {
      run.miss();
      setSlip(square);
      return false;
    }
    buzz();
    setFound(square);
    setSlip(null);
    setHint(false);
    run.pass();
    return true;
  }

  const lines = hint ? SQUARES.filter((square) => square[0] === wanted[0] || square[1] === wanted[1]) : [];
  return (
    <RunStage
      exercise="find"
      run={run}
      total={squares.length}
      task={wanted}
      lines={2}
      remark={
        slip ? { text: missText(slip, wanted) }
        : hint ? { text: `Поле там, где вертикаль ${wanted[0]} встречает горизонталь ${wanted[1]}.` }
        : { text: "Нажми на это поле." }
      }
      board={
        <LazyBoard
          id="trainer"
          fen={EMPTY_BOARD}
          orientation={side}
          movable={null}
          onSquare={press}
          labels={labels}
          paint={{ ...Object.fromEntries(lines.map((square) => [square, PAINT.hint])), ...(found && { [found]: PAINT.right }), ...(slip && { [slip]: PAINT.wrong }) }}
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
