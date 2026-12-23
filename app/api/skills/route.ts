import { eq } from "drizzle-orm";
import { z } from "zod";
import { readJson, route } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { addPoints, type SkillProgress } from "@/lib/game/skills";

const { skillProgress } = schema;
const claim = z.object({
  gameId: z.string().max(40),
  points: z.record(z.string().max(40), z.number().int().min(0).max(600)),
});

async function load(): Promise<SkillProgress | null> {
  const db = await getDb();
  const [row] = await db.select().from(skillProgress).where(eq(skillProgress.id, 1));
  return row?.data ?? null;
}

/** Очки навыков за все партии. */
export const GET = route(async () => Response.json(addPoints(await load())));

/** Засчитывает партию. Повторный запрос за ту же партию ничего не меняет. */
export const POST = route(async (request) => {
  const data = addPoints(await load(), await readJson(request, claim));
  const db = await getDb();
  await db.insert(skillProgress).values({ id: 1, data }).onConflictDoUpdate({ target: skillProgress.id, set: { data } });
  return Response.json(data);
});
