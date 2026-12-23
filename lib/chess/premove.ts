import { Chess, type Square } from "chess.js";
import { tryMove, type UciMove } from "./notation";

/**
 * Куда фигура может пойти заранее, пока ходит соперник: туда, куда ей можно будет пойти хотя бы после одного его ответа.
 * Поэтому можно метить на поле, с которого соперник уйдёт, и на свою фигуру, которую он может побить, но нельзя идти сквозь свои.
 */
export function premoveTargets(fen: string, from: string): Square[] {
  const chess = new Chess(fen);
  const targets = new Set<Square>();
  for (const reply of chess.moves({ verbose: true })) {
    for (const { to } of new Chess(reply.after).moves({ square: from as Square, verbose: true })) targets.add(to);
  }
  // Король уйдёт с этого поля, но пока он на нём, и на доске его нельзя «забрать».
  return [...targets].filter((square) => chess.get(square)?.type !== "k");
}

/** Доска после своих ходов подряд, без ответов соперника. Ходит на ней по-прежнему соперник. */
export function lookAhead(fen: string, moves: UciMove[]): string {
  const chess = new Chess(fen);
  for (const { from, to, promotion = "q" } of moves) {
    // Первый ход, если он ждёт подтверждения, возможен по правилам. Остальные переставляем сами.
    if (tryMove(chess, { from, to, promotion })) continue;
    const piece = chess.remove(from);
    if (!piece) break;
    const [file, rank] = to;
    if (piece.type === "k" && from[0] === "e" && (file === "g" || file === "c")) {
      const [corner, beside] = file === "g" ? ["h", "f"] : ["a", "d"];
      const rook = chess.remove(`${corner}${rank}` as Square);
      if (rook) chess.put(rook, `${beside}${rank}` as Square);
    }
    chess.put(piece.type === "p" && (rank === "1" || rank === "8") ? { ...piece, type: "q" } : piece, to);
  }
  return chess.fen();
}
