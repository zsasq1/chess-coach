import { eq } from "drizzle-orm";
import { z } from "zod";
import { readJson, route } from "@/lib/api";
import { accessMode } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { MAX_LEVEL, MIN_LEVEL } from "@/lib/engine/opponent";
import { STYLES } from "@/lib/game/styles";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/game/types";

/** Старая вкладка не знает о новых настройках и пришлёт только свои: остальные остаются прежними. */
const settingsSchema: z.ZodType<Partial<Settings>> = z.object({
  coachName: z.string().trim().min(1).max(24),
  voice: z.boolean(),
  evalBar: z.boolean(),
  arrows: z.boolean(),
  badges: z.boolean(),
  level: z.number().int().min(MIN_LEVEL).max(MAX_LEVEL),
  style: z.enum(STYLES),
  premove: z.enum(["off", "one", "many"]),
  hideLevel: z.boolean(),
  confirmMoves: z.boolean(),
  autoQueen: z.boolean(),
  legalMoves: z.boolean(),
  lastMove: z.boolean(),
  fastAnimation: z.boolean(),
  haptics: z.boolean(),
}).partial();

async function saved(): Promise<Settings> {
  const [row] = await (await getDb()).select().from(schema.settings).where(eq(schema.settings.id, 1));
  return { ...DEFAULT_SETTINGS, ...row?.data };
}

export const GET = route(async () => Response.json({ ...(await saved()), canLogout: accessMode() === "password" }));

export const PUT = route(async (request) => {
  const data = { ...(await saved()), ...(await readJson(request, settingsSchema)) };
  const db = await getDb();
  await db
    .insert(schema.settings)
    .values({ id: 1, data })
    .onConflictDoUpdate({ target: schema.settings.id, set: { data } });
  return Response.json(data);
});
