import OpenAI from "openai";
import { HttpError } from "../errors";
import { ANALYSE_TOOL, CHAT_SYSTEM, chatPrompt, MOVE_SYSTEM, movePrompt, REVIEW_SYSTEM, reviewPrompt } from "./prompt";
import type { TurnFacts } from "./facts";
import { reviewSummary, type ChatEvent, type ChatRequest, type ReviewRequest, type ReviewSummary } from "./schema";
import { validateComment } from "./validate";

/** Разговор с DeepSeek. Работает и на сервере, и прямо в браузере. */
export type Ai = {
  client: OpenAI;
  model: string;
  record(usage: Usage | null | undefined): Promise<void>;
};

export const DEEPSEEK_URL = "https://api.deepseek.com";
export const DEFAULT_MODEL = "deepseek-flash";
export const DEFAULT_BUDGET = 0.5;

/** Доллары за миллион токенов по «пиковому» тарифу, чтобы не занизить расход. */
const PRICES: Record<string, { hit: number; miss: number; output: number }> = {
  "deepseek-flash": { hit: 0.006, miss: 0.3, output: 1.2 },
  "deepseek-v4-pro": { hit: 0.044, miss: 1.32, output: 3.96 },
};

export type Usage = OpenAI.CompletionUsage & { prompt_cache_hit_tokens?: number };

export function usageCost(model: string, usage: Usage): number {
  const price = PRICES[model] ?? PRICES["deepseek-v4-pro"];
  const hit = usage.prompt_cache_hit_tokens ?? 0;
  const miss = Math.max(0, usage.prompt_tokens - hit);
  return (hit * price.hit + miss * price.miss + usage.completion_tokens * price.output) / 1_000_000;
}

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

/** Параметр DeepSeek, которого нет в типах OpenAI. */
const thinking = (enabled: boolean): object => ({ thinking: { type: enabled ? "enabled" : "disabled" } });

export function aiError(error: unknown): unknown {
  if (error instanceof OpenAI.APIError) {
    console.error("DeepSeek:", error.status, error.message);
    if (error.status === 401) return new HttpError(503, "Ключ DeepSeek не подходит", "no_key");
    if (error.status === 402) return new HttpError(503, "На счёте DeepSeek закончились деньги", "no_money");
    return new HttpError(502, "DeepSeek сейчас не отвечает", "unavailable");
  }
  return error;
}

/** Короткая реплика тренера о ходе. { text: null } — ответ не прошёл проверку, нужен шаблон. */
export async function writeMove(
  ai: Ai,
  { facts, fens, recent }: { facts: TurnFacts; fens: string[]; recent: string[] },
  signal?: AbortSignal,
): Promise<{ text: string | null; reason?: string }> {
  // Поле лучшего хода можно назвать, только если оно уже есть в объяснении ошибки или туда пошёл тренер.
  const known = [facts.player?.move, ...(facts.player?.notes ?? []), facts.coach?.move].join(" ");
  let complaint: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const completion = await ai.client.chat.completions.create(
        {
          model: ai.model,
          messages: [
            { role: "system", content: MOVE_SYSTEM },
            { role: "user", content: movePrompt(facts, recent, complaint) },
          ],
          response_format: { type: "json_object" },
          max_tokens: 400,
          ...thinking(false),
        },
        { signal, timeout: 9_000 },
      );
      await ai.record(completion.usage);
      let text = "";
      try {
        text = String((JSON.parse(completion.choices[0]?.message.content ?? "") as { text?: unknown }).text ?? "");
      } catch {
        // DeepSeek иногда возвращает пустую строку вместо JSON.
      }
      const verdict = validateComment(text, { fens, secret: facts.secret, known });
      if (verdict.ok) return { text: verdict.text };
      complaint = verdict.reason;
    } catch (error) {
      throw aiError(error);
    }
  }
  return { text: null, reason: complaint };
}

/** Итог партии. { summary: null } — ответ не прошёл проверку, браузер покажет свой вывод. */
export async function writeReview(ai: Ai, input: ReviewRequest, signal?: AbortSignal): Promise<{ summary: ReviewSummary | null }> {
  try {
    const completion = await ai.client.chat.completions.create(
      {
        model: ai.model,
        messages: [
          { role: "system", content: REVIEW_SYSTEM },
          { role: "user", content: reviewPrompt(input) },
        ],
        response_format: { type: "json_object" },
        reasoning_effort: "low",
        max_tokens: 6000,
        ...thinking(true),
      },
      { signal, timeout: 60_000 },
    );
    await ai.record(completion.usage);
    let value: unknown = null;
    try {
      value = JSON.parse(completion.choices[0]?.message.content ?? "");
    } catch {
      // Пустой или оборванный ответ обрабатываем как неудачную проверку.
    }
    const parsed = reviewSummary.safeParse(value);
    if (!parsed.success) return { summary: null };
    const checked = Object.entries(parsed.data).map(
      ([key, text]) => [key, validateComment(text, { fens: input.fens, maxLength: 600 })] as const,
    );
    if (checked.some(([, verdict]) => !verdict.ok)) return { summary: null };
    return { summary: Object.fromEntries(checked.map(([key, v]) => [key, v.ok ? v.text : ""])) as ReviewSummary };
  } catch (error) {
    throw aiError(error);
  }
}

const MAX_STEPS = 3;

/** Ответ на вопрос ученика по строкам. Ходы проверяет браузер, поэтому запрос может прийти в несколько шагов. */
export async function streamChat(ai: Ai, { question, context, steps }: ChatRequest, signal?: AbortSignal): Promise<Response> {
  const messages: OpenAI.ChatCompletionMessageParam[] = [
    { role: "system", content: CHAT_SYSTEM },
    { role: "user", content: chatPrompt({ question, context }) },
  ];
  for (const step of steps) {
    messages.push({
      role: "assistant",
      content: step.content,
      reasoning_content: step.reasoning,
      tool_calls: step.calls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: ANALYSE_TOOL.function.name, arguments: call.args },
      })),
    } as OpenAI.ChatCompletionAssistantMessageParam);
    for (const call of step.calls) messages.push({ role: "tool", tool_call_id: call.id, content: call.result });
  }

  const stream = await ai.client.chat.completions
    .create(
      {
        model: ai.model,
        messages,
        tools: [ANALYSE_TOOL],
        tool_choice: steps.length >= MAX_STEPS ? "none" : "auto",
        reasoning_effort: "low",
        max_tokens: 4000,
        stream: true,
        stream_options: { include_usage: true },
        ...thinking(true),
      },
      { signal, timeout: 60_000 },
    )
    .catch((error: unknown) => {
      throw aiError(error);
    });

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      let reasoning = "";
      let content = "";
      const calls: { id: string; args: string }[] = [];
      try {
        for await (const chunk of stream) {
          if (chunk.usage) await ai.record(chunk.usage);
          const delta = chunk.choices[0]?.delta as
            | (OpenAI.ChatCompletionChunk.Choice.Delta & { reasoning_content?: string | null })
            | undefined;
          if (!delta) continue;
          reasoning += delta.reasoning_content ?? "";
          if (delta.content) {
            content += delta.content;
            send({ type: "text", delta: delta.content });
          }
          for (const part of delta.tool_calls ?? []) {
            const call = (calls[part.index] ??= { id: "", args: "" });
            call.id += part.id ?? "";
            call.args += part.function?.arguments ?? "";
          }
        }
        const ready = calls.filter((call) => call?.id);
        if (ready.length) send({ type: "analyse", reasoning, content, calls: ready.slice(0, 4) });
        else send({ type: "done" });
      } catch (error) {
        const known = aiError(error);
        send({ type: "error", message: known instanceof HttpError ? known.message : "Ответ оборвался" });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
