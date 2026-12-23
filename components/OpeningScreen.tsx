"use client";

import { Chess, DEFAULT_POSITION, type Move } from "chess.js";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { OpeningCourse, OpeningLine } from "@/data/openings";
import { spokenMove, tryMove } from "@/lib/chess/notation";
import { useSettings } from "@/lib/game/settings";
import { useGame } from "@/lib/game/store";
import { unlockVoice } from "@/lib/voice";
import { CoachBubble } from "./CoachBubble";
import { Icon } from "./icons";
import { LazyBoard } from "./LazyBoard";
import { PageBody } from "./Page";
import { TrainerLayout } from "./TrainerLayout";

const REPLY_MS = 700;
const WRONG_MS = 800;

type Run = {
  lineId: string;
  /** Без стрелок и названий ходов: они появляются только после ошибки. */
  memory: boolean;
  step: number;
  /** Неверный ход: стоит на доске, пока не вернётся назад. */
  wrong: Move | null;
  /** Шаги, на которых понадобилась подсказка. */
  missed: number[];
  /** Вариант уже пройден. Лицо тренера меняется только в этот момент. */
  finished: boolean;
};

const begin = (lineId: string, memory = false): Run => ({ lineId, memory, step: 0, wrong: null, missed: [], finished: false });

const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);
/** «конь f3» не разрывается между строками. */
const glue = (text: string) => text.replace(/ (?=[a-h][1-8])/g, "\u00a0");

export function OpeningScreen({ course }: { course: OpeningCourse }) {
  const router = useRouter();
  const { coachName, level } = useSettings();
  const phase = useGame((state) => state.phase);
  const [run, setRun] = useState(() => begin(course.lines[0].id));
  const [asking, setAsking] = useState(false);
  const { lineId, memory, step, wrong, missed, finished } = run;

  const moves = useMemo(() => {
    const chess = new Chess();
    return course.lines.find(({ id }) => id === lineId)!.moves.map(({ san, note }) => Object.assign(chess.move(san), { note }));
  }, [course, lineId]);
  const fen = step === 0 ? DEFAULT_POSITION : moves[step - 1].after;
  const next = moves[step];
  const done = !next;
  const mine = next?.color === course.side;
  const waiting = !done && !mine;
  const helped = missed.includes(step);
  // Назад возвращаемся к своему ходу: на ходу соперника он сразу сходил бы снова.
  const back = moves.findLastIndex(({ color }, i) => i < step && color === course.side);
  const own = moves.filter(({ color }) => color === course.side).length;
  const passed = moves.slice(0, step).filter(({ color }) => color === course.side).length;

  const start = (next: Run) => {
    setAsking(false);
    setRun(next);
  };
  const go = (to: number) => {
    setAsking(false);
    setRun((r) => ({ ...r, step: to, wrong: null, finished: r.finished || to === moves.length }));
  };

  // Ходы соперника делаются сами.
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setRun((r) => ({ ...r, step: r.step + 1 })), REPLY_MS);
    return () => clearTimeout(timer);
  }, [waiting, step, lineId]);

  useEffect(() => {
    if (!wrong) return;
    const timer = setTimeout(() => setRun((r) => ({ ...r, wrong: null })), WRONG_MS);
    return () => clearTimeout(timer);
  }, [wrong]);

  function play(from: string, to: string, promotion?: string): boolean {
    if (next.from === from && next.to === to) {
      go(step + 1);
      return true;
    }
    const move = tryMove(new Chess(fen), { from, to, promotion } as never);
    if (move) setRun((r) => ({ ...r, wrong: move, missed: [...new Set([...r.missed, step])] }));
    return Boolean(move);
  }

  /** Вперёд. По памяти это подсказка: ход показан, значит его ещё не помнят. */
  function forward() {
    if (memory && mine) setRun((r) => ({ ...r, missed: [...new Set([...r.missed, step])] }));
    go(step + 1);
  }

  function startGame() {
    unlockVoice();
    useGame.getState().start({ color: course.side, level, startFen: fen });
    router.push("/");
  }

  // Пока соперник отвечает, на экране остаётся пояснение к сделанному ходу.
  const told = mine ? step : step - 1;
  const showNext = mine && (!memory || helped);
  const inGame = phase !== "setup" && phase !== "loading" && phase !== "over";

  function remark(): { key: string; title?: string; text: string } {
    if (asking) return { key: "ask", text: "У тебя есть незаконченная партия. Начать новую и оставить её?" };
    if (done && !memory) return { key: "done", text: "Готово, это основная расстановка! Теперь попробуй по памяти." };
    if (done && missed.length === 0) return { key: "done", text: "Готово! Весь вариант по памяти и без ошибок. Сыграем с этой позиции?" };
    if (done) return { key: "done", text: `Готово! Подсказок понадобилось: ${missed.length}. Повтори ещё раз, и вариант запомнится.` };
    if (helped && mine) return { key: `help${step}`, title: `Здесь другой ход: ${spokenMove(next)}.`, text: next.note! };
    if (showNext || (waiting && !memory && told >= 0)) {
      const move = moves[told];
      return { key: `${told}`, title: `${sentence(spokenMove(move))}.`, text: `${move.note}${told < 2 ? " Ходи по стрелке." : ""}` };
    }
    // По памяти прежнее пояснение не повторяем: после ответа соперника оно может быть уже неверным.
    if (back >= 0) return { key: `after${back}`, title: missed.includes(back) ? "Теперь правильно." : "Верно!", text: "Какой ход дальше?" };
    return { key: "start", text: mine ? "Теперь по памяти, без стрелок. Какой ход первый?" : "Смотри, как начинает соперник." };
  }
  const { key, title, text } = remark();

  return (
    <PageBody title={course.name} back={{ href: "/openings", label: "Все дебюты" }} fit>
      <TrainerLayout
        coach={
          <div className="flex min-h-0 flex-1 flex-col gap-1 tall:gap-2 wide:gap-4">
            <LinePicker lines={course.lines} current={lineId} onPick={(id) => start(begin(id))} />
            {/* На компьютере место под реплику постоянное: кнопки под ней не прыгают от её длины. */}
            <div className="flex min-h-0 flex-1 flex-col justify-end wide:h-36 wide:flex-none">
              <CoachBubble mood={finished ? "victory" : "calm"} name={coachName}>
                <p key={`${lineId}${memory}${key}`} className="animate-appear text-[0.9375rem] leading-snug tall:text-base tall:leading-normal">
                  {title && <strong>{glue(title)} </strong>}
                  {glue(text)}
                </p>
              </CoachBubble>
            </div>
          </div>
        }
        board={
          <LazyBoard
            id="opening"
            fen={wrong?.after ?? fen}
            orientation={course.side}
            movable={mine && !wrong ? course.side : null}
            onMove={play}
            lastMove={wrong ? { from: wrong.from, to: wrong.to, wrong: true } : (moves[step - 1] ?? null)}
            arrows={showNext && !wrong ? [{ from: next.from, to: next.to, kind: "hint" }] : []}
          />
        }
        below={
          <section>
            <h2 className="mt-3 mb-1 text-lg font-bold">Главные идеи</h2>
            {course.ideas.map((idea) => <p key={idea} className="mb-2 text-muted">{idea}</p>)}
          </section>
        }
      >
        {/* Место под всё занято сразу, поэтому доска и кнопки стоят на месте от первого хода до последнего. */}
        <div className="flex flex-wrap gap-2">
          <div className="flex gap-2 tall:w-full wide:w-full">
            <StepButton icon="undo" label="Сначала" disabled={step === 0} onClick={() => start(begin(lineId, memory && !done))} />
            <StepButton icon="back" label="Назад" disabled={back < 0} onClick={() => go(back)} />
            <StepButton icon="next" label="Вперёд" disabled={done} onClick={forward} />
          </div>
          <div className="grid h-12 min-w-0 flex-1 grid-cols-[2fr_3fr] items-center gap-2 tall:basis-full wide:basis-full">
            {asking ? (
              <>
                <button type="button" className={ANSWER} onClick={() => setAsking(false)}>Отмена</button>
                <button type="button" className={`${ANSWER} btn-go`} onClick={startGame}>Начать новую</button>
              </>
            ) : done ? (
              <>
                <button type="button" className={`${ANSWER} ${memory ? "" : "btn-go"}`} onClick={() => start(begin(lineId, true))}>
                  {memory ? "Ещё раз" : "По памяти"}
                </button>
                <button type="button" className={`${ANSWER} ${memory ? "btn-go" : ""}`} onClick={() => (inGame ? setAsking(true) : startGame())}>
                  Играть с этой позиции
                </button>
              </>
            ) : (
              <Progress value={passed} max={own} />
            )}
          </div>
        </div>
      </TrainerLayout>
    </PageBody>
  );
}

const ANSWER = "btn h-full min-w-0 px-1 text-[0.8125rem]/tight tall:text-base/tight wide:text-base/tight";

function StepButton({ icon, label, disabled, onClick }: { icon: "undo" | "back" | "next"; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className="btn min-w-11 flex-1 px-2" disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
      <span className="sr-only tall:not-sr-only wide:not-sr-only">{label}</span>
    </button>
  );
}

function Progress({ value, max }: { value: number; max: number }) {
  return (
    <div className="col-span-2 flex items-center gap-3">
      <div role="progressbar" aria-label="Пройдено ходов" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} className="h-2 flex-1 overflow-hidden rounded-full bg-raised">
        <div className="h-full rounded-full bg-go transition-transform duration-500 ease-soft" style={{ transform: `translateX(${(value / max - 1) * 100}%)` }} />
      </div>
      <span className="text-sm text-muted tabular-nums">{value} из {max}</span>
    </div>
  );
}

/** Варианты в одну строку. Длинные названия прокручиваются вбок, подсветка переезжает к выбранному. */
function LinePicker({ lines, current, onPick }: { lines: OpeningLine[]; current: string; onPick: (id: string) => void }) {
  const mark = useRef<HTMLSpanElement>(null);
  const last = useRef<{ x: number; y: number; width: number } | null>(null);

  // Подсветка лежит внутри выбранной кнопки, поэтому всегда ей по размеру. Едет она от места прежней.
  useLayoutEffect(() => {
    const pill = mark.current!.parentElement!;
    const list = pill.parentElement!;
    const from = last.current;
    const to = { x: pill.offsetLeft, y: pill.offsetTop, width: pill.offsetWidth };
    last.current = to;
    if (!from) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollTo({ left: to.x - (list.clientWidth - to.width) / 2, behavior: calm ? "instant" : "smooth" });
    if (calm) return;
    mark.current!.animate(
      [
        { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)`, width: `${from.width}px` },
        { transform: "none", width: `${to.width}px` },
      ],
      // Кривая --ease-glide.
      { duration: 380, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
    );
  }, [current]);

  return (
    <div
      role="group"
      aria-label="Вариант"
      className="relative isolate -mx-3 flex shrink-0 gap-1 overflow-x-auto px-3 [scrollbar-width:none] wide:mx-0 wide:flex-wrap wide:px-0"
    >
      {lines.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === current}
          className="relative h-9 shrink-0 cursor-pointer rounded-lg px-3 text-sm font-semibold whitespace-nowrap text-muted transition-colors duration-200 hover:text-ink aria-pressed:text-paper-ink aria-[pressed=false]:bg-raised/50 tall:h-10 tall:text-base wide:text-base"
          onClick={() => onPick(id)}
        >
          {id === current && <span ref={mark} className="absolute inset-y-0 left-0 -z-10 w-full rounded-lg bg-paper" />}
          {name}
        </button>
      ))}
    </div>
  );
}
