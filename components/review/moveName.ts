import { moveFromUci, spokenMove } from "@/lib/chess/notation";
import { fenBefore } from "@/lib/game/review";
import type { SavedGame } from "@/lib/game/types";

/** Ход с номером: «7. конь f3», у чёрных «7… конь f6». */
export function moveName(game: SavedGame, index: number): string {
  const fen = fenBefore(game, index);
  const [, turn, , , , number] = fen.split(" ");
  return `${number}${turn === "w" ? "." : "…"} ${spokenMove(moveFromUci(fen, game.moves[index].uci)!)}`;
}
