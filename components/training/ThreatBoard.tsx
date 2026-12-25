"use client";

import { Chess, type Move } from "chess.js";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Threat } from "@/data/threats";
import { moveFromUci, spokenMove, toUci, tryMove } from "@/lib/chess/notation";
import { other, PIECE } from "@/lib/chess/pieces";
import { withTurn } from "@/lib/chess/tactics";
import type { Mood } from "@/lib/coach/emotions";
import type { Punishment, SquareArrow } from "@/lib/coach/facts";
import { useSettings } from "@/lib/game/settings";
import { buzz } from "@/lib/haptics";
import { answerMistake, explainAnswer, explainMiss, explainThreat, parseLine } from "@/lib/training/threatWords";
import { BIG, MoveStrip, ToolRow } from "../BottomBar";
import { LazyBoard } from "../LazyBoard";
import { Tool } from "../review/Stage";
import { RemarkBubble, SideRow, type Remark } from "../TaskParts";
import { TrainerLayout } from "../TrainerLayout";

type Props = {
  threat: Threat;
  /** Вызывается один раз. first — оба шага с первой попытки и без подсказок. */
  onFinish: (first: boolean) => void;
  onNext: () => void;
  mood: Mood;
  /** Полоса подхода под доской. */
  strip: ReactNode;
  /** Добавка к реплике, когда позиция решена. */
  note: string | null;
};

const SETUP_MS = 700;
const REPLY_MS = 600;
/** Сколько стоит на доске ход за соперника: потом позиция возвращается. */
const TRIAL_MS = 1000;

const colorName = (color: string): string => (color === "w" ? "белыми" : "чёрными");

export function ThreatBoard(props: Props) {
  // Новая позиция — новое состояние.
  return <Trainer key={props.threat.id} {...props} />;
}

/** Два шага: сначала ученик ходит за соперника и показывает угрозу, потом отвечает на неё своим ходом. */
function Trainer({ threat: task, onFinish, onNext, mood, strip, note }: Props) {
  const settings = useSettings();
  const setup = useMemo(() => moveFromUci(task.fen, task.move)!, [task]);
  const [coach, side] = [setup.color, other(setup.color)];
  /** Та же позиция, как если бы ученик пропустил ход. */
  const passed = useMemo(() => withTurn(setup.after, coach)!.fen(), [setup, coach]);

  const [moved, setMoved] = useState(false);
  /** Ход, который постоит на доске и вернётся: ход за соперника или терпимый ответ. */
  const [trial, setTrial] = useState<{ move: Move; cls: "best" | "inaccuracy" | "mistake" } | null>(null);
  /** Угроза, которую показал ученик. */
  const [found, setFound] = useState<Move | null>(null);
  /** Неверный ответ и ход тренера: стоят на доске, пока ход не отменят. */
  const [slip, setSlip] = useState<{ move: Move; answer: Punishment | null } | null>(null);
  const [answer, setAnswer] = useState<Move | null>(null);
  // Просмотр прошлых ходов, как в задачах: null — последняя позиция, -1 — начальная.
  const [view, setView] = useState<number | null>(null);
  /** 1 — показана фигура, 2 — весь ход. */
  const [hint, setHint] = useState<0 | 1 | 2>(0);
  const [clean, setClean] = useState(true);
  const [remark, setRemark] = useState<Remark>({ text: `Что я задумал? Представь, что твоего хода нет, и сходи за меня, ${colorName(coach)}.` });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const solving = moved && !trial && !slip && !answer;
  const best = found ? moveFromUci(setup.after, task.answers[0].split(" ")[0])! : moveFromUci(passed, parseLine(task.threats[0]).pv[0])!;
  const played = !moved ? [] : [setup, slip?.move, slip?.answer?.reply, answer].filter((move) => move != null);
  const last = played.length - 1;
  const index = view !== null && view < last ? view : last;
  const live = index === last;
  const shown = played[index];
  /** Сейчас на доске ходят чужими фигурами. */
  const borrowed = live && moved && !found;

  const lineOf = (uci: string) => task.threats.find((line) => parseLine(line).pv[0] === uci);

  /** Новое ожидание отменяет прежнее. */
  function later(ms: number, then: () => void) {
    clearTimeout(timer.current);
    timer.current = setTimeout(then, ms);
  }

  useEffect(() => {
    timer.current = setTimeout(() => {
      buzz(setup);
      setMoved(true);
    }, SETUP_MS);
    return () => clearTimeout(timer.current);
  }, [setup]);

  const go = (to: number) => setView(to >= last ? null : Math.max(-1, to));

  function play(from: string, to: string, promotion?: string): boolean {
    if (!solving) return false;
    const move = tryMove(new Chess(found ? setup.after : passed), { from, to, promotion } as never);
    if (!move) return false;
    buzz(move);
    setHint(0);
    if (found) respond(move);
    else show(move);
    return true;
  }

  /** Шаг первый: ход за соперника. */
  function show(move: Move) {
    const uci = toUci(move);
    const line = lineOf(uci);
    const weaker = task.weaker.includes(uci);
    setTrial({ move, cls: line ? "best" : weaker ? "inaccuracy" : "mistake" });
    if (line) setRemark({ verdict: "Верно!", good: true, text: `${explainThreat(passed, line)} Теперь ответь: ходи ${colorName(side)}.` });
    else {
      setRemark({ verdict: weaker ? "Почти!" : "Не совсем.", good: weaker, text: explainMiss(passed, uci, weaker) });
      if (!weaker) setClean(false);
    }
    later(TRIAL_MS, () => {
      setTrial(null);
      if (line) setFound(move);
    });
  }

  /** Шаг второй: ответ ученика. На ошибку тренер сразу отвечает на доске. */
  function respond(move: Move) {
    const uci = toUci(move);
    const right = task.answers.map((line) => line.split(" ")).find(([first]) => first === uci);
    if (right) {
      setAnswer(move);
      const threat = lineOf(toUci(found!))!;
      // Что делать с угрозой дальше, записано только для самой сильной.
      const text = explainAnswer(setup.after, uci, passed, threat, threat === task.threats[0] ? right[1] : undefined);
      setRemark({ verdict: clean ? "Верно!" : "Теперь правильно!", good: true, text });
      return onFinish(clean);
    }
    if (task.passable.includes(uci)) {
      setTrial({ move, cls: "inaccuracy" });
      setRemark({ verdict: "Почти!", good: true, text: "Так можно, но играть мне станет легче. Поищи ответ сильнее." });
      return later(TRIAL_MS, () => setTrial(null));
    }
    setClean(false);
    setSlip({ move, answer: null });
    setRemark({ verdict: "Не совсем.", text: "Смотри, что я отвечу." });
    later(REPLY_MS, () => {
      const line = task.mistakes.find((mistake) => mistake.startsWith(`${uci} `))!;
      const reply = answerMistake(setup.after, uci, line.slice(uci.length + 1));
      buzz(reply.reply);
      setSlip({ move, answer: reply });
      setRemark({ verdict: "Не совсем.", text: reply.notes.slice(0, 2).join(" ") });
    });
  }

  /** На доске снова позиция задания. */
  function takeBack() {
    clearTimeout(timer.current);
    setTrial(null);
    setSlip(null);
    setView(null);
  }

  function undo() {
    takeBack();
    setRemark({ text: `Попробуй ещё раз. Моя угроза: ${spokenMove(found!)}.` });
  }

  function help(to: 1 | 2) {
    takeBack();
    setClean(false);
    setHint(to);
    const piece = `${PIECE[best.piece].nom} на ${best.from}`;
    if (found) setRemark({ text: to === 1 ? `Присмотрись к своей фигуре: это ${piece}.` : `Хороший ответ: ${spokenMove(best)}. Сделай этот ход на доске.` });
    else setRemark({ text: to === 1 ? `Присмотрись к моей фигуре: это ${piece}.` : `Моя угроза: ${spokenMove(best)}. Сделай этот ход за меня.` });
  }

  const shows = trial?.cls === "best";
  const threat = shows ? trial!.move : answer || slip ? null : found;
  const arrows: SquareArrow[] = [
    ...(threat ? [{ from: threat.from, to: threat.to, kind: "threat" as const }] : []),
    ...(hint === 2 ? [{ from: best.from, to: best.to, kind: "hint" as const }] : []),
    ...(settings.arrows && slip?.answer ? slip.answer.arrows : []),
  ];
  const onBoard = live && trial ? trial.move : shown;
  const cls = live && trial ? trial.cls : onBoard && onBoard === slip?.move ? "mistake" : null;
  // Значок стоит у хода ученика. После ответа тренера он остаётся, если тренер не побил эту фигуру.
  const marked = live && trial ? trial.move
    : shown?.color === side ? shown
    : slip?.answer && shown === slip.answer.reply && shown.to !== slip.move.to ? slip.move
    : null;
  // Пока верный ход стоит на доске, подсказывать нечего.
  const helpless = !moved || shows || Boolean(answer);

  return (
    <TrainerLayout
      coach={<RemarkBubble remark={remark} mood={mood} small={Boolean(slip?.answer || shows || found)} note={answer ? note : null} />}
      board={
        <>
          <div className="relative">
            <LazyBoard
              id="threat"
              fen={borrowed && !trial ? passed : (onBoard?.after ?? task.fen)}
              orientation={side}
              movable={live && solving ? (found ? side : coach) : null}
              onMove={play}
              lastMove={onBoard && { from: onBoard.from, to: onBoard.to, wrong: cls === "mistake", cls: cls === "inaccuracy" ? cls : undefined }}
              arrows={live ? arrows : []}
              hintSquare={live && hint === 1 ? best.from : null}
              badge={settings.badges && marked ? { square: marked.to, cls: live && trial ? trial.cls : marked === slip?.move ? "mistake" : "best" } : null}
            />
            {/* Красная рамка: на доске ходит не ученик, а соперник. */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 z-10 shadow-[inset_0_0_0_0.3rem_#d8432f] transition-opacity duration-300 wide:rounded-md ${borrowed ? "" : "opacity-0"}`}
            />
          </div>
          <SideRow side={borrowed ? coach : side} label={borrowed ? <strong className="text-ink">Ходи за соперника, {colorName(coach)}</strong> : undefined} strip={strip} />
        </>
      }
      moves={
        <MoveStrip
          moves={played} startFen={task.fen} current={index} onSelect={go}
          onBack={index < 0 ? null : () => go(index - 1)} onNext={live ? null : () => go(index + 1)} className="wide:h-44"
        />
      }
    >
      <ToolRow
        label="Кнопки задания"
        className="h-[var(--control)]"
        choice={answer && <button type="button" className={`${BIG} btn-go wide:text-lg`} onClick={onNext}>Дальше</button>}
      >
        <Tool big glyph="eye" label="Решение" disabled={helpless || hint === 2} onClick={() => help(2)} />
        <Tool big glyph="hint" label="Подсказка" disabled={helpless || hint > 0} onClick={() => help(1)} />
        {live ? (
          <Tool big glyph="undo" label="Отменить" go={Boolean(slip)} disabled={!slip} onClick={undo} />
        ) : (
          <Tool big glyph="last" label="К заданию" go onClick={() => setView(null)} />
        )}
      </ToolRow>
    </TrainerLayout>
  );
}
