import { eq } from "drizzle-orm";
import { z } from "zod";
import { readJson, route } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { LAST_LEVEL, RUN_LENGTH, TEST_LENGTH, type Progress } from "@/lib/game/levels";

const { levelProgress } = schema;

const level = z.number().int().min(0).max(LAST_LEVEL);
const levelKey = z.string().regex(/^\d{1,2}$/);
const puzzleId = z.string().max(20);

const progressSchema: z.ZodType<Progress> = z.object({
  started: z.boolean(),
  level,
  open: level,
  placed: z.number().min(0).max(4000).nullable(),
  best: z.record(levelKey, z.number().int().min(0).max(RUN_LENGTH)),
  solved: z.record(levelKey, z.array(puzzleId).max(200)),
  run: z
    .object({
      level,
      ids: z.array(puzzleId).max(RUN_LENGTH),
      marks: z.array(z.boolean()).max(RUN_LENGTH),
      missed: z.boolean().optional(),
      firstPass: z.boolean().optional(),
    })
    .nullable(),
  test: z.object({ ids: z.array(puzzleId).max(TEST_LENGTH), answers: z.array(z.boolean()).max(TEST_LENGTH) }).nullable(),
  tested: z.array(puzzleId).max(5000),
});

/** Прогресс в «Задачах» одним документом. null — раздел ещё не открывали. */
export const GET = route(async () => {
  const db = await getDb();
  const [row] = await db.select().from(levelProgress).where(eq(levelProgress.id, 1));
  return Response.json(row?.data ?? null);
});

export const PUT = route(async (request) => {
  const data = await readJson(request, progressSchema);
  const db = await getDb();
  const updatedAt = new Date();
  await db
    .insert(levelProgress)
    .values({ id: 1, data, updatedAt })
    .onConflictDoUpdate({ target: levelProgress.id, set: { data, updatedAt } });
  return Response.json({ ok: true });
});
