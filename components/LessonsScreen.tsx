"use client";

import type { Color } from "chess.js";
import type { CSSProperties } from "react";
import { LESSONS } from "@/data/lessons";
import { boardNote, type BoardProgress, NO_BOARD } from "@/lib/training/board";
import { NO_THREATS, threatsNote, type ThreatsProgress } from "@/lib/training/threats";
import { useProgress } from "@/lib/training/useProgress";
import { useData } from "@/lib/useData";
import { IntentLink } from "./IntentLink";
import { MiniBoard } from "./MiniBoard";
import { PageBody, Problem } from "./Page";

type Item = { id: string; name: string; short: string; fen: string; side: Color; note: string | null };

/** after: сколько строк каскада стоит выше. */
function Group({ title, items, after = 0 }: { title: string; items: Item[]; after?: number }) {
  return (
    <section className="mb-8" style={{ "--after": after, "--i": after } as CSSProperties}>
      <h2 className="mb-2 animate-appear text-xl font-bold">{title}</h2>
      <ul className="cascade grid gap-x-8 gap-y-1 wide:grid-cols-2">
        {items.map(({ id, name, short, fen, side, note }) => (
          <li key={id}>
            <IntentLink href={`/lessons/${id}`} className="-mx-2 flex items-center gap-4 rounded-lg p-2 hover:bg-raised">
              <MiniBoard fen={fen} orientation={side} className="w-20 shrink-0" />
              <span className="min-w-0">
                <span className="block text-lg font-bold">{name}</span>
                <span className="block text-muted">{short}</span>
                <span className="block text-sm text-go">{note ?? " "}</span>
              </span>
            </IntentLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LessonsScreen() {
  const { data, error, reload } = useData<Record<string, string[]>>("/api/lessons");
  const { progress: threats } = useProgress<ThreatsProgress>("threats", NO_THREATS);
  const { progress: board } = useProgress<BoardProgress>("board", NO_BOARD);
  return (
    <PageBody title="Уроки">
      {error && <Problem text={`Прогресс не загрузился. ${error}`} onRetry={reload} />}
      <Group
        title="Тренажёры"
        items={[
          {
            id: "threats", name: "Что задумал соперник?", short: "Замечать угрозы до своего хода", side: "w",
            fen: "rnb1k1nr/pppp1ppp/8/2b1p3/4P2q/P1N5/1PPP1PPP/R1BQKBNR w KQkq - 1 4", note: threats && threatsNote(threats),
          },
          { id: "board", name: "Тренажёр доски", short: "Быстро находить поля и читать ходы", side: "w", fen: "8/8/5N2/8/8/8/8/8 w - - 0 1", note: board && boardNote(board) },
        ]}
      />
      <Group
        title="Темы"
        after={2}
        items={LESSONS.map(({ id, name, short, example }) => ({
          id, name, short, fen: example.fen, side: example.side, note: data?.[id]?.length ? `Решено: ${data[id].length}` : null,
        }))}
      />
    </PageBody>
  );
}
