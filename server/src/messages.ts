import { z } from "zod";
import { TIME_LIMITS, type ErrorCode, type Request } from "../../lib/friends/protocol";

/** Отказ с понятными словами: их увидит игрок. resync — прислать ему вслед партию целиком. */
export class Refusal extends Error {
  constructor(public code: ErrorCode, text: string, public resync?: string) {
    super(text);
  }
}

const id = z.number().int().min(0);
const key = z.string().min(1).max(64);
const name = z.string().max(64);
const v = z.number();
const { base, inc } = TIME_LIMITS;

const schema = z.discriminatedUnion("t", [
  z.object({
    id, t: z.literal("hello"), v, token: z.string().min(1).max(128), shown: z.boolean().optional(),
    gap: z.object({ game: key, ply: z.number().int().min(0), ms: z.number().min(0) }).optional(),
  }),
  z.object({ id, t: z.literal("shown"), yes: z.boolean() }),
  z.object({ id, t: z.literal("register"), v, name }),
  z.object({ id, t: z.literal("login"), v, code: z.string().max(64) }),
  z.object({ id, t: z.literal("link") }),
  z.object({ id, t: z.literal("rename"), name }),
  z.object({ id, t: z.literal("add"), name }),
  z.object({ id, t: z.literal("answer"), person: key, yes: z.boolean() }),
  z.object({ id, t: z.literal("remove"), person: key }),
  z.object({
    id, t: z.literal("challenge"), to: key, color: z.enum(["w", "b", "random"]), rated: z.boolean(),
    // Наименьшее время проверяет сервер: в тестах оно короче.
    time: z.object({ base: z.number().int().min(1).max(base.max), inc: z.number().int().min(inc.min).max(inc.max) }),
  }),
  z.object({ id, t: z.literal("rematch"), game: key }),
  z.object({ id, t: z.literal("accept"), challenge: key }),
  z.object({ id, t: z.literal("decline"), challenge: key }),
  z.object({ id, t: z.literal("move"), game: key, ply: z.number().int().min(0), uci: z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/), spent: z.number() }),
  z.object({ id, t: z.literal("resign"), game: key }),
  z.object({ id, t: z.literal("draw"), game: key, yes: z.boolean() }),
  z.object({ id, t: z.literal("claim"), game: key }),
  z.object({ id, t: z.literal("archive"), after: z.number() }),
]);

/** Сообщение сайта или null, если это что-то другое. id нужен и для ответа на испорченное сообщение. */
export function parse(text: string): { id: number | null; message: Request | null } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { id: null, message: null };
  }
  const message = schema.safeParse(raw).data ?? null;
  return { id: id.safeParse((raw as { id?: unknown } | null)?.id).data ?? null, message };
}
