"use client";

import Link from "next/link";
import { OUTCOME_LABEL } from "@/lib/game/review";
import { STYLE_WORDS } from "@/lib/game/styles";
import { plural } from "@/lib/chess/pieces";
import type { SavedGame } from "@/lib/game/types";
import { useData } from "@/lib/useData";
import { GamesStats } from "./GamesStats";
import { Loading, PageBody, Problem } from "./Page";

type Row = Omit<SavedGame, "moves" | "chat" | "startFen" | "summary"> & { plies: number; updatedAt: string };

const day = new Intl.DateTimeFormat("ru", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const TONE = { win: "text-go", loss: "text-alarm", draw: "text-brass" } as const;

export function GamesScreen() {
  const { data, error, reload } = useData<Row[]>("/api/games");
  // Продолжить можно только последнюю незаконченную партию.
  const active = data?.find((game) => !game.outcome)?.id;
  const list = data?.filter((game) => game.outcome || game.id === active);
  return (
    <PageBody title="Партии">
      {error ? (
        <Problem text={error} onRetry={reload} />
      ) : !list ? (
        <Loading />
      ) : list.length === 0 ? (
        <div className="cascade">
          <p className="mb-5 text-lg">Сыгранные партии с разбором появятся здесь.</p>
          <Link href="/" className="btn btn-go">Сыграть первую партию</Link>
        </div>
      ) : (
        <>
          <GamesStats games={data!} />
          <ul className="cascade divide-y divide-line [--after:1]">
            {list.map((game) => {
              const moves = Math.ceil(game.plies / 2);
              return (
                <li key={game.id}>
                  <Link
                    href={game.outcome ? `/review?id=${game.id}` : "/"}
                    className="-mx-2 grid grid-cols-[1fr_auto] items-center gap-x-4 rounded-lg px-2 py-3 hover:bg-raised"
                  >
                    <span className="min-w-0">
                      <span className={`font-bold ${game.outcome ? TONE[game.outcome] : "text-ink"}`}>
                        {game.outcome ? OUTCOME_LABEL[game.outcome] : "Партия не закончена"}
                      </span>
                      <span className="block truncate">{game.opening ?? "Без названия дебюта"}</span>
                      <span className="block text-sm text-muted">
                        {day.format(new Date(game.updatedAt))}, {game.playerColor === "w" ? "белыми" : "чёрными"} против уровня {game.level}
                        {game.style && game.style !== "normal" && ` (${STYLE_WORDS[game.style].label.toLowerCase()})`},{" "}
                        {moves} {plural(moves, "ход", "хода", "ходов")}
                      </span>
                    </span>
                    <span className="text-right">
                      {game.outcome ? (
                        game.accuracy !== null && (
                          <>
                            <span className="block text-2xl font-extrabold tabular-nums">{Math.round(game.accuracy)}%</span>
                            <span className="text-sm text-muted">точность</span>
                          </>
                        )
                      ) : (
                        <span className="btn btn-go">Продолжить</span>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </PageBody>
  );
}
