import { and, count, desc, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { route } from "@/lib/api";
import { getDb, schema } from "@/lib/db";

const { games } = schema;

/**
 * Список партий без ходов. ?active=1 — последняя незаконченная партия с тренером целиком, ?active=bot — с ботом.
 * ?score=1&except=<id> — общий счёт против тренера без текущей партии. &bot=<имя> — против этого бота.
 * Партии с друзьями сюда попадают уже законченными, и счёт с ними ведёт сервер игр.
 */
export const GET = route(async (request) => {
  const db = await getDb();
  const { searchParams } = new URL(request.url);
  if (searchParams.has("score")) {
    const bot = searchParams.get("bot");
    const rows = await db
      .select({ outcome: games.outcome, total: count() })
      .from(games)
      .where(and(isNotNull(games.outcome), isNull(games.friend), bot ? eq(games.bot, bot) : isNull(games.bot), ne(games.id, searchParams.get("except") ?? "")))
      .groupBy(games.outcome);
    const of = (outcome: string) => rows.find((row) => row.outcome === outcome)?.total ?? 0;
    return Response.json({ player: of("win") + of("draw") / 2, coach: of("loss") + of("draw") / 2 });
  }
  if (searchParams.has("active")) {
    const [game] = await db.select().from(games).where(and(isNull(games.outcome), isNull(games.friend), searchParams.get("active") === "bot" ? isNotNull(games.bot) : isNull(games.bot))).orderBy(desc(games.updatedAt)).limit(1);
    return Response.json(game ?? null);
  }
  const list = await db
    .select({
      id: games.id,
      updatedAt: games.updatedAt,
      playerColor: games.playerColor,
      level: games.level,
      style: games.style,
      bot: games.bot,
      friend: games.friend,
      outcome: games.outcome,
      reason: games.reason,
      opening: games.opening,
      accuracy: games.accuracy,
      plies: sql<number>`jsonb_array_length(${games.moves})`.mapWith(Number),
    })
    .from(games)
    .orderBy(desc(games.updatedAt))
    .limit(60);
  return Response.json(list);
});
