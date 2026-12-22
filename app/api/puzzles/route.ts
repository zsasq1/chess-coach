import { asc, count, lte } from "drizzle-orm";
import { z } from "zod";
import { readJson, route } from "@/lib/api";
import { getDb, schema } from "@/lib/db";

const { puzzles } = schema;
const uci = z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/);

const newPuzzle = z.object({
  gameId: z.string().max(40),
  fen: z.string().max(100),
  solution: z.array(uci).min(1).max(12),
  accepted: z.array(uci).max(6),
  played: z.string().max(12),
  note: z.string().max(500),
});

export const GET = route(async () => {
  const db = await getDb();
  const [due, [total]] = await Promise.all([
    db.select().from(puzzles).where(lte(puzzles.dueAt, new Date())).orderBy(asc(puzzles.dueAt)).limit(30),
    db.select({ n: count() }).from(puzzles),
  ]);
  return Response.json({ due, total: total.n });
});

export const POST = route(async (request) => {
  const puzzle = await readJson(request, newPuzzle);
  const db = await getDb();
  await db.insert(puzzles).values(puzzle).onConflictDoNothing({ target: puzzles.fen });
  return Response.json({ ok: true });
});
