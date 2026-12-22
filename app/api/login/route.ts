import { and, count, eq, gt, lt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { errorResponse, HttpError, readJson } from "@/lib/api";
import { accessMode, checkPassword, createSession, hashIp, SESSION_COOKIE, SESSION_DAYS } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";

const WINDOW_MS = 15 * 60_000;
const PER_IP = 8;
const TOTAL = 100;

export async function POST(request: Request): Promise<Response> {
  try {
    if (accessMode() === "closed") {
      throw new HttpError(503, "На сервере не заданы APP_PASSWORD и SESSION_SECRET");
    }
    const { password } = await readJson(request, z.object({ password: z.string().min(1).max(200) }));
    const db = await getDb();
    const attempts = schema.loginAttempts;
    const since = new Date(Date.now() - WINDOW_MS);
    const forwarded = (await headers()).get("x-forwarded-for")?.split(",")[0].trim();
    const ip = hashIp(forwarded || "local");
    const [[mine], [all]] = await Promise.all([
      db.select({ n: count() }).from(attempts).where(and(gt(attempts.at, since), eq(attempts.ip, ip))),
      db.select({ n: count() }).from(attempts).where(gt(attempts.at, since)),
    ]);
    if (mine.n >= PER_IP || all.n >= TOTAL) {
      throw new HttpError(429, "Слишком много попыток. Подожди 15 минут и попробуй снова");
    }
    if (!checkPassword(password)) {
      await db.insert(attempts).values({ ip });
      await db.delete(attempts).where(lt(attempts.at, since));
      throw new HttpError(401, "Пароль не подходит");
    }
    (await cookies()).set(SESSION_COOKIE, createSession(), {
      httpOnly: true,
      secure: new URL(request.url).protocol === "https:" || Boolean(process.env.VERCEL),
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_DAYS * 86_400,
    });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
