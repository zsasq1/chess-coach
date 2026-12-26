import { BOTS } from "@/lib/bots";
import { useBotGame } from "@/lib/game/store";
import { keepImages } from "../keepImages";
import { portrait } from "./BotFace";

export const keepPortraits = (): void => keepImages(BOTS.map((bot) => portrait(bot)));

/** Готовит раздел «Боты», пока открыто меню: после нажатия он появляется целиком, сразу с лицами. */
export function preloadBots(): void {
  keepPortraits();
  void useBotGame.getState().prepare();
}
