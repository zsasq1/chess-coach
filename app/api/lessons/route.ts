import { asc, sql } from "drizzle-orm";
import { z } from "zod";
import { readJson, route } from "@/lib/api";
import { getDb, schema } from "@/lib/db";

const { lessonProgress } = schema;

/** Решённые задачи по темам, недавние в конце: { fork: ["00abc", …] }. */
export const GET = route(async () => {
  const db = await getDb();
  const rows = await db.select().from(lessonProgress).orderBy(asc(lessonProgress.updatedAt));
  const solved: Record<string, string[]> = {};
  for (const row of rows) if (row.solved) (solved[row.theme] ??= []).push(row.puzzleId);
  return Response.json(solved);
});

export const POST = route(async (request) => {
  const data = await readJson(
    request,
    z.object({ theme: z.string().max(40), puzzleId: z.string().max(20), solved: z.boolean() }),
  );
  const db = await getDb();
  await db
    .insert(lessonProgress)
    .values(data)
    .onConflictDoUpdate({
      target: [lessonProgress.theme, lessonProgress.puzzleId],
      set: {
        solved: sql`${lessonProgress.solved} or excluded.solved`,
        attempts: sql`${lessonProgress.attempts} + 1`,
        updatedAt: new Date(),
      },
    });
  return Response.json({ ok: true });
});
