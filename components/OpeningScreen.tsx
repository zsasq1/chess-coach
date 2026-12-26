"use client";

import { Chess, DEFAULT_POSITION, type Move } from "chess.js";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { OpeningCourse, OpeningLine } from "@/data/openings";
import { spokenMove, tryMove } from "@/lib/chess/notation";
import { getEngine, resetEngine } from "@/lib/engine/browser";
import type { Analysis } from "@/lib/engine/uci";
import { lookAt, refute, type Refutation } from "@/lib/game/refute";
import { useSettings } from "@/lib/game/settings";
import { useGame } from "@/lib/game/store";
import { buzz } from "@/lib/haptics";
import { unlockVoice } from "@/lib/voice";
import { BIG, MoveStrip, ToolRow } from "./BottomBar";
import { CoachBubble } from "./CoachBubble";
import { LazyBoard } from "./LazyBoard";
import { RunStrip } from "./levels/RunStrip";
import { PageBody } from "./Page";
import { Tool } from "./review/Stage";
import { TrainerLayout } from "./TrainerLayout";

const REPLY_MS = 700;
/** Ответ на ошибку: сначала видно сам неверный ход. */
const PUNISH_MS = 600;
const WRONG_MS = 800;
/** Дольше ответа не ждём: ход просто вернётся назад. */
const LATE_MS = 3000;

type Run = {
  lineId: string;
  /** Без стрелок и названий ходов: они появляются только после ошибки или подсказки. */
  memory: boolean;
  step: number;
  /** Самый далёкий шаг. По памяти вперёд можно только до него. */
  reached: number;
  /** Неверный ход: стоит на доске, пока не вернётся назад. */
  wrong: Move | null;
  /** Чем тренер наказал неверный ход. Ответ тоже стоит на доске. */
  answer: Refutation | null;
  /** Неверный ход уже вернулся, и показан верный. playable — ход неплохой, просто не из этого варианта. */
  returned: "wrong" | "playable" | null;
  /** Шаги, на которых понадобилась подсказка. */
  missed: number[];
};

const begin = (lineId: string, memory = false): Run => ({ lineId, memory, step: 0, reached: 0, wrong: null, answer: null, returned: null, missed: [] });
const moveTo = (run: Run, step: number): Run => ({ ...run, step, reached: Math.max(run.reached, step), wrong: null, answer: null, returned: null });
const miss = (run: Run): Run => ({ ...run, missed: [...new Set([...run.missed, run.step])] });

const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);
/** «конь f3» не разрывается между строками. */
const glue = (text: string) => text.replace(/ (?=[a-h][1-8])/g, "\u00a0");

export function OpeningScreen({ course }: { course: OpeningCourse }) {
  const router = useRouter();
  const { coachName, level, style, arrows } = useSettings();
  const phase = useGame((state) => state.phase);
  const [run, setRun] = useState(() => begin(course.lines[0].id));
  const [asking, setAsking] = useState(false);
  const { lineId, memory, step, reached, wrong, answer, returned, missed } = run;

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
    setRun((r) => moveTo(r, to));
  };
  /** Сначала убирает с доски неверный ход, а если его нет, возвращает к своему прошлому ходу. */
  const undo = wrong ? () => setRun((r) => ({ ...r, wrong: null, answer: null, returned: "wrong" })) : back >= 0 ? () => go(back) : null;

  // Ходы соперника делаются сами.
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      buzz(moves[step]);
      setRun((r) => moveTo(r, r.step + 1));
    }, REPLY_MS);
    return () => clearTimeout(timer);
  }, [waiting, step, moves]);

  // Пока ученик думает, движок уже смотрит позицию: ответ на ошибку не заставит ждать.
  const look = useRef<Promise<Analysis> | null>(null);
  useEffect(() => {
    if (!mine) return;
    const stop = new AbortController();
    look.current = lookAt(getEngine(), fen, stop.signal);
    look.current.catch(() => stop.signal.aborted || resetEngine());
    return () => stop.abort();
  }, [mine, fen]);

  // Плохой ход тренер наказывает прямо на доске, и позиция ждёт, пока ход не отменят. Остальные возвращаются сами.
  useEffect(() => {
    if (!wrong) return;
    const stop = new AbortController();
    const { signal } = stop;
    const wait = (ms: number) => new Promise<null>((done) => setTimeout(done, ms, null));
    const [punish, giveBack] = [wait(PUNISH_MS), wait(WRONG_MS)];
    const seeing = look.current!.then((before) => refute({ engine: getEngine(), move: wrong, before, signal })).catch(() => null);
    void Promise.race([seeing, wait(LATE_MS)]).then(async (seen) => {
      await (seen?.bad ? punish : giveBack);
      if (signal.aborted) return;
      // Опоздавший анализ больше не нужен.
      stop.abort();
      if (seen?.bad) {
        buzz(seen.reply);
        setRun((r) => ({ ...r, answer: seen }));
      } else setRun((r) => ({ ...r, wrong: null, returned: seen ? "playable" : "wrong" }));
    });
    return () => stop.abort();
  }, [wrong]);

  function play(from: string, to: string, promotion?: string): boolean {
    if (next.from === from && next.to === to && next.promotion === promotion) {
      buzz(next);
      go(step + 1);
      return true;
    }
    const move = tryMove(new Chess(fen), { from, to, promotion } as never);
    if (!move) return false;
    buzz(move);
    setRun((r) => miss({ ...r, wrong: move, returned: null }));
    return true;
  }

  function startGame() {
    unlockVoice();
    useGame.getState().start({ color: course.side, level, style, startFen: fen, opening: course.name });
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
    if (answer) return { key: `answer${step}`, text: answer.notes.slice(0, 2).join(" ") };
    if (returned) {
      const title = returned === "wrong" ? "Здесь другой ход" : "Так тоже можно, но здесь другой ход";
      return { key: `${returned}${step}`, title: `${title}: ${spokenMove(next)}.`, text: next.note! };
    }
    if (memory && helped && mine) return { key: `hint${step}`, title: `Подсказка: ${spokenMove(next)}.`, text: next.note! };
    if (showNext || (waiting && !memory && told >= 0)) {
      const move = moves[told];
      return { key: `${told}`, title: `${sentence(spokenMove(move))}.`, text: `${move.note}${told < 2 ? " Ходи по стрелке." : ""}` };
    }
    // По памяти прежнее пояснение не повторяем: после ответа соперника оно может быть уже неверным.
    if (back >= 0) return { key: `after${back}`, title: missed.includes(back) ? "Теперь правильно." : "Верно!", text: "Какой ход дальше?" };
    return { key: "start", text: mine ? "Теперь по памяти, без стрелок. Какой ход первый?" : "Смотри, как начинает соперник." };
  }
  const { key, title, text } = remark();

  // Только то, что на доске: следующий ход по памяти был бы подсказкой.
  const shown = [...moves.slice(0, step), ...(wrong ? [wrong] : []), ...(answer ? [answer.reply] : [])];

  // «Играть» всегда слева: справа была «Отменить», и лишнее нажатие не должно начать партию.
  const choice = asking ? (
    <Fragment key="ask">
      <button type="button" className={BIG} onClick={() => setAsking(false)}>Отмена</button>
      <button type="button" className={`${BIG} btn-go`} onClick={startGame}>Начать новую</button>
    </Fragment>
  ) : done ? (
    <Fragment key="done">
      <button type="button" className={`${BIG} ${memory ? "btn-go" : ""}`} onClick={() => (inGame ? setAsking(true) : startGame())}>
        <span>Играть<span className="sr-only"> с этой позиции</span></span>
      </button>
      <button type="button" className={`${BIG} ${memory ? "" : "btn-go"}`} onClick={() => start(begin(lineId, true))}>
        {memory ? "Ещё раз" : "По памяти"}
      </button>
    </Fragment>
  ) : null;

  return (
    <PageBody title={course.name} back={{ href: "/openings", label: "Все дебюты" }} fit>
      <TrainerLayout
        top={<LinePicker lines={course.lines} current={lineId} onPick={(id) => start(begin(id))} />}
        coach={
          // На компьютере место под реплику постоянное: кнопки под ней не прыгают от её длины.
          <div className="max-wide:h-full wide:flex wide:h-36 wide:flex-col wide:justify-end">
            <CoachBubble stage mood={reached === moves.length ? "victory" : "calm"} name={coachName} typing={Boolean(wrong) && !answer} text="text-[0.9375rem]/[1.3] wide:leading-snug wide:tall:text-base wide:tall:leading-normal">
              <p key={`${lineId}${memory}${key}`} className="animate-appear">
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
              fen={answer?.reply.after ?? wrong?.after ?? fen}
              orientation={course.side}
              movable={mine && !wrong ? course.side : null}
              onMove={play}
              askPromotion={Boolean(next?.promotion && next.promotion !== "q")}
              lastMove={answer ? answer.reply : wrong ? { from: wrong.from, to: wrong.to, wrong: true } : (moves[step - 1] ?? null)}
              arrows={answer ? (arrows ? answer.arrows : []) : showNext && !wrong ? [{ from: next.from, to: next.to, kind: "hint" }] : []}
            />
            <div className="px-4 pt-2 wide:px-0 wide:pt-3">
              <RunStrip marks={marks} total={own} label={`Пройдено ${passed} из ${own}`} />
            </div>
          </>
        }
        moves={
          <MoveStrip
            moves={shown}
            startFen={DEFAULT_POSITION}
            current={shown.length - 1}
            onBack={undo}
            onNext={wrong || done || (memory && step === reached) ? null : () => go(step + 1)}
            empty="Здесь появятся ходы варианта."
            className="wide:h-44"
          />
        }
        below={
          <section>
            <h2 className="mt-3 mb-1 text-lg font-bold">Главные идеи</h2>
            {course.ideas.map((idea) => <p key={idea} className="mb-2 text-muted">{idea}</p>)}
          </section>
        }
      >
        <ToolRow label="Кнопки варианта" choice={choice} className="wide:h-[var(--control)]">
          <Tool big glyph="first" label="Сначала" disabled={step === 0} onClick={() => start(begin(lineId, memory))} />
          {memory ? (
            <Tool big glyph="hint" label="Подсказка" disabled={!mine || helped} onClick={() => setRun(miss)} />
          ) : (
            <Tool big glyph="blind" label="По памяти" onClick={() => start(begin(lineId, true))} />
          )}
          <Tool big glyph="undo" label="Отменить" go={Boolean(answer)} disabled={!undo} onClick={() => undo?.()} />
        </ToolRow>
      </TrainerLayout>
    </PageBody>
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
