import { Chess, type Move, type Square } from "chess.js";
import { PIECE } from "./pieces";

export type UciMove = { from: Square; to: Square; promotion?: string };

export function parseUci(uci: string): UciMove {
  return {
    from: uci.slice(0, 2) as Square,
    to: uci.slice(2, 4) as Square,
    promotion: uci.length > 4 ? uci[4] : undefined,
  };
}

export const toUci = (move: { from: string; to: string; promotion?: string }): string =>
  move.from + move.to + (move.promotion ?? "");

export function tryMove(chess: Chess, move: string | UciMove): Move | null {
  try {
    return chess.move(typeof move === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move) ? parseUci(move) : move);
  } catch {
    return null;
  }
}

/** Ход словами: «конь f3», «слон бьёт на f7», «короткая рокировка». */
export function spokenMove(move: Move): string {
  if (move.isKingsideCastle()) return "короткая рокировка";
  if (move.isQueensideCastle()) return "длинная рокировка";
  const name = PIECE[move.piece].nom;
  let text = move.captured ? `${name} бьёт на ${move.to}` : `${name} ${move.to}`;
  if (move.promotion) text += ` с превращением в ${PIECE[move.promotion].acc}`;
  return text;
}

export function moveFromUci(fen: string, uci: string): Move | null {
  return tryMove(new Chess(fen), uci);
}

export function lineToMoves(fen: string, line: string[], limit = line.length): Move[] {
  const chess = new Chess(fen);
  const moves: Move[] = [];
  for (const uci of line.slice(0, limit)) {
    const move = tryMove(chess, uci);
    if (!move) break;
    moves.push(move);
  }
  return moves;
}

/** Позиция без счётчиков ходов: одинаковая для разных порядков ходов. */
export const positionKey = (fen: string): string => fen.split(" ").slice(0, 4).join(" ");
