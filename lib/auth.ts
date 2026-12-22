import { createHmac, createHash, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "coach_session";
export const SESSION_DAYS = 180;

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();
const same = (a: string, b: string): boolean => timingSafeEqual(digest(a), digest(b));

export type AccessMode = "open" | "password" | "closed";

/**
 * Без пароля сайт открыт только на своём компьютере.
 * В интернете без пароля и секрета он закрыт полностью.
 */
export function accessMode(): AccessMode {
  const { APP_PASSWORD, SESSION_SECRET, NODE_ENV, ALLOW_OPEN_ACCESS } = process.env;
  if (APP_PASSWORD && SESSION_SECRET) return "password";
  if (!APP_PASSWORD && (NODE_ENV !== "production" || (ALLOW_OPEN_ACCESS === "1" && !process.env.VERCEL))) return "open";
  return "closed";
}

export const checkPassword = (input: string): boolean =>
  Boolean(process.env.APP_PASSWORD) && same(input, process.env.APP_PASSWORD!);

/** Смена пароля завершает все старые входы: пароль входит в ключ подписи. */
function sign(payload: string): string {
  const key = digest(`${process.env.SESSION_SECRET}\n${process.env.APP_PASSWORD}`);
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function createSession(now = Date.now()): string {
  const expires = String(now + SESSION_DAYS * 86_400_000);
  return `${expires}.${sign(expires)}`;
}

export function validSession(token: string | undefined, now = Date.now()): boolean {
  if (!token) return false;
  const [expires, signature] = token.split(".");
  if (!expires || !signature || !/^\d+$/.test(expires)) return false;
  return same(signature, sign(expires)) && Number(expires) > now;
}

export function hasAccess(token: string | undefined): boolean {
  const mode = accessMode();
  return mode === "open" || (mode === "password" && validSession(token));
}

export const hashIp = (ip: string): string => createHash("sha256").update(ip).digest("hex").slice(0, 16);
