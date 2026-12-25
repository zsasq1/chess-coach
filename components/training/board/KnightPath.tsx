"use client";

import { useState } from "react";
import { plural } from "@/lib/chess/pieces";
import { buzz } from "@/lib/haptics";
import { jumpCount, jumpsFrom, KNIGHT_JUMPS, knightBoard, pickRoute, shortestPath } from "@/lib/training/board";
import { BIG } from "../../BottomBar";
import { LazyBoard } from "../../LazyBoard";
import { Tool } from "../../review/Stage";
import { PAINT, RunStage, type ExerciseProps, type Remark } from "./RunStage";
import { useRun } from "./useRun";

const jumpsText = (n: number) => `${n} ${plural(n, "прыжок", "прыжка", "прыжков")}`;
const START: Remark = { text: "Приведи сюда коня. Чем меньше прыжков, тем лучше." };

/** «Путь коня»: новая цель появляется там же, где конь закончил прошлый путь, поэтому ждать нечего. */
export function KnightPath({ side, labels, onFinish, onRestart }: ExerciseProps) {
  const [route] = useState(() => pickRoute());
  /** Поля, на которые конь уже прыгнул в этом задании. */
  const [path, setPath] = useState<string[]>([]);
  const [remark, setRemark] = useState(START);
  const [slip, setSlip] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  /** Конь пришёл длинным путём: тренер показывает короткий, пока ученик не нажмёт «Дальше». */
  const [late, setLate] = useState(false);
  const run = useRun(KNIGHT_JUMPS.length, onFinish, late);
  const [start, goal] = route.slice(run.at);
  const here = path.at(-1) ?? start;

  /** Меняет положение коня и убирает с доски прежние пометки. */
  function show(next: string[], says: Remark) {
    setPath(next);
    setRemark(says);
    setSlip(null);
    setHint(null);
  }

  function jump(square: string): boolean {
    if (run.busy || late || run.isEcho(square) || square === here) return false;
    if (!jumpsFrom(here).includes(square)) {
      run.miss();
      setSlip(square);
      setHint(null);
      setRemark({ text: `На ${square} конь отсюда не прыгнет. Его ход — две клетки прямо и одна вбок.` });
      return false;
    }
    buzz();
    const next = [...path, square];
    const best = jumpCount(start, goal);
    if (square !== goal) show(next, { text: `Прыжков: ${next.length}. Веди дальше.` });
    else if (next.length === best) {
      show(run.last ? next : [], { verdict: "Отлично!", good: true, text: run.last ? "Самый короткий путь." : "Самый короткий путь. Теперь сюда." });
      run.pass();
    } else {
      run.miss();
      setLate(true);
      show(next, { verdict: "Есть!", good: true, text: `Но можно быстрее: за ${jumpsText(best)}, а не за\u00a0${next.length}. Путь на стрелках.` });
    }
    return true;
  }

  function help() {
    const [, next, ...rest] = shortestPath(here, goal);
    run.miss();
    setSlip(null);
    setHint(next);
    setRemark({ text: rest.length ? `Отсюда ${jumpsText(rest.length + 1)}. Начни с ${next}.` : `Отсюда один прыжок, прямо на ${goal}.` });
  }

  const short = late ? shortestPath(start, goal) : [];
  return (
    <RunStage
      exercise="knight"
      run={run}
      total={KNIGHT_JUMPS.length}
      task={goal}
      remark={remark}
      lines={3}
      board={
        <LazyBoard
          id="trainer"
          fen={knightBoard(here, side)}
          orientation={side}
          movable={late || run.busy ? null : side}
          onSquare={jump}
          labels={labels}
          paint={{
            ...Object.fromEntries(late ? [] : [start, ...path].map((square) => [square, PAINT.passed])),
            [goal]: PAINT.right,
            ...(slip && { [slip]: PAINT.wrong }),
          }}
          hintSquare={hint}
          arrows={short.slice(1).map((to, i) => ({ from: short[i], to, kind: "hint" }))}
        />
      }
      choice={late && (
        <button
          type="button"
          className={`${BIG} btn-go wide:text-lg`}
          disabled={run.resting}
          onClick={() => {
            run.pass();
            if (run.last) return;
            run.hold();
            setLate(false);
            show([], START);
          }}
        >
          {run.last ? "Итог" : "Дальше"}
        </button>
      )}
      onRestart={onRestart}
    >
      <Tool big glyph="hint" label="Подсказка" disabled={run.busy || Boolean(hint)} onClick={help} />
      <Tool big glyph="undo" label="Отменить" disabled={run.busy || !path.length} onClick={() => show(path.slice(0, -1), START)} />
    </RunStage>
  );
}
