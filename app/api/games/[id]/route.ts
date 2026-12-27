import { eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { HttpError, readJson, route } from "@/lib/api";
import { MOODS } from "@/lib/coach/emotions";
import { reviewSummary } from "@/lib/coach/schema";
import { getDb, schema } from "@/lib/db";
import { CLASS_LABEL, type MoveClass } from "@/lib/engine/classify";
import { STYLES } from "@/lib/game/styles";
import { sameMoves } from "@/lib/game/types";

const { games } = schema;
type Context = { params: Promise<{ id: string }> };

const id = z.string().regex(/^[A-Za-z0-9-]{8,40}$/);
const arrow = z.object({ from: z.string().max(2), to: z.string().max(2), kind: z.enum(["threat", "idea", "hint"]) });
const gameSchema = z.object({
  playerColor: z.enum(["w", "b"]),
  level: z.number().int().min(0).max(4000),
  /** Вкладка со старой версией сайта о характере не знает: сохранённый остаётся прежним. */
  style: z.enum(STYLES).optional(),
  bot: z.string().regex(/^[a-z]{2,20}$/).nullish(),
  friend: z
    .object({
      id: z.string().min(1).max(64),
      name: z.string().min(1).max(40),
      myRating: z.number().int().min(0).max(4000).optional(),
      time: z.object({ base: z.number(), inc: z.number() }).optional(),
    })
    .nullish(),
  startFen: z.string().max(100),
  moves: z
    .array(
      z.object({
        uci: z.string().max(5),
        san: z.string().max(12),
        by: z.enum(["player", "coach"]),
        fen: z.string().max(100),
        white: z.number(),
        score: z.string().max(10),
        cls: z.any().optional(),
        loss: z.number().optional(),
        best: z.string().max(5).optional(),
        notes: z.array(z.string().max(400)).max(12).optional(),
        first: z.object({ cls: z.any(), loss: z.number(), white: z.number() }).optional(),
        helped: z.literal(true).optional(),
        undecided: z.boolean().optional(),
        hard: z.boolean().optional(),
        arrows: z.array(arrow).max(4).optional(),
      }),
    )
    .max(600),
  chat: z
    .array(
      z.object({
        id: z.string().max(40),
        from: z.enum(["coach", "player"]),
        text: z.string().max(4000),
        mood: z.enum(MOODS).optional(),
        cls: z.enum(Object.keys(CLASS_LABEL) as MoveClass[]).optional(),
        arrows: z.array(arrow).max(4).optional(),
        at: z.number().int().optional(),
        answers: z.string().max(40).optional(),
        unsure: z.boolean().optional(),
      }),
    )
    .max(80),
  outcome: z.enum(["win", "loss", "draw"]).nullable(),
  reason: z.string().max(200).nullable(),
  opening: z.string().max(80).nullable(),
  accuracy: z.number().nullable(),
  /** Не передан — сохранённый итог остаётся прежним. */
  summary: reviewSummary.optional(),
  /** Когда закончилась партия с другом: сюда она попадает позже, иногда через несколько дней. */
  updatedAt: z.iso.datetime().optional(),
});

export const GET = route<Context>(async (_request, { params }) => {
  const db = await getDb();
  const [game] = await db.select().from(games).where(eq(games.id, id.parse((await params).id)));
  if (!game) throw new HttpError(404, "Такой партии нет");
  return Response.json(game);
});

export const PUT = route<Context>(async (request, { params }) => {
  const gameId = id.parse((await params).id);
  const { updatedAt: played, ...data } = await readJson(request, gameSchema);
  const db = await getDb();
  const updatedAt = data.friend && played ? new Date(played) : new Date();
  await db
    .insert(games)
    .values({ id: gameId, ...data, updatedAt })
    .onConflictDoUpdate({
      target: games.id,
      // В другой вкладке партию уже закончили: поражение не должно снова стать начатой партией.
      setWhere: data.outcome ? undefined : isNull(games.outcome),
      // Отчёт дополняет законченную партию, но дату игры не меняет.
      set: { ...data, updatedAt: sql`case when ${games.outcome} is null then ${updatedAt.toISOString()}::timestamptz else ${games.updatedAt} end` },
    });
  return Response.json({ ok: true });
});

/** Отчёт дополняет партию: оценки ходов, точность, итог ИИ. Остальное и дата игры прежние. */
export const PATCH = route<Context>(async (request, { params }) => {
  const same = eq(games.id, id.parse((await params).id));
  const data = await readJson(request, gameSchema.pick({ moves: true, accuracy: true, summary: true }).partial());
  const db = await getDb();
  const [saved] = await db.select({ moves: games.moves }).from(games).where(same);
  if (!saved) throw new HttpError(404, "Такой партии нет");
  // Пока отчёт считал начатую партию, в другой вкладке её доиграли: оценки прежних ходов обрезали бы её.
  if (!data.moves || sameMoves(saved.moves, data.moves)) await db.update(games).set(data).where(same);
  return Response.json({ ok: true });
});

/** Все ходы отменены: партии как не было. */
export const DELETE = route<Context>(async (_request, { params }) => {
  const db = await getDb();
  await db.delete(games).where(eq(games.id, id.parse((await params).id)));
  return Response.json({ ok: true });
});
