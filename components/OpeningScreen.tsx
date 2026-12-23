"use client";

import { Chess, DEFAULT_POSITION, type Move } from "chess.js";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { OpeningCourse, OpeningLine } from "@/data/openings";
import { spokenMove, tryMove } from "@/lib/chess/notation";
import { useSettings } from "@/lib/game/settings";
import { useGame } from "@/lib/game/store";
import { buzz } from "@/lib/haptics";
import { unlockVoice } from "@/lib/voice";
import { CoachBubble } from "./CoachBubble";
import { Icon } from "./icons";
import { LazyBoard } from "./LazyBoard";
import { RunStrip } from "./levels/RunStrip";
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
  // Полоса под доской: где понадобилась подсказка, там жёлтое.
  const marks = moves.slice(0, step).flatMap(({ color }, i) => (color === course.side ? [!missed.includes(i)] : []));
  const passed = marks.length;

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
    const timer = setTimeout(() => {
      buzz(moves[step]);
      setRun((r) => ({ ...r, step: r.step + 1 }));
    }, REPLY_MS);
    return () => clearTimeout(timer);
  }, [waiting, step, moves]);

  useEffect(() => {
    if (!wrong) return;
    const timer = setTimeout(() => setRun((r) => ({ ...r, wrong: null })), WRONG_MS);
    return () => clearTimeout(timer);
  }, [wrong]);

  function play(from: string, to: string, promotion?: string): boolean {
    if (next.from === from && next.to === to) {
      buzz(next);
      go(step + 1);
      return true;
    }
    const move = tryMove(new Chess(fen), { from, to, promotion } as never);
    if (!move) return false;
    buzz(move);
    setRun((r) => ({ ...r, wrong: move, missed: [...new Set([...r.missed, step])] }));
    return true;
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
        top={<LinePicker lines={course.lines} current={lineId} onPick={(id) => start(begin(id))} />}
        coach={
          // На компьютере место под реплику постоянное: кнопки под ней не прыгают от её длины.
          <div className="max-wide:h-full wide:flex wide:h-36 wide:flex-col wide:justify-end">
            <CoachBubble stage mood={finished ? "victory" : "calm"} name={coachName}>
              <p key={`${lineId}${memory}${key}`} className="animate-appear text-[0.9375rem] leading-snug max-wide:leading-[1.3] tall:text-base max-wide:tall:leading-snug wide:tall:leading-normal">
                {title && <strong>{glue(title)} </strong>}
                {glue(text)}
              </p>
            </CoachBubble>
          </div>
        }
        board={
          <>
            <LazyBoard
              id="opening"
              fen={wrong?.after ?? fen}
              orientation={course.side}
              movable={mine && !wrong ? course.side : null}
              onMove={play}
              lastMove={wrong ? { from: wrong.from, to: wrong.to, wrong: true } : (moves[step - 1] ?? null)}
              arrows={showNext && !wrong ? [{ from: next.from, to: next.to, kind: "hint" }] : []}
            />
            <div className="px-4 pt-2 wide:hidden">
              <RunStrip marks={marks} total={own} label={`Пройдено ${passed} из ${own}`} />
            </div>
          </>
        }
        below={
          <section>
            <h2 className="mt-3 mb-1 text-lg font-bold">Главные идеи</h2>
            {course.ideas.map((idea) => <p key={idea} className="mb-2 text-muted">{idea}</p>)}
          </section>
        }
      >
        {/*
          На телефоне ряд один. В конце варианта в нём стоят другие кнопки того же размера: справа, где была «Вперёд»,
          оказывается «По памяти», чтобы лишнее нажатие не начало партию. На компьютере рядов два, и место занято сразу.
        */}
        <div className="grid grid-cols-[1.15fr_1fr_1.1fr] gap-2.5 wide:flex wide:flex-wrap wide:gap-2">
          <div className="cascade cascade-row contents [--after:1] wide:flex wide:w-full wide:gap-2">
            <StepButton icon="undo" label="Сначала" away={done || asking} disabled={step === 0} onClick={() => start(begin(lineId, memory && !done))} />
            <StepButton icon="back" label="Назад" away={asking} disabled={back < 0} onClick={() => go(back)} />
            <StepButton icon="next" label="Вперёд" away={done || asking} disabled={done} onClick={forward} />
          </div>
          <div className="cascade cascade-row contents [--after:2] wide:grid wide:h-12 wide:min-w-0 wide:flex-1 wide:basis-full wide:grid-cols-[2fr_3fr] wide:items-center wide:gap-2">
            {asking ? (
              <>
                <button type="button" className={ANSWER} onClick={() => setAsking(false)}>Отмена</button>
                <button type="button" className={`${ANSWER} btn-go max-wide:col-span-2`} onClick={startGame}>Начать новую</button>
              </>
            ) : done ? (
              <>
                <button type="button" className={`${ANSWER} ${memory ? "" : "btn-go"}`} onClick={() => start(begin(lineId, true))}>
                  {memory ? "Ещё раз" : "По памяти"}
                </button>
                <button type="button" className={`${ANSWER} max-wide:-order-1 ${memory ? "btn-go" : ""}`} onClick={() => (inGame ? setAsking(true) : startGame())}>
                  <span>Играть<span className="max-wide:sr-only"> с этой позиции</span></span>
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

const ANSWER = "btn btn-big min-w-0 px-1 wide:h-full wide:text-base/tight";

/** away — на телефоне место кнопки занято другой. */
function StepButton({ icon, label, away, disabled, onClick }: { icon: "undo" | "back" | "next"; label: string; away: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`btn btn-big min-w-0 px-1 max-wide:gap-1.5 wide:flex-1 wide:px-2 ${icon === "next" ? "max-wide:flex-row-reverse" : ""} ${away ? "max-wide:hidden" : ""}`}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} className="shrink-0" />
      {label}
    </button>
  );
}

function Progress({ value, max }: { value: number; max: number }) {
  return (
    <div className="hidden items-center gap-3 wide:col-span-2 wide:flex">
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
      className="cascade cascade-row relative isolate flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] wide:flex-wrap wide:gap-1 wide:px-0"
    >
      {lines.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === current}
          className="relative h-11 shrink-0 cursor-pointer rounded-lg px-3 text-[0.9375rem] font-semibold whitespace-nowrap text-muted transition-colors duration-200 hover:text-ink aria-pressed:text-paper-ink aria-[pressed=false]:bg-raised/50 tall:text-base wide:h-9 wide:text-base wide:tall:h-10"
          onClick={() => onPick(id)}
        >
          {id === current && <span ref={mark} className="absolute inset-y-0 left-0 -z-10 w-full rounded-lg bg-paper" />}
          {name}
        </button>
      ))}
    </div>
  );
}
