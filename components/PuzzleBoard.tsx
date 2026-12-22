"use client";

import { Chess, type Color } from "chess.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { moveFromUci, parseUci, spokenMove, toUci, tryMove } from "@/lib/chess/notation";
import { PIECE } from "@/lib/chess/pieces";
import { moveMotifs } from "@/lib/chess/tactics";
import type { Mood } from "@/lib/coach/emotions";
import { moveNotes, type SquareArrow } from "@/lib/coach/facts";
import { useSettings } from "@/lib/game/settings";
import { CoachBubble } from "./CoachBubble";
import { Icon } from "./icons";
import { LazyBoard } from "./LazyBoard";

export type PuzzleTask = {
  id: string;
  fen: string;
  /** Ход соперника, с которого начинается задача. */
  setup?: string;
  /** Ходы по очереди: игрок, соперник, игрок… */
  solution: string[];
  accepted?: string[];
  intro: string;
  /** Что сказать после решения. */
  outro?: string;
};

type Status = "setup" | "solve" | "checking" | "wrong" | "reply" | "done";

type Props = {
  task: PuzzleTask;
  /** Вызывается один раз. first — решено с первой попытки и без подсказок. */
  onFinish?: (first: boolean) => void;
  onNext?: () => void;
  nextLabel?: string;
  /** Проверка хода, которого нет в решении: вдруг он не хуже. */
  judge?: (fen: string, uci: string) => Promise<boolean>;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function PuzzleBoard(props: Props) {
  // Новая задача — новое состояние.
  return <Trainer key={props.task.id} {...props} />;
}

function Trainer({ task, onFinish, onNext, nextLabel = "Следующая задача", judge }: Props) {
  const coachName = useSettings((state) => state.coachName);
  const [fen, setFen] = useState(task.fen);
  const [last, setLast] = useState<{ from: string; to: string } | null>(null);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<Status>(task.setup ? "setup" : "solve");
  const [hint, setHint] = useState(0);
  const [clean, setClean] = useState(true);
  const [remark, setRemark] = useState<{ text: string; mood: Mood }>({ text: task.intro, mood: "focus" });
  const alive = useRef(true);
  const side: Color = useMemo(() => {
    const turn = new Chess(task.fen).turn();
    return task.setup ? (turn === "w" ? "b" : "w") : turn;
  }, [task]);

  const apply = useCallback((from: string, uci: string): string => {
    const move = moveFromUci(from, uci)!;
    setFen(move.after);
    setLast(parseUci(uci));
    return move.after;
  }, []);

  useEffect(() => {
    alive.current = true;
    const timer = task.setup
      ? setTimeout(() => {
          apply(task.fen, task.setup!);
          setStatus("solve");
        }, 700)
      : undefined;
    return () => {
      alive.current = false;
      clearTimeout(timer);
    };
  }, [task, apply]);

  function finish(first: boolean, message: string) {
    setStatus("done");
    // «Верно!» с первой попытки — победа, со второй или с подсказкой — одобрение.
    setRemark({ text: message, mood: first ? "victory" : "good_move" });
    onFinish?.(first);
  }

  async function advance(position: string, uci: string) {
    const notes = moveNotes(moveMotifs(position, uci)!);
    const after = apply(position, uci);
    setHint(0);
    const reply = task.solution[step + 1];
    if (!reply || uci !== task.solution[step] || new Chess(after).isGameOver()) {
      return finish(clean, [clean ? "Верно!" : "Теперь правильно!", notes[0], task.outro].filter(Boolean).join(" "));
    }
    setStatus("reply");
    setRemark({ text: ["Верно!", notes[0], "Продолжай."].filter(Boolean).join(" "), mood: "good_move" });
    await wait(600);
    if (!alive.current) return;
    apply(after, reply);
    setStep(step + 2);
    setStatus("solve");
  }

  function play(from: string, to: string, promotion?: string): boolean {
    if (status !== "solve") return false;
    const move = tryMove(new Chess(fen), { from, to, promotion } as never);
    if (!move) return false;
    const uci = toUci(move);
    const right =
      uci === task.solution[step] || (step === 0 && task.accepted?.includes(uci)) || new Chess(move.after).isCheckmate();
    if (right) {
      void advance(fen, uci);
      return true;
    }
    void reject(uci, move.after);
    return true;
  }

  async function reject(uci: string, after: string) {
    const position = fen;
    const previous = last;
    setFen(after);
    setLast(parseUci(uci));
    if (judge) {
      setStatus("checking");
      const good = await judge(position, uci).catch(() => false);
      if (!alive.current) return;
      if (good) return finish(clean, "Тоже хороший ход! Он почти не уступает лучшему.");
    }
    setStatus("wrong");
    setClean(false);
    setRemark({ text: "Не совсем. Подумай, чем соперник ответит на этот ход, и попробуй ещё раз.", mood: "confused" });
    await wait(900);
    if (!alive.current) return;
    setFen(position);
    setLast(previous);
    setStatus("solve");
  }

  const best = status === "solve" ? moveFromUci(fen, task.solution[step]) : null;

  function help() {
    if (!best) return;
    setClean(false);
    if (hint === 0) {
      setHint(1);
      setRemark({ text: `Присмотрись к одной фигуре: это ${PIECE[best.piece].nom} на ${best.from}.`, mood: "hint" });
    } else {
      setHint(2);
      setRemark({ text: `Правильный ход: ${spokenMove(best)}. Сделай его на доске.`, mood: "secret" });
    }
  }

  const arrows: SquareArrow[] = hint === 2 && best ? [{ from: best.from, to: best.to, kind: "hint" }] : [];

  return (
    <div className="grid grid-cols-1 gap-4 wide:grid-cols-[minmax(0,1fr)_minmax(20rem,25rem)] wide:gap-6">
      <div className="mx-auto w-full max-w-[min(100%,calc(var(--screen)-13rem))] wide:max-w-[calc(var(--screen)-9rem)]">
        <LazyBoard
          id="puzzle"
          fen={fen}
          orientation={side}
          movable={status === "solve" ? side : null}
          onMove={play}
          lastMove={last}
          arrows={arrows}
          hintSquare={hint === 1 && best ? best.from : null}
        />
      </div>
      <div className="flex flex-col gap-4">
        <CoachBubble mood={status === "checking" ? "thinking" : remark.mood} name={coachName} typing={status === "checking"}>
          <p>{remark.text}</p>
        </CoachBubble>
        <p className="text-muted">Ты играешь {side === "w" ? "белыми" : "чёрными"}.</p>
        {status === "done" ? (
          onNext && (
            <button type="button" className="btn btn-go min-h-12 text-lg" onClick={onNext}>
              {nextLabel}
            </button>
          )
        ) : (
          <button type="button" className="btn" disabled={status !== "solve" || hint === 2} onClick={help}>
            <Icon name="hint" />
            {hint === 0 ? "Подсказка" : "Показать ход"}
          </button>
        )}
      </div>
    </div>
  );
}
