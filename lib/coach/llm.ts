import "server-only";
import { eq, sql } from "drizzle-orm";
import OpenAI from "openai";
import { getDb, schema } from "../db";
import { env } from "../env";
import { assertReady, DEEPSEEK_URL, statusOf, usageCost, type Ai, type AiStatus, type Usage } from "./ai";

const today = (): string => new Date().toISOString().slice(0, 10);

async function spentToday(): Promise<number> {
  const db = await getDb();
  const [row] = await db.select().from(schema.llmUsage).where(eq(schema.llmUsage.day, today()));
  return row?.cost ?? 0;
}

async function record(usage: Usage | null | undefined): Promise<void> {
  if (!usage) return;
  const cost = usageCost(env.model, usage);
  const db = await getDb();
  await db
    .insert(schema.llmUsage)
    .values({ day: today(), cost, calls: 1 })
    .onConflictDoUpdate({
      target: schema.llmUsage.day,
      set: { cost: sql`${schema.llmUsage.cost} + ${cost}`, calls: sql`${schema.llmUsage.calls} + 1` },
    });
}

export const aiStatus = async (): Promise<AiStatus> => statusOf(env.deepseekKey, await spentToday(), env.dailyBudget);

/** Клиент DeepSeek или понятная ошибка, после которой браузер перейдёт на готовые фразы. */
export async function getAi(): Promise<Ai> {
  assertReady(await aiStatus());
  const client = new OpenAI({
    apiKey: env.deepseekKey!,
    baseURL: process.env.DEEPSEEK_BASE_URL || DEEPSEEK_URL,
    maxRetries: 1,
  });
  return { client, model: env.model, record };
}
