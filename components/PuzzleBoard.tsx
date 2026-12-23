"use client";

import { Chess, type Color, type Move } from "chess.js";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LessonPuzzle } from "@/data/lessons";
import { THEMES } from "@/data/puzzles/themes";
import { moveFromUci, spokenMove, toUci, tryMove } from "@/lib/chess/notation";
import { PIECE } from "@/lib/chess/pieces";
import { moveMotifs } from "@/lib/chess/tactics";
import type { Mood } from "@/lib/coach/emotions";
import { moveNotes, type SquareArrow } from "@/lib/coach/facts";
import { getEngine, resetEngine } from "@/lib/engine/browser";
import type { Analysis } from "@/lib/engine/uci";
import { lookAt, refute, type Refutation } from "@/lib/game/refute";
import { useSettings } from "@/lib/game/settings";
import { buzz } from "@/lib/haptics";
import { BIG, MoveStrip, ToolRow } from "./BottomBar";
import { CoachBubble } from "./CoachBubble";
import { LazyBoard } from "./LazyBoard";
import { classColor } from "./MoveBadge";
import { PieceImage } from "./PieceImage";
import { Tool } from "./review/Stage";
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

/** Неверный ход и ответ тренера на него: стоят на доске, пока ход не отменят. */
type Slip = { move: Move; answer: Refutation | null };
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
  /** Подбор уровня: одна попытка и никаких подсказок. */
  exam?: boolean;
  /** Лицо меняется редко, только по большим поводам. */
  mood?: Mood;
  /** Полоса подхода под доской. */
  strip?: ReactNode;
  /** Добавка к реплике, когда задача решена. */
  note?: string | null;
  /** Второе действие, когда задача решена. short — подпись для телефона. */
  offer?: { label: string; short: string; onClick: () => void } | null;
};

const TEXT = "animate-appear text-[0.9375rem] leading-snug tall:text-lg tall:leading-snug wide:text-lg";
/** Ответ на ошибку и вопрос «Слишком легко?» длиннее, поэтому на телефоне они мельче: иначе конец не виден. */
const TEXT_SMALL = "animate-appear text-lg/snug max-wide:text-sm/snug max-wide:tall:text-base/snug";

const SETUP_MS = 700;
const REPLY_MS = 600;
/** Сколько стоит на доске неверный ход, который возвращается сам. */
const WRONG_MS = 900;
/** Дольше тренер над ответом не думает: ход просто вернётся назад. */
const LATE_MS = 3000;

const wait = (ms: number) => new Promise<null>((resolve) => setTimeout(resolve, ms, null));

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
  task: given, onFinish, onMiss, spoiled = false, onNext, nextLabel = "Следующая задача", exam = false, mood = "calm", strip, note, offer,
}: Props) {
  const settings = useSettings();
  const [task] = useState(given);
  /** Верные ходы и ответы на них. */
  const [line, setLine] = useState<Move[]>([]);
  const [slip, setSlip] = useState<Slip | null>(null);
  // Просмотр прошлых ходов, как в партии: null — позиция задачи, -1 — начальная.
  const [view, setView] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  /** 1 — показана фигура, 2 — весь ход. */
  const [hint, setHint] = useState<0 | 1 | 2>(0);
  const [clean, setClean] = useState(!spoiled);
  const [remark, setRemark] = useState<Remark>({ text: task.intro });
  const before = useRef<Promise<Analysis> | null>(null);
  const work = useRef<AbortController | null>(null);
  const side: Color = useMemo(() => {
    const turn = new Chess(task.fen).turn();
    return task.setup ? (turn === "w" ? "b" : "w") : turn;
  }, [task]);

  const position = line.at(-1)?.after ?? task.fen;
  const myTurn = position.split(" ")[1] === side;
  const step = line.length - (task.setup ? 1 : 0);
  const best = myTurn ? moveFromUci(position, task.solution[step]) : null;
  const solving = myTurn && !slip && !done;

  const played = useMemo(() => [...line, ...(slip ? [slip.move] : []), ...(slip?.answer ? [slip.answer.reply] : [])], [line, slip]);
  const last = played.length - 1;
  const index = view !== null && view < last ? view : last;
  const live = index === last;
  const shown = played[index];

  useEffect(() => {
    if (!task.setup) return;
    const timer = setTimeout(() => {
      const setup = moveFromUci(task.fen, task.setup!)!;
      buzz(setup);
      setLine([setup]);
    }, SETUP_MS);
    return () => clearTimeout(timer);
  }, [task]);

  // Пока ученик думает, движок уже смотрит позицию: ответ на ошибку придёт быстрее. В подборе уровня ответа нет.
  useEffect(() => {
    if (exam || !myTurn) return;
    const stop = new AbortController();
    before.current = lookAt(getEngine(), position, stop.signal);
    // После сбоя к следующей позиции движок запустится заново.
    before.current.catch(() => stop.signal.aborted || resetEngine());
    return () => stop.abort();
  }, [exam, myTurn, position]);

  useEffect(() => () => work.current?.abort(), []);

  /** Новое занятие отменяет прежнее. */
  function begin(): AbortSignal {
    work.current?.abort();
    work.current = new AbortController();
    return work.current.signal;
  }

  const go = (to: number) => setView(to >= last ? null : Math.max(-1, to));

  function spoil() {
    if (clean) onMiss?.();
    setClean(false);
  }

  function finish(first: boolean, result: Remark) {
    setDone(true);
    setRemark(result);
    onFinish?.(first);
  }

  function play(from: string, to: string, promotion?: string): boolean {
    if (!solving) return false;
    const move = tryMove(new Chess(position), { from, to, promotion } as never);
    if (!move) return false;
    buzz(move);
    const uci = toUci(move);
    const right =
      uci === task.solution[step] || (step === 0 && task.accepted?.includes(uci)) || new Chess(move.after).isCheckmate();
    void (right ? advance(move) : reject(move));
    return true;
  }

  async function advance(move: Move) {
    const signal = begin();
    const uci = toUci(move);
    const notes = moveNotes(moveMotifs(position, uci)!);
    setLine([...line, move]);
    setHint(0);
    const reply = task.solution[step + 1];
    if (!reply || uci !== task.solution[step] || new Chess(move.after).isGameOver()) {
      return finish(clean, { verdict: clean ? "Верно!" : "Теперь правильно!", good: true, text: explain(notes[0], task.outro) });
    }
    setRemark({ verdict: "Верно!", good: true, text: [notes[0], "Продолжай."].filter(Boolean).join(" ") });
    await wait(REPLY_MS);
    if (signal.aborted) return;
    const answer = moveFromUci(move.after, reply)!;
    buzz(answer);
    setLine([...line, move, answer]);
  }

  /** Тренер сразу отвечает на ошибку на доске, и видно, чем ход плох. В подборе уровня попытка одна. */
  async function reject(move: Move) {
    const signal = begin();
    const say = (text: string) => setRemark({ verdict: "Не совсем.", text });
    setSlip({ move, answer: null });
    setHint(0);
    spoil();
    say(exam ? "Сейчас покажу правильный ход." : "Смотри, что я отвечу.");
    if (!exam) {
      const [answer] = await Promise.all([Promise.race([answerTo(move, signal), wait(LATE_MS)]), wait(REPLY_MS)]);
      if (signal.aborted) return;
      if (answer) {
        buzz(answer.reply);
        setSlip({ move, answer });
        return say(answer.notes.slice(0, 2).join(" "));
      }
      say("Подумай, чем соперник ответит на этот ход, и попробуй ещё раз.");
    }
    await wait(WRONG_MS);
    if (signal.aborted) return;
    if (exam) reveal();
    else takeBack();
  }

  /** null — ответа нет: движок не работает или ход закончил партию. */
  async function answerTo(move: Move, signal: AbortSignal): Promise<Refutation | null> {
    try {
      return await refute({ engine: getEngine(), move, before: await before.current!, secret: true, signal });
    } catch (error) {
      if (!signal.aborted) console.error(error);
      return null;
    }
  }

  /** На доске снова позиция задачи. */
  function takeBack() {
    work.current?.abort();
    setSlip(null);
    setView(null);
  }

  function undo() {
    takeBack();
    setRemark({ text: "Попробуй ещё раз. Перед ходом подумай, чем я отвечу." });
  }

  /** В подборе уровня второй попытки нет: показываем решение и идём дальше. */
  function reveal() {
    takeBack();
    setHint(2);
    finish(false, { text: `Правильный ход: ${spokenMove(best!)}.` });
  }

  function help(to: 1 | 2) {
    takeBack();
    spoil();
    setHint(to);
    setRemark({
      text: to === 1 ? `Присмотрись к одной фигуре: это ${PIECE[best!.piece].nom} на ${best!.from}.` : `Правильный ход: ${spokenMove(best!)}. Сделай его на доске.`,
    });
  }

  // Если решает конь или другая фигура, выбор остаётся: сам собой появился бы ферзь.
  const underpromotes = [task.solution[step], ...(step === 0 ? (task.accepted ?? []) : [])].some((uci) => /^.{4}[nbr]$/.test(uci ?? ""));
  const answer = slip?.answer;
  const arrows: SquareArrow[] = hint === 2 && best ? [{ from: best.from, to: best.to, kind: "hint" }] : settings.arrows && answer ? answer.arrows : [];
  // Значок стоит у хода ученика. После ответа тренера он остаётся, если тренер не побил эту фигуру.
  const marked = shown?.color === side ? shown : answer && shown === answer.reply && shown.to !== slip.move.to ? slip.move : null;
  const text = (done && offer) || answer ? TEXT_SMALL : TEXT;

  return (
    <TrainerLayout
      coach={
        // На компьютере место под реплику занято сразу: список ходов и кнопки под ней не прыгают от её длины.
        <div className="max-wide:h-full wide:flex wide:min-h-40 wide:flex-col wide:justify-end">
          <CoachBubble stage mood={mood} name={settings.coachName}>
            <p key={`${remark.verdict}${remark.text}`} className={text}>
              {remark.verdict && (
                <strong style={{ color: `color-mix(in srgb, ${classColor(remark.good ? "best" : "mistake")} 72%, black)` }}>{remark.verdict} </strong>
              )}
              {remark.text}
            </p>
            {done && note && <p key={note} role="status" className={`mt-1 ${text}`}>{note}</p>}
          </CoachBubble>
        </div>
      }
      board={
        <>
          <LazyBoard
            id="puzzle"
            fen={shown?.after ?? task.fen}
            orientation={side}
            movable={live && solving ? side : null}
            onMove={play}
            lastMove={shown && { from: shown.from, to: shown.to, wrong: shown === slip?.move }}
            askPromotion={underpromotes}
            arrows={live ? arrows : []}
            hintSquare={live && hint === 1 && best ? best.from : null}
            badge={settings.badges && marked ? { square: marked.to, cls: marked === slip?.move ? "mistake" : "best" } : null}
          />
          <div className="flex h-7 items-center gap-2 px-4 pt-2 text-sm/5 text-muted wide:px-0">
            <PieceImage piece={`${side}K`} className="size-5 shrink-0" />
            <p className="whitespace-nowrap">Ты играешь {side === "w" ? "белыми" : "чёрными"}</p>
            {strip && <div className="min-w-0 flex-1 pl-2">{strip}</div>}
          </div>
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
        label="Кнопки задачи"
        className="h-[var(--control)]"
        choice={done && (
          <>
            {offer && (
              <button type="button" className={`${BIG} wide:text-[0.9375rem] wide:whitespace-normal`} onClick={offer.onClick}>
                <span className="wide:hidden">{offer.short}</span>
                <span className="hidden wide:inline">{offer.label}</span>
              </button>
            )}
            {onNext && <button type="button" className={`${BIG} grow-[1.25] btn-go ${offer ? "wide:text-[0.9375rem]" : "wide:text-lg"}`} onClick={onNext}>{nextLabel}</button>}
          </>
        )}
      >
        {exam ? (
          <Tool big glyph="flag" label="Не знаю" disabled={!solving} onClick={reveal} />
        ) : (
          <>
            <Tool big glyph="eye" label="Решение" disabled={!slip && (!solving || hint === 2)} onClick={() => help(2)} />
            <Tool big glyph="hint" label="Подсказка" disabled={!slip && (!solving || hint > 0)} onClick={() => help(1)} />
            {live ? (
              <Tool big glyph="undo" label="Отменить" go={Boolean(slip)} disabled={!slip} onClick={undo} />
            ) : (
              <Tool big glyph="last" label="К задаче" go onClick={() => setView(null)} />
            )}
          </>
        )}
      </ToolRow>
    </TrainerLayout>
  );
}
