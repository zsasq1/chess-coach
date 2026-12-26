import { Chess } from "chess.js";
import { moveFromUci, toUci } from "../chess/notation";
import { appeal, chooseOpponentMove, pickWeakMove, weaknessFor, type ChooseOptions } from "../engine/opponent";
import type { UciEngine } from "../engine/uci";
import { HABITS } from "./habits";
import type { Bot } from "./index";

/**
 * Как часто бот замечает мат в один ход. С рейтинга 1300 всегда.
 * Без этого повадки и характер перевешивали: лишняя пешка нравилась Гоше больше, чем победа.
 */
const seesMate = (rating: number): number => Math.min(1, 0.5 + rating / 2600);

/** Ход бота: любимый, если он есть и обходится недорого, иначе обычный для его силы. */
export async function chooseBotMove(engine: UciEngine, fen: string, bot: Bot, options: ChooseOptions = {}): Promise<string> {
  const chess = new Chess(fen);
  const mate = chess.moves({ verbose: true }).find(({ san }) => san.endsWith("#"));
  if (mate && (options.random ?? Math.random)() < seesMate(bot.rating)) return toUci(mate);
  const habit = HABITS[bot.id];
  const level = habit?.level ?? bot.rating;
  if (habit && chess.moveNumber() <= (habit.until ?? Infinity)) {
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
