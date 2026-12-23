"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { loadPlacement, type LevelPuzzle } from "@/data/puzzles";
import { answerTest, isTestDone, pickTest, placedLevel, RANKS, rankOf, score, goTo, stepOf, TEST_LENGTH, type Progress } from "@/lib/game/levels";
import { useSettings } from "@/lib/game/settings";
import { CoachBubble } from "../CoachBubble";
import { Loading, PageBody, Problem } from "../Page";
import { PuzzleBoard, puzzleTask } from "../PuzzleBoard";
import { TrainerLayout } from "../TrainerLayout";
import { RunStrip } from "./RunStrip";
import { Scene } from "./Scene";
import { rangeName } from "./Square";
import { useLevels } from "./store";
import { useFile } from "./useFile";

/** Подбор уровня: восемь задач, каждая следующая подстраивается под ответы. */
export function LevelTest({ progress }: { progress: Progress }) {
  const { change, saveProblem } = useLevels();
  const { data: pool, failed } = useFile(loadPlacement, undefined);
  // Решённая задача, пока ученик не нажал «Дальше».
  const [held, setHeld] = useState<LevelPuzzle | null>(null);
  const answers = progress.test?.answers ?? [];
  const done = isTestDone(progress.test);

  const page = { title: "Подбор уровня", back: { href: "/puzzles", label: "Все уровни" } };
  if (done && !held) return <PageBody {...page} fit><Placed progress={progress} answers={answers} /></PageBody>;
  if (failed) return <PageBody {...page}><Problem text="Задачи не загрузились. Проверь интернет." onRetry={() => location.reload()} /></PageBody>;
  if (!pool) return <PageBody {...page}><Loading /></PageBody>;

  const puzzle = held ?? pickTest(pool, progress);
  const number = answers.length + (held ? 0 : 1);
  return (
    <PageBody {...page} aside={<span className="text-muted">{number} из {TEST_LENGTH}</span>} fit>
      <PuzzleBoard
        exam
        task={puzzleTask(puzzle, number === 1 ? "Найди лучший ход. Попытка одна. Не видишь ход — жми «Не знаю», это нормально." : "Найди лучший ход.")}
        onFinish={(right) => {
          setHeld(puzzle);
          change((p) => answerTest(p, puzzle.id, right));
        }}
        onNext={() => setHeld(null)}
        nextLabel={done ? "Узнать уровень" : "Дальше"}
        strip={<RunStrip marks={answers} total={TEST_LENGTH} label={`Сделано ${answers.length} из ${TEST_LENGTH}`} />}
        note={saveProblem}
      />
    </PageBody>
  );
}

function Placed({ progress, answers }: { progress: Progress; answers: boolean[] }) {
  const router = useRouter();
  const change = useLevels((state) => state.change);
  const coachName = useSettings((state) => state.coachName);
  const level = placedLevel(answers);
  const rank = rankOf(level);
  return (
    <TrainerLayout
      coach={
        <CoachBubble stage mood={rank > 0 ? "victory" : "calm"} name={coachName}>
          <p className="animate-appear leading-snug tall:text-lg tall:leading-snug wide:text-lg">Начнём отсюда.{level > 0 && " Всё, что ниже, тоже открыто."} Станет легко — предложу подняться выше.</p>
        </CoachBubble>
      }
      board={
        <Scene progress={progress} rank={rank} from={0} to={stepOf(level)}>
          <h2 className="animate-appear text-3xl font-extrabold [--i:4]">{RANKS[rank].name}</h2>
          <p className="animate-appear text-xl [--i:6]">Уровень {stepOf(level)}</p>
          <p className="animate-appear text-muted [--i:8]">Рейтинг задач {rangeName(level)}</p>
          <p className="mt-4 animate-appear text-muted [--i:10]">Решено {score(answers)} из {TEST_LENGTH}</p>
        </Scene>
      }
    >
      <div className="flex items-stretch gap-2.5 wide:min-h-13 wide:gap-2">
        <Link href="/puzzles" className="btn btn-big flex-1 px-2 wide:px-4">Все уровни</Link>
        <button
          type="button"
          className="btn btn-go btn-big flex-[1.4] wide:text-lg"
          onClick={() => {
            change((p) => goTo({ ...p, test: null }, level));
            router.push("/puzzles?view=level");
          }}
        >
          Решать
        </button>
      </div>
    </TrainerLayout>
  );
}
