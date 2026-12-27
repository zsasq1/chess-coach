import { api } from "../client";
import type { SavedGame } from "./types";

/** Сохраняет партию вместе с отчётом. Только поля самой партии: служебные, которые добавил сервер, назад не идут. */
export function saveGame({ id, playerColor, level, style, bot, friend, startFen, moves, chat, outcome, reason, opening, accuracy, summary, updatedAt }: SavedGame): Promise<unknown> {
  return api(`/api/games/${id}`, {
    method: "PUT",
    // Итога от ИИ ещё нет — молчим о нём, чтобы не стереть сохранённый.
    json: { playerColor, level, style, bot, startFen, moves, chat, outcome, reason, opening, accuracy, ...(friend && { friend, updatedAt }), ...(summary && { summary }) },
  });
}
