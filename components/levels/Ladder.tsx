"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSettings } from "@/lib/game/settings";
import {
  goTo, isPassed, RANK_LEVELS, RANKS, rankOf, skipTest, stepOf, TEST_LENGTH, unfinished, type Progress,
} from "@/lib/game/levels";
import type { Puzzle } from "@/lib/game/types";
import { useData } from "@/lib/useData";
import { CoachBubble } from "../CoachBubble";
import { Icon } from "../icons";
import { PieceImage } from "../PieceImage";
import { FILES_IMAGE, isPromoted, levelName, lookOf, rangeName, SquareFill } from "./Square";
import { useLevels } from "./store";

export function Ladder({ progress }: { progress: Progress }) {
  const router = useRouter();
  const change = useLevels((state) => state.change);
  const [picked, setPicked] = useState<number | null>(null);
  const selected = picked ?? progress.level;

  const testing = progress.test && progress.test.answers.length < TEST_LENGTH ? progress.test.answers.length : 0;
  function startTest() {
    if (!testing) change((p) => ({ ...p, test: null }));
    router.push("/puzzles?view=test");
  }

  return (
    <div className="grid gap-4 wide:grid-cols-[minmax(0,35rem)_minmax(20rem,1fr)] wide:grid-rows-[auto_1fr] wide:gap-x-8">
      <section aria-label="Уровень" className="wide:col-start-2">
        {progress.started ? (
          <Details
            progress={progress}
            level={selected}
            onSolve={() => {
              change((p) => goTo(p, selected));
              router.push("/puzzles?view=level");
            }}
          />
        ) : (
          <Welcome testing={testing} onTest={startTest} onSkip={() => change(skipTest)} />
        )}
      </section>

      <section aria-label="Все разряды" className="-mx-4 wide:col-start-1 wide:row-span-2 wide:row-start-1 wide:mx-0">
        <Files progress={progress} selected={progress.started ? selected : null} onPick={setPicked} />
      </section>

      <div className="flex flex-col gap-1 wide:col-start-2">
        <MistakesLink />
        {progress.started && (
          <button type="button" className="flex min-h-11 items-center gap-3 text-left text-muted hover:text-ink" onClick={startTest}>
            <Icon name="undo" className="mx-2.5 shrink-0" />
            {testing ? `Продолжить подбор: сделано ${testing} из ${TEST_LENGTH}` : "Подобрать уровень заново"}
          </button>
        )}
        <p className="mt-1 text-sm text-muted">
          Каждая вертикаль — разряд: пять уровней, и пешка превращается. Награда за 8 из 10 — конь, за 9 — ладья, за 10 — ферзь.
          Разряды здесь игровые, не официальные.
        </p>
      </div>
    </div>
  );
}

function Welcome({ testing, onTest, onSkip }: { testing: number; onTest: () => void; onSkip: () => void }) {
  const coachName = useSettings((state) => state.coachName);
  return (
    <>
      <CoachBubble mood="calm" name={coachName}>
        <p>
          {testing
            ? `Подбор не закончен: сделано ${testing} из ${TEST_LENGTH}. Продолжим с того же места.`
            : "Подберём уровень, чтобы не решать слишком лёгкое. Восемь задач: после верного ответа они труднее, после ошибки легче."}
        </p>
      </CoachBubble>
      <div className="mt-3 grid grid-cols-[1.7fr_1fr] gap-2 max-wide:mt-4 max-wide:gap-2.5">
        <button type="button" className="btn btn-go btn-big wide:min-h-13 wide:text-lg" onClick={onTest}>{testing ? "Продолжить подбор" : "Подобрать уровень"}</button>
        <button type="button" className="btn btn-big max-wide:px-2" onClick={onSkip}>Пропустить</button>
      </div>
    </>
  );
}

/** Выбранное поле и главная кнопка. Высота не меняется, чтобы доска под ней не прыгала. */
function Details({ progress, level, onSolve }: { progress: Progress; level: number; onSolve: () => void }) {
  const look = lookOf(progress, level);
  const closed = level > progress.open;
  const best = progress.best[level] ?? 0;
  const done = unfinished(progress, level);
  const goal = closed
    ? "Откроется после предыдущего уровня"
    : done
      ? `Подход не закончен: сделано ${done} из 10`
      : isPassed(progress, level)
        ? `Пройден: ${best} из 10. ${best < 10 ? "Можно лучше!" : "Лучше не бывает."}`
        : best
          ? `Лучший результат ${best} из 10, нужно 8`
          : "Реши 8 из 10 с первой попытки";
  return (
    <>
      <div key={level} className="flex animate-appear items-center gap-3">
        <span className="size-16 shrink-0 overflow-hidden rounded-md bg-board-light"><SquareFill look={look} /></span>
        <div className="min-w-0">
          <h2 className="truncate text-2xl font-extrabold">{RANKS[rankOf(level)].name}</h2>
          <p className="leading-snug">Уровень {stepOf(level)} из {RANK_LEVELS} <span className="text-muted">· <span className="max-[25rem]:hidden">рейтинг </span>{rangeName(level)}</span></p>
          <p className="truncate text-sm leading-snug text-muted" data-testid="level-goal">{goal}</p>
        </div>
      </div>
      <button type="button" className="btn btn-go btn-big mt-3 w-full max-wide:mt-4 wide:min-h-13 wide:text-lg" disabled={closed} onClick={onSolve}>
        {closed ? "Пока закрыт" : done ? "Продолжить" : isPassed(progress, level) ? "Решать ещё раз" : "Решать"}
      </button>
    </>
  );
}

/** Вся лестница на одной доске: вертикаль — разряд, поля с третьего по седьмое — уровни. */
function Files({ progress, selected, onPick }: { progress: Progress; selected: number | null; onPick: (level: number) => void }) {
  const here = progress.started ? rankOf(progress.level) : -1;
  return (
    <>
      <div className="grid aspect-[8/7] grid-cols-8 grid-rows-7 overflow-hidden wide:rounded-t-md" style={FILES_IMAGE} data-testid="ladder">
        {RANKS.map((rank, r) => {
          const first = r * RANK_LEVELS;
          const opened = progress.started && first <= progress.open;
          const column = { gridColumn: r + 1 };
          return (
            <div key={rank.name} className="contents" role="group" aria-label={rank.name}>
              {/* Пока пешка не вышла на вертикаль, она ждёт на своём поле. */}
              <span style={{ ...column, gridRow: 7 }} aria-hidden="true">
                {r !== here && !isPromoted(progress, r) && (
                  <span className="grid size-full place-items-center" style={opened ? undefined : { background: "rgb(31 30 28 / 0.74)" }}>
                    <PieceImage piece="wP" className={`size-[92%] ${opened ? "" : "opacity-45"}`} />
                  </span>
                )}
              </span>
              {Array.from({ length: RANK_LEVELS }, (_, i) => first + i).map((level) => {
                const look = lookOf(progress, level);
                const points = progress.best[level] ?? 0;
                const state = look.kind === "closed" ? "закрыт" : isPassed(progress, level) ? `пройден, ${points} из 10` : "открыт";
                return (
                  <button
                    key={level}
                    type="button"
                    style={{ ...column, gridRow: 7 - stepOf(level) }}
                    aria-label={`${levelName(level)}: ${state}`}
                    aria-pressed={level === selected}
                    className="relative aria-pressed:z-10 aria-pressed:outline-3 aria-pressed:-outline-offset-3 aria-pressed:outline-paper"
                    onClick={() => onPick(level)}
                  >
                    <SquareFill look={look} />
                  </button>
                );
              })}
              <span style={{ ...column, gridRow: 1 }} aria-hidden="true">
                {isPromoted(progress, r) ? (
                  <SquareFill look={{ kind: "queen" }} />
                ) : (
                  <SquareFill look={{ kind: "closed" }}><PieceImage piece="wQ" className="size-[74%] opacity-20" /></SquareFill>
                )}
              </span>
            </div>
          );
        })}
      </div>
      <div className="grid h-8 grid-cols-8 place-items-center bg-panel text-sm font-bold text-muted wide:rounded-b-md" aria-hidden="true">
        {RANKS.map(({ name, short }, r) => (
          <span key={name} className={r === here ? "text-go" : ""}>{short}</span>
        ))}
      </div>
    </>
  );
}

function MistakesLink() {
  const { data } = useData<{ due: Puzzle[]; total: number }>("/api/puzzles");
  const count = data?.due.length ?? 0;
  return (
    <Link href="/puzzles?view=mistakes" className="-mx-2 flex min-h-14 items-center gap-3 rounded-lg px-2 hover:bg-raised">
      <PieceImage piece="bN" className="size-11 shrink-0" />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block font-bold">Задачи из твоих ошибок</span>
        <span className="block text-sm text-muted">
          {!data ? "\u00a0" : count ? `На сегодня: ${count}` : data.total ? "На сегодня всё решено" : "Появятся после партий"}
        </span>
      </span>
      {count > 0 && <span className="grid h-7 min-w-7 place-items-center rounded-full bg-go px-2 font-bold text-go-ink tabular-nums" aria-hidden="true">{count}</span>}
      <Icon name="next" className="shrink-0 text-muted" />
    </Link>
  );
}
