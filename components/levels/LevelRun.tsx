"use client";

import Link from "next/link";
import { useState } from "react";
import { loadRank } from "@/data/puzzles";
import {
  answer, awardFor, currentRun, goTo, isFinished, isPassed, jumpUp, miss, PASS_SCORE, RANK_LEVELS, RANKS, rankOf, RUN_LENGTH, score, stepOf,
  streak, tooEasy, type Progress, type Run,
} from "@/lib/game/levels";
import { useSettings } from "@/lib/game/settings";
import { CoachBubble } from "../CoachBubble";
import { Loading, PageBody, Problem } from "../Page";
import { PieceImage } from "../PieceImage";
import { PuzzleBoard, puzzleTask } from "../PuzzleBoard";
import { TrainerLayout } from "../TrainerLayout";
import { RunStrip } from "./RunStrip";
import { PROMOTION, Scene } from "./Scene";
import { useLevels } from "./store";
import { useFile } from "./useFile";

/** Подход: десять задач, потом итог. */
export function LevelRun({ progress }: { progress: Progress }) {
  const { change, saveProblem } = useLevels();
  // Номер решённой задачи, пока ученик не нажал «Следующая»: прогресс уже ушёл вперёд.
  const [held, setHeld] = useState<number | null>(null);
  const finished = progress.run && isFinished(progress.run) ? progress.run : null;
  const level = finished?.level ?? progress.level;
  const { data, failed } = useFile(loadRank, rankOf(level));
  const pool = data?.[level % RANK_LEVELS];
  const run = finished ?? (pool ? currentRun(progress, pool.map(({ id }) => id)) : null);
  const [resumedAt, setResumedAt] = useState(progress.run?.marks.length ?? 0);

  const page = { title: RANKS[rankOf(level)].name, aside: <span className="text-muted">Уровень {stepOf(level)}</span>, back: { href: "/puzzles", label: "Все уровни" } };
  if (finished && held === null) {
    return <PageBody {...page} fit><Result progress={progress} run={finished} /></PageBody>;
  }
  if (failed) return <PageBody {...page}><Problem text="Задачи не загрузились. Проверь интернет." onRetry={() => location.reload()} /></PageBody>;
  if (!run || !pool) return <PageBody {...page}><Loading /></PageBody>;

  const at = held ?? run.marks.length;
  const puzzle = pool.find(({ id }) => id === run.ids[at])!;
  const inRow = held === null ? 0 : streak(run.marks);
  const easy = held !== null && tooEasy(run);
  const intro =
    at === 0
      ? `Десять задач. Реши ${PASS_SCORE} с первой попытки, и уровень пройден. Найди лучший ход.`
      : at === resumedAt
        ? `Продолжаем: задача ${at + 1} из ${RUN_LENGTH}. Найди лучший ход.`
        : "Найди лучший ход.";

  return (
    <PageBody {...page} fit>
      <PuzzleBoard
        task={puzzleTask(puzzle, intro)}
        spoiled={run.missed}
        onMiss={() => change((p) => miss(p, run))}
        onFinish={(first) => {
          setHeld(at);
          change((p) => answer(p, currentRun(p, pool.map(({ id }) => id)), first));
        }}
        onNext={() => {
          setHeld(null);
          setResumedAt(0);
        }}
        nextLabel={finished ? "Итог подхода" : "Следующая задача"}
        // Серия из трёх, шести, девяти задач — повод обрадоваться. Остальное время лицо спокойное.
        mood={inRow > 0 && inRow % 3 === 0 ? "good_move" : "calm"}
        strip={<RunStrip marks={run.marks} total={RUN_LENGTH} />}
        note={saveProblem ?? (easy ? `Уже ${inRow} подряд. Слишком легко?` : null)}
        offer={easy ? { label: "Сразу на следующий уровень", short: "Уровень выше", onClick: () => { setHeld(null); change((p) => jumpUp(p, level)); } } : null}
      />
    </PageBody>
  );
}

function Result({ progress, run }: { progress: Progress; run: Run }) {
  const change = useLevels((state) => state.change);
  const coachName = useSettings((state) => state.coachName);
  const { level, marks, firstPass } = run;
  const rank = rankOf(level);
  const points = score(marks);
  const award = awardFor(points);
  const promoted = Boolean(firstPass) && stepOf(level) === RANK_LEVELS;
  const next = progress.level;
  const text = !award
    ? `Нужно ${PASS_SCORE} из ${RUN_LENGTH}. В новом подходе сначала будут нерешённые задачи.`
    : promoted
      ? RANKS[rank + 1]
        ? `Пешка дошла до конца и превратилась. Теперь ${RANKS[rank + 1].name.toLowerCase()}!`
        : "Пешка дошла до конца последней вертикали. Выше разрядов нет!"
      : points === RUN_LENGTH
        ? "Уровень пройден без единой ошибки!"
        : `Уровень пройден! Награда растёт с результатом: за 10 из 10 будет ферзь.`;
  const from = stepOf(level);
  return (
    <TrainerLayout
      coach={
        <CoachBubble stage mood={promoted ? "victory" : award ? "champion" : "calm"} name={coachName} text="text-lg/snug max-wide:text-base/snug coach-lg:text-lg/snug">
          <p className="animate-appear">{text}</p>
        </CoachBubble>
      }
      board={
        <Scene progress={progress} rank={rank} from={from} to={promoted ? PROMOTION : firstPass && isPassed(progress, level) ? from + 1 : from}>
          {award && <PieceImage piece={`w${award.piece}`} className="size-36 animate-appear [--from-y:1.5rem] [--i:4] wide:size-48" />}
          <p className="animate-appear text-5xl font-extrabold tabular-nums [--i:6]" data-testid="run-score">{points} из {RUN_LENGTH}</p>
          <p className="animate-appear text-muted [--i:8]">{award ? `Награда: ${award.name.toLowerCase()}` : "С первой попытки"}</p>
          <div className="mt-4 w-full max-w-64 animate-appear [--i:10]"><RunStrip marks={marks} total={RUN_LENGTH} /></div>
        </Scene>
      }
    >
      <div className="cascade cascade-row flex items-stretch gap-2.5 [--after:6] wide:min-h-13 wide:gap-2">
        <Link href="/puzzles" className="btn btn-big flex-1 px-2 wide:px-4">Все уровни</Link>
        <button type="button" className="btn btn-go btn-big flex-[1.7] px-2 wide:text-lg" onClick={() => change((p) => goTo(p, award ? next : level))}>
          {award && next !== level ? "Следующий уровень" : "Новый подход"}
        </button>
      </div>
    </TrainerLayout>
  );
}
