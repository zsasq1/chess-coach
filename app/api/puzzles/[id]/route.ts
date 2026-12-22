import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { HttpError, readJson, route } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { nextReview } from "@/lib/game/repetition";

const { puzzles } = schema;
type Context = { params: Promise<{ id: string }> };

export const PATCH = route<Context>(async (request, { params }) => {
  const id = z.coerce.number().int().positive().parse((await params).id);
  const { solved } = await readJson(request, z.object({ solved: z.boolean() }));
  const db = await getDb();
  const [puzzle] = await db.select().from(puzzles).where(eq(puzzles.id, id));
  if (!puzzle) throw new HttpError(404, "Такой задачи нет");
  const next = nextReview(puzzle.stage, solved);
  await db
    .update(puzzles)
    .set({
      stage: next.stage,
      dueAt: next.dueAt,
      ...(solved ? { solved: sql`${puzzles.solved} + 1` } : { failed: sql`${puzzles.failed} + 1` }),
    })
    .where(eq(puzzles.id, id));
  return Response.json(next);
});
