import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { hasAccess, SESSION_COOKIE } from "./auth";
import { HttpError } from "./errors";

export { HttpError };

const MAX_BODY = 1_000_000;

export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, "Слишком большой запрос");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new HttpError(400, "Неверный формат запроса");
  }
  return schema.parse(value);
}

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof HttpError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  if (error instanceof ZodError) {
    return NextResponse.json({ error: "Неверные данные", details: z.prettifyError(error) }, { status: 400 });
  }
  console.error(error);
  return NextResponse.json({ error: "Ошибка сервера" }, { status: 500 });
}

/** Проверка входа и единый формат ошибок для всех API-маршрутов. */
export function route<Context>(handler: (request: Request, context: Context) => Promise<Response>) {
  return async (request: Request, context: Context): Promise<Response> => {
    try {
      if (!hasAccess((await cookies()).get(SESSION_COOKIE)?.value)) throw new HttpError(401, "Нужно войти");
      return await handler(request, context);
    } catch (error) {
      return errorResponse(error);
    }
  };
}
