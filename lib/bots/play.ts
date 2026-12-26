import { Chess } from "chess.js";
import { moveFromUci } from "../chess/notation";
import { appeal, chooseOpponentMove, isBareKing, pickWeakMove, spotMate, weaknessFor, type ChooseOptions } from "../engine/opponent";
import type { UciEngine } from "../engine/uci";
import { HABITS } from "./habits";
import type { Bot } from "./index";

/** Ход бота: любимый, если он есть и обходится недорого, иначе обычный для его силы. */
export async function chooseBotMove(engine: UciEngine, fen: string, bot: Bot, options: ChooseOptions = {}): Promise<string> {
  const chess = new Chess(fen);
  const habit = HABITS[bot.id];
  const level = habit?.level ?? bot.rating;
  // Мат ищем до повадок: они его перевешивали, и лишняя пешка нравилась Гоше больше, чем победа.
  const mate = habit && spotMate(chess, bot.rating, options.random ?? Math.random);
  if (mate) return mate;
  if (habit && !isBareKing(chess) && chess.moveNumber() <= (habit.until ?? Infinity)) {
    const weakness = weaknessFor(level);
    const { lines } = await engine.analyse(fen, { multiPv: 40, depth: weakness.depth, movetime: 600, signal: options.signal });
    const best = Math.max(...lines.map(appeal));
    const taste = habit.taste(chess);
    const joys = new Map<string, number>();
    for (const line of lines) {
      const joy = taste(moveFromUci(fen, line.pv[0])!, best - appeal(line));
      if (joy !== null) joys.set(line.pv[0], joy);
    }
    const loved = lines.filter(({ pv }) => joys.has(pv[0]));
    // Среди немногих любимых ходов лучший не проглядывают.
    const oversight = loved.length < lines.length ? 0 : weakness.oversight;
    if (loved.length) return pickWeakMove(loved, { ...weakness, oversight }, options.random, (uci) => joys.get(uci)!);
  }
  return chooseOpponentMove(engine, fen, level, { ...options, style: bot.style });
}
