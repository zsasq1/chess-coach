import { NextResponse, type NextRequest } from "next/server";
import { hasAccess, SESSION_COOKIE } from "@/lib/auth";

/** Первая линия защиты. Каждый API-маршрут дополнительно проверяет вход сам. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/login" || pathname === "/api/login") return NextResponse.next();
  if (hasAccess(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|engine/|board/|coach/|favicon.ico|icon.png|apple-icon.png|manifest.webmanifest).*)"],
};
