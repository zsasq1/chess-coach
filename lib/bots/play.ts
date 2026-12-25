import { chooseOpponentMove, type ChooseOptions } from "../engine/opponent";
import type { UciEngine } from "../engine/uci";
import type { Bot } from "./index";

/** Ход бота. */
export const chooseBotMove = (engine: UciEngine, fen: string, bot: Bot, options: ChooseOptions = {}): Promise<string> =>
  chooseOpponentMove(engine, fen, bot.rating, { ...options, style: bot.style });
