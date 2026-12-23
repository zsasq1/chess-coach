"use client";

import type { SavedGame } from "@/lib/game/types";
import { LazyBoard } from "../LazyBoard";

/** Свободный анализ с позиции после хода index: можно ходить за обе стороны. Заготовка. */
export function Analysis({ game, index }: { game: SavedGame; index: number }) {
  return <LazyBoard id="analysis" fen={game.moves[index]?.fen ?? game.startFen} orientation={game.playerColor} movable="both" />;
}
