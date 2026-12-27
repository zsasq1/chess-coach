import { api } from "../client";
import type { SavedGame } from "./types";

/**
 * Записи одной партии идут строго по очереди: старая, застрявшая в пути, не ляжет поверх новой.
 * Пишут её трое: сама партия, досчёт оценок и отчёт.
 */
const queues = new Map<string, Promise<unknown>>();
export function inTurn<T>(id: string, write: () => Promise<T>): Promise<T> {
  const done = written(id).then(write);
  const rest: Promise<unknown> = done.catch(() => undefined).then(() => queues.get(id) === rest && queues.delete(id));
  queues.set(id, rest);
  return done;
}

/** Всё, что о партии уже решили сохранить, сохранено или не получилось. */
export const written = (id: string): Promise<unknown> => queues.get(id) ?? Promise.resolve();

/** Сохраняет партию целиком. Только поля самой партии: служебные, которые добавил сервер, назад не идут. */
export function saveGame({ id, playerColor, level, style, bot, friend, startFen, moves, chat, outcome, reason, opening, accuracy, summary, updatedAt }: SavedGame): Promise<unknown> {
  return inTurn(id, () => api(`/api/games/${id}`, {
    method: "PUT",
    // Итога от ИИ ещё нет — молчим о нём, чтобы не стереть сохранённый.
    json: { playerColor, level, style, bot, startFen, moves, chat, outcome, reason, opening, accuracy, ...(friend && { friend, updatedAt }), ...(summary && { summary }) },
  }));
}

/** Дополняет сохранённую партию, а остальное не трогает: разговор с тренером за это время мог продолжиться. */
export const updateGame = (id: string, json: Partial<Pick<SavedGame, "moves" | "accuracy" | "summary">>): Promise<unknown> =>
  inTurn(id, () => api(`/api/games/${id}`, { method: "PATCH", json }));
