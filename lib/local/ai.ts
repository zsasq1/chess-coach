import OpenAI from "openai";
import { aiError, DEEPSEEK_URL, DEFAULT_MODEL, streamChat, usageCost, writeMove, writeReview, type Ai } from "../coach/ai";
import type { TurnFacts } from "../coach/facts";
import type { ChatRequest, ReviewRequest } from "../coach/schema";
import { today } from "../coach/status";
import { read, write } from "./store";

/** Всё, что тянет openai, грузится отдельным куском только при живом тренере. */
const connect = (apiKey: string): OpenAI =>
  // Ключ вводит сам владелец, и он не покидает его браузер, кроме запросов в DeepSeek.
  new OpenAI({ apiKey, baseURL: DEEPSEEK_URL, maxRetries: 1, dangerouslyAllowBrowser: true });

async function getAi(apiKey: string): Promise<Ai> {
  return {
    client: connect(apiKey),
    model: DEFAULT_MODEL,
    async record(usage) {
      if (usage) await write("values", ((await read<number>("values", today())) ?? 0) + usageCost(DEFAULT_MODEL, usage), today());
    },
  };
}

/** Сразу проверяем ключ, чтобы опечатка не всплыла посреди партии. */
export async function verifyKey(value: string, signal?: AbortSignal): Promise<void> {
  await connect(value).models.list({ signal, timeout: 15_000 }).catch((error: unknown) => {
    throw aiError(error);
  });
}

export async function move(apiKey: string, json: { facts: TurnFacts; fens: string[]; recent: string[] }, signal?: AbortSignal) {
  return writeMove(await getAi(apiKey), json, signal);
}

export async function review(apiKey: string, json: ReviewRequest, signal?: AbortSignal) {
  return writeReview(await getAi(apiKey), json, signal);
}

export async function chat(apiKey: string, json: ChatRequest, signal?: AbortSignal) {
  return streamChat(await getAi(apiKey), json, signal);
}
