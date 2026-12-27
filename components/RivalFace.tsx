import { botOf } from "@/lib/bots";
import { other } from "@/lib/chess/pieces";
import type { SavedGame } from "@/lib/game/types";
import { asset } from "@/lib/site";
import { BotFace } from "./bots/BotFace";
import { PersonFace } from "./friends/PersonFace";
import { PieceImage } from "./PieceImage";

/** Портрет соперника во весь отведённый квадрат. Бота могли убрать из списка: тогда вместо лица пешка его цвета. */
export function RivalFace({ game }: { game: Pick<SavedGame, "bot" | "friend" | "playerColor"> }) {
  if (game.friend) return <PersonFace person={game.friend} className="size-full" />;
  if (!game.bot) return <span aria-hidden="true" className="block size-full bg-cover" style={{ backgroundImage: `url(${asset("/coach/calm.webp")})` }} />;
  const bot = botOf(game.bot);
  return bot ? <BotFace bot={bot} className="size-full" /> : <PieceImage piece={`${other(game.playerColor)}P`} />;
}
