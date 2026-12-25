import "server-only";
import { eq } from "drizzle-orm";
import type { z } from "zod";
import { readJson, route } from "../api";
import { getDb, schema } from "../db";

const { trainingProgress } = schema;

/** Прогресс тренажёра одним документом. Пустой — в него ещё не заходили. */
export function trainingRoute<T extends object>(id: string, shape: z.ZodType<T>) {
  return {
    GET: route(async () => {
      const db = await getDb();
      const [row] = await db.select().from(trainingProgress).where(eq(trainingProgress.id, id));
      return Response.json(row?.data ?? {});
    }),
    PUT: route(async (request) => {
      const data = await readJson(request, shape);
      const db = await getDb();
      await db.insert(trainingProgress).values({ id, data }).onConflictDoUpdate({ target: trainingProgress.id, set: { data } });
      return Response.json({ ok: true });
    }),
  };
}
