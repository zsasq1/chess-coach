import { HttpError } from "../errors";

export const DEEPSEEK_URL = "https://api.deepseek.com";
export const DEFAULT_MODEL = "deepseek-flash";
export const DEFAULT_BUDGET = 0.5;

/** Ключ дня для дневного расхода: обе половины локального сервера считают лимит одинаково. */
export const today = (): string => `spent-${new Date().toISOString().slice(0, 10)}`;

export type AiStatus = { status: "ready" | "no_key" | "budget"; spent: number; budget: number };

export const statusOf = (key: string | null, spent: number, budget: number): AiStatus => ({
  status: !key ? "no_key" : spent >= budget ? "budget" : "ready",
  spent,
  budget,
});

export function assertReady({ status }: AiStatus): void {
  if (status === "no_key") throw new HttpError(503, "Не задан ключ DeepSeek", "no_key");
  if (status === "budget") throw new HttpError(429, "Дневной лимит на ИИ исчерпан", "budget");
}
