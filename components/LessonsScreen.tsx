"use client";

import { LESSONS } from "@/data/lessons";
import { useData } from "@/lib/useData";
import { IntentLink } from "./IntentLink";
import { MiniBoard } from "./MiniBoard";
import { PageBody, Problem } from "./Page";

export function LessonsScreen() {
  const { data, error, reload } = useData<Record<string, string[]>>("/api/lessons");
  return (
    <PageBody title="Уроки">
      {error && <Problem text={`Прогресс не загрузился. ${error}`} onRetry={reload} />}
      <ul className="cascade grid gap-x-8 gap-y-1 wide:grid-cols-2">
        {LESSONS.map((lesson) => {
          const solved = data?.[lesson.id]?.length ?? 0;
          return (
            <li key={lesson.id}>
              <IntentLink href={`/lessons/${lesson.id}`} className="-mx-2 flex items-center gap-4 rounded-lg p-2 hover:bg-raised">
                <MiniBoard fen={lesson.example.fen} orientation={lesson.example.side} className="w-20 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-lg font-bold">{lesson.name}</span>
                  <span className="block text-muted">{lesson.short}</span>
                  <span className="block text-sm text-go">{solved > 0 ? `Решено: ${solved}` : " "}</span>
                </span>
              </IntentLink>
            </li>
          );
        })}
      </ul>
    </PageBody>
  );
}
