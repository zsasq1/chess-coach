import { Chess, type Color, type Move, type Square } from "chess.js";
import { moveFromUci } from "../chess/notation";
import { other, VALUE } from "../chess/pieces";
import { exchangeGain, gamePhase, material, offersPawn, piecesOf, targetsOf } from "../chess/tactics";
import type { Style } from "../game/styles";

/** Сколько шансов характер готов отдать за любимый ход. Пешка стоит около 0,06, фигура около 0,17. */
export const LIMIT: Record<Style, number> = { normal: 0, attack: 0.09, greedy: 0.12, gambit: 0.06 };

const file = (square: Square): number => square.charCodeAt(0) - 97;
const rank = (square: Square): number => Number(square[1]) - 1;
const distance = (a: Square, b: Square): number => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b)));

/** Насколько фигуры и пешки нацелены на чужого короля. Разница до и после хода не даёт ходить туда-сюда: вернулся — потерял столько же. */
export function siege(chess: Chess, us: Color): number {
  const king = chess.findPiece({ type: "k", color: other(us) })[0];
  const own = chess.findPiece({ type: "k", color: us })[0];
  let sum = 0;
  for (let f = file(king) - 1; f <= file(king) + 1; f++) {
    for (let r = rank(king) - 1; r <= rank(king) + 1; r++) {
      if (f >= 0 && f < 8 && r >= 0 && r < 8) sum += 0.5 * chess.attackers(`${"abcdefgh"[f]}${r + 1}` as Square, us).length;
    }
  }
  // Пешки перед своим королём в штурм не идут.
  const sheltered = Math.abs(file(king) - file(own)) <= 2 && gamePhase(chess) === "middlegame";
  for (const { type, square } of piecesOf(chess, us)) {
    if (type === "p") {
      const forward = us === "w" ? rank(square) - 1 : 6 - rank(square);
      if (!sheltered && Math.abs(file(square) - file(king)) <= 1) sum += 0.25 * forward;
    } else if (type !== "k") sum += 0.2 * (7 - distance(square, king));
  }
  return sum;
}

const isDevelopment = ({ piece, from, color }: Move): boolean => (piece === "n" || piece === "b") && from[1] === (color === "w" ? "1" : "8");
const castles = (move: Move): boolean => move.isKingsideCastle() || move.isQueensideCastle();

/**
 * Насколько ход в духе характера. Прибавка к привлекательности хода: единица делает его примерно втрое вероятнее.
 * temperature — насколько соперник неразборчив на этом уровне.
 */
export function liking(style: Style, fen: string, uci: string, temperature: number): number {
  const move = moveFromUci(fen, uci)!;
  const { after, color, captured, to } = move;
  const before = new Chess(fen);
  const next = new Chess(after);
  if (next.isCheckmate()) return 0;

  if (style === "greedy") {
    // Пешку хватает всегда. Фигура манит чуть сильнее, чем стоит: забирай он их все, стал бы намного сильнее своего уровня.
    if (captured) return captured === "p" ? 3.5 : 0.055 / temperature;
    // Нацелиться на то, что можно забрать следующим ходом, тоже приятно. А развитие подождёт.
    if (targetsOf(next, to).some((p) => p.type !== "k" && exchangeGain(after, p.square, color) > 0)) return 0.7;
    return isDevelopment(move) || castles(move) ? -0.7 : 0;
  }

  if (style === "attack") {
    // Разменянная фигура к королю уже не придёт.
    if (captured && captured !== "p" && exchangeGain(after, to, other(color)) >= VALUE[captured]) return captured === "q" ? -2.5 : -1.5;
    return 1.4 * (siege(next, color) - siege(before, color)) + (move.san.includes("+") ? 0.8 : 0);
  }

  // Гамбитёр: пока идёт дебют и середина игры, пешка дешевле времени.
  if (gamePhase(before) === "endgame") return 0;
  const balance = material(next, color) - material(next, other(color));
  const offer = balance >= -1 && !captured && offersPawn(move) ? 1.6 : 0;
  return offer + (isDevelopment(move) || castles(move) ? 0.7 : 0) + (move.san.includes("+") ? 0.3 : 0);
}
