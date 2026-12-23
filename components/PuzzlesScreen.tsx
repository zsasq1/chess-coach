"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useViewTop } from "@/lib/view";
import { Ladder } from "./levels/Ladder";
import { LevelRun } from "./levels/LevelRun";
import { LevelTest } from "./levels/LevelTest";
import { Mistakes } from "./levels/Mistakes";
import { useLevels } from "./levels/store";
import { Loading, PageBody, Problem } from "./Page";
import { preloadBoard } from "./preloadBoard";

/** Экраны раздела различаются адресом: работает жест «назад», и после перезагрузки остаёшься там же. */
export function PuzzlesScreen() {
  const view = useSearchParams().get("view");
  const { progress, problem, load } = useLevels();
  useViewTop(view);
  useEffect(() => {
    void load();
    void preloadBoard();
  }, [load]);

  if (view === "mistakes") return <Mistakes />;
  if (!progress) {
    return (
      <PageBody title="Задачи">
        {problem ? <Problem text={`Прогресс не загрузился. ${problem}`} onRetry={() => void load()} /> : <Loading />}
      </PageBody>
    );
  }
  if (view === "test") return <LevelTest progress={progress} />;
  if (view === "level" && progress.started) return <LevelRun progress={progress} />;
  return <PageBody title="Задачи"><Ladder progress={progress} /></PageBody>;
}
