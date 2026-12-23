import "server-only";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema.ts";

export type Db = NeonHttpDatabase<typeof schema>;

const store = globalThis as unknown as { db?: Promise<Db> };

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) return drizzle(url, { schema });
  if (process.env.LOCAL_DB !== "memory" && process.env.NODE_ENV === "production") throw new Error("DATABASE_URL is not set");
  // Development and tests: a throwaway Postgres inside the process.
  const [{ PGlite }, local, { migrate }] = await Promise.all([
    import("@electric-sql/pglite"), import("drizzle-orm/pglite"), import("drizzle-orm/pglite/migrator"),
  ]);
  const db = local.drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  return db as unknown as Db;
}

export function getDb(): Promise<Db> {
  store.db ??= connect().catch((e) => { store.db = undefined; throw e; });
  return store.db;
}
