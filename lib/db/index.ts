import "server-only";
import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { env } from "../env";
import * as schema from "./schema";
import { TABLES } from "./tables";

export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

async function connect(): Promise<Database> {
  let db: Database;
  if (env.databaseUrl) {
    const { drizzle } = await import("drizzle-orm/neon-http");
    db = drizzle(env.databaseUrl, { schema }) as unknown as Database;
  } else if (process.env.VERCEL) {
    throw new Error("Не задана переменная DATABASE_URL: подключите базу Neon в настройках Vercel");
  } else {
    // Локально база живёт в папке .data и не требует аккаунтов.
    const [{ PGlite }, { drizzle }, { mkdir }] = await Promise.all([
      import("@electric-sql/pglite"),
      import("drizzle-orm/pglite"),
      import("node:fs/promises"),
    ]);
    const dir = process.env.PGLITE_DIR || ".data/pglite";
    if (!dir.startsWith("memory://")) await mkdir(dir, { recursive: true });
    db = drizzle(new PGlite(dir), { schema }) as unknown as Database;
  }
  for (const statement of TABLES) await db.execute(sql.raw(statement));
  return db;
}

const store = globalThis as typeof globalThis & { chessDb?: Promise<Database> };

export function getDb(): Promise<Database> {
  store.chessDb ??= connect().catch((error) => {
    store.chessDb = undefined;
    throw error;
  });
  return store.chessDb;
}

export { schema };
