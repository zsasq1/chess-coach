import type { Chess } from "chess.js";
import type { Color, EndReason } from "../../lib/friends/protocol";

/** Правила партии без сети и базы: часы, рейтинг, окончания. */
export const START_RATING = 800;
const LOWEST_RATING = 100;
/** Задержка сети, которую игроку прощают на каждом ходу. */
export const LAG_MS = 1000;

export const other = (color: Color): Color => (color === "w" ? "b" : "w");
/** Чей ход после стольких полуходов. */
export const turnAt = (ply: number): Color => (ply % 2 ? "b" : "w");
/** Сколько ходов уже сделал этот цвет. */
export const ownMoves = (ply: number, color: Color): number => (color === "w" ? Math.ceil(ply / 2) : Math.floor(ply / 2));

/** Сколько мс списать за ход: spent — по часам игрока, elapsed — по часам сервера. */
export const charge = (elapsed: number, spent: number): number =>
  Math.min(Math.max(spent, elapsed - LAG_MS, 0), Math.max(elapsed, 0));

/** Новый рейтинг по формуле Эло. score — 1, 0.5 или 0, games — сколько игрок уже сыграл на рейтинг. */
export function elo(rating: number, rival: number, score: number, games: number): number {
  const expected = 1 / (1 + 10 ** ((rival - rating) / 400));
  return Math.max(LOWEST_RATING, Math.round(rating + (games < 20 ? 40 : 20) * (score - expected)));
}

/** Партия закончилась на доске? Мат важнее правила 50 ходов. */
export function ending(chess: Chess): EndReason | null {
  if (chess.isCheckmate()) return "mate";
  if (chess.isStalemate()) return "stalemate";
  if (chess.isInsufficientMaterial()) return "material";
  if (chess.isThreefoldRepetition()) return "repetition";
  return chess.isDrawByFiftyMoves() ? "fifty" : null;
}

/** Хватает ли фигур, чтобы поставить мат, когда у соперника вышло время. Правило как на chess.com: одного коня или слона мало. */
export function canMate(chess: Chess, color: Color): boolean {
  let knights = 0;
  let rivals = 0;
  const bishops = new Set<number>();
  for (const [row, squares] of chess.board().entries()) {
    for (const [column, piece] of squares.entries()) {
      if (!piece || piece.type === "k") continue;
      if (piece.color !== color) rivals++;
      else if (piece.type === "n") knights++;
      else if (piece.type === "b") bishops.add((row + column) % 2);
      else return true;
    }
  }
  if (!bishops.size) return knights > 2 || (knights === 2 && rivals > 0);
  // Слоны одного цвета полей сами мат не ставят.
  return bishops.size === 2 || knights > 0;
}
