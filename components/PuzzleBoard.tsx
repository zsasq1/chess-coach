"use client";

import { Chess, type Color } from "chess.js";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LessonPuzzle } from "@/data/lessons";
import { THEMES } from "@/data/puzzles/themes";
import { moveFromUci, parseUci, spokenMove, toUci, tryMove } from "@/lib/chess/notation";
import { PIECE } from "@/lib/chess/pieces";
import { moveMotifs } from "@/lib/chess/tactics";
import type { Mood } from "@/lib/coach/emotions";
import { moveNotes, type SquareArrow } from "@/lib/coach/facts";
import { useSettings } from "@/lib/game/settings";
import { CoachBubble } from "./CoachBubble";
import { Icon } from "./icons";
import { LazyBoard } from "./LazyBoard";
import { classColor } from "./MoveBadge";
import { PieceImage } from "./PieceImage";
import { TrainerLayout } from "./TrainerLayout";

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

/** Задача из базы Lichess. Тему называем только после решения: до него это подсказка. */
export function puzzleTask({ id, fen, moves, theme }: LessonPuzzle & { theme?: string }, intro: string): PuzzleTask {
  const [setup, ...solution] = moves.split(" ");
  return { id, fen, setup, solution, intro, outro: theme && THEMES[theme] };
}

type Status = "setup" | "solve" | "checking" | "wrong" | "reply" | "done";
type Remark = { verdict?: string; good?: boolean; text: string };

type Props = {
  task: PuzzleTask;
  /** Вызывается один раз. first — решено с первой попытки и без подсказок. */
  onFinish?: (first: boolean) => void;
  /** Первая ошибка или подсказка. */
  onMiss?: () => void;
  /** Ошибка уже была, до перезагрузки страницы. */
  spoiled?: boolean;
  onNext?: () => void;
  nextLabel?: string;
  /** Проверка хода, которого нет в решении: вдруг он не хуже. */
  judge?: (fen: string, uci: string) => Promise<boolean>;
  /** Подбор уровня: одна попытка и никаких подсказок. */
  exam?: boolean;
  /** Лицо меняется редко, только по большим поводам. */
  mood?: Mood;
  /** Полоса подхода под доской. */
  strip?: ReactNode;
  /** Добавка к реплике, когда задача решена. */
  note?: string | null;
  /** Второе действие, когда задача решена. */
  offer?: { label: string; onClick: () => void } | null;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Соединяет пояснение хода с темой так, чтобы не повторить одно и то же. */
function explain(note?: string, outro?: string): string {
  if (!note || !outro) return note ?? outro ?? "";
  if (note === "Это мат!" && /мат[ .]/.test(outro)) return outro;
  const topic = outro.replace(/[.:].*/, "").split(" ").at(-1)!;
  return note.includes(topic) ? note : `${note} ${outro}`;
}

export function PuzzleBoard(props: Props) {
  // Новая задача — новое состояние.
  return <Trainer key={props.task.id} {...props} />;
}

function Trainer({
  task: given, onFinish, onMiss, spoiled = false, onNext, nextLabel = "Следующая задача", judge, exam = false, mood = "calm", strip, note, offer,
}: Props) {
  const { coachName, badges } = useSettings();
  const [task] = useState(given);
  const [fen, setFen] = useState(task.fen);
  const [last, setLast] = useState<{ from: string; to: string } | null>(null);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<Status>(task.setup ? "setup" : "solve");
  const [hint, setHint] = useState(0);
  const [clean, setClean] = useState(!spoiled);
  const [remark, setRemark] = useState<Remark>({ text: task.intro });
  const [mark, setMark] = useState<{ square: string; cls: "best" | "mistake" } | null>(null);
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

  function spoil() {
    if (clean) onMiss?.();
    setClean(false);
  }

  function finish(first: boolean, result: Remark) {
    setStatus("done");
    setRemark(result);
    onFinish?.(first);
  }

  async function advance(position: string, uci: string) {
    const notes = moveNotes(moveMotifs(position, uci)!);
    const after = apply(position, uci);
    setHint(0);
    setMark({ square: parseUci(uci).to, cls: "best" });
    const reply = task.solution[step + 1];
    if (!reply || uci !== task.solution[step] || new Chess(after).isGameOver()) {
      return finish(clean, { verdict: clean ? "Верно!" : "Теперь правильно!", good: true, text: explain(notes[0], task.outro) });
    }
    setStatus("reply");
    setRemark({ verdict: "Верно!", good: true, text: [notes[0], "Продолжай."].filter(Boolean).join(" ") });
    await wait(600);
    if (!alive.current) return;
    apply(after, reply);
    setMark(null);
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
    void (right ? advance(fen, uci) : reject(uci, move.after));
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
      if (good) return finish(clean, { verdict: "Тоже хороший ход!", good: true, text: "Он почти не уступает лучшему." });
    }
    setStatus("wrong");
    setMark({ square: parseUci(uci).to, cls: "mistake" });
    spoil();
    setRemark({
      verdict: "Не совсем.",
      text: exam ? "Сейчас покажу правильный ход." : "Подумай, чем соперник ответит на этот ход, и попробуй ещё раз.",
    });
    await wait(900);
    if (!alive.current) return;
    setFen(position);
    setLast(previous);
    setMark(null);
    if (exam) reveal();
    else setStatus("solve");
  }

  const best = status === "solve" || (exam && status === "done") ? moveFromUci(fen, task.solution[step]) : null;

  /** В подборе уровня второй попытки нет: показываем решение и идём дальше. */
  function reveal() {
    const move = moveFromUci(fen, task.solution[step])!;
    setHint(2);
    finish(false, { text: `Правильный ход: ${spokenMove(move)}.` });
  }

  function help() {
    if (!best) return;
    spoil();
    if (hint === 0) {
      setHint(1);
      setRemark({ text: `Присмотрись к одной фигуре: это ${PIECE[best.piece].nom} на ${best.from}.` });
    } else {
      setHint(2);
      setRemark({ text: `Правильный ход: ${spokenMove(best)}. Сделай его на доске.` });
    }
  }

  const arrows: SquareArrow[] = hint === 2 && best ? [{ from: best.from, to: best.to, kind: "hint" }] : [];
  const done = status === "done";

  return (
    <TrainerLayout
      coach={
        <CoachBubble mood={mood} cue={task.id} name={coachName} typing={status === "checking"}>
          <p key={`${remark.verdict}${remark.text}`} className="animate-appear text-[0.9375rem] leading-snug tall:text-lg tall:leading-snug wide:text-lg">
            {remark.verdict && (
              <strong style={{ color: `color-mix(in srgb, ${classColor(remark.good ? "best" : "mistake")} 72%, black)` }}>{remark.verdict} </strong>
            )}
            {remark.text}
          </p>
          {done && note && <p key={note} role="status" className="mt-1 animate-appear text-[0.9375rem] leading-snug tall:text-lg tall:leading-snug wide:text-lg">{note}</p>}
        </CoachBubble>
      }
      board={
        <>
          <LazyBoard
            id="puzzle"
            fen={fen}
            orientation={side}
            movable={status === "solve" ? side : null}
            onMove={play}
            lastMove={last}
            arrows={arrows}
            hintSquare={hint === 1 && best ? best.from : null}
            badge={badges ? mark : null}
          />
          {strip && <div className="pt-2">{strip}</div>}
        </>
      }
    >
      {/* Высота одна и та же до и после решения, иначе доска прыгнет. */}
      <div className="flex min-h-13 items-stretch gap-2">
        {done ? (
          <>
            {offer && <button type="button" className="btn flex-1 px-2 text-[0.9375rem]" onClick={offer.onClick}>{offer.label}</button>}
            {onNext && <button type="button" className={`btn btn-go flex-1 px-2 ${offer ? "text-[0.9375rem]" : "text-lg"}`} onClick={onNext}>{nextLabel}</button>}
          </>
        ) : (
          <>
            <PieceImage piece={`${side}K`} className="size-10 shrink-0 self-center" />
            <p className="flex-1 self-center leading-tight">Ты играешь {side === "w" ? "белыми" : "чёрными"}</p>
            {exam ? (
              <button type="button" className="btn" disabled={status !== "solve"} onClick={reveal}>Не знаю</button>
            ) : (
              <button type="button" className="btn" disabled={status !== "solve" || hint === 2} onClick={help}>
                <Icon name="hint" />
                {hint === 0 ? "Подсказка" : "Показать ход"}
              </button>
            )}
          </>
        )}
      </div>
    </TrainerLayout>
  );
}
