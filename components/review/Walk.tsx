"use client";

import { parseUci } from "@/lib/chess/notation";
import { stepOf, type Report } from "@/lib/game/report";
import type { SavedGame } from "@/lib/game/types";
import { LazyBoard } from "../LazyBoard";

/** Разбор по ходам. Заготовка. */
export function Walk({
  game, report, index, onIndex, onSkills, onDone,
}: {
  game: SavedGame;
  report: Report;
  /** −1 — начальная позиция. */
  index: number;
  onIndex: (index: number) => void;
  onSkills: (focus: string | null) => void;
  /** Разбор закончен: вернуться к отчёту. */
  onDone: () => void;
}) {
  const step = stepOf(game, report, index);
  const move = game.moves[index];
  const next = report.keys.find((key) => key > index);
  return (
    <div className="mx-auto max-w-xl">
      <p className="p-4">{step.title} {step.score}. {step.text}</p>
      <LazyBoard id="review" fen={move?.fen ?? game.startFen} orientation={game.playerColor} movable={null} lastMove={move ? { ...parseUci(move.uci), cls: move.cls } : null} badge={move?.cls ? { square: move.uci.slice(2, 4), cls: move.cls } : null} />
      <button type="button" className="btn" onClick={() => onSkills(step.skill)}>Навыки</button>
      <button type="button" className="btn btn-go" onClick={() => (next === undefined ? onDone() : onIndex(next))}>Далее</button>
    </div>
  );
}
