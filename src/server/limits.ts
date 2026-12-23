import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "./db.ts";
import { HttpError } from "./http.ts";
import { limits } from "./schema.ts";

/** Shared counter for writes. */
export async function limit(key: string, max: number, windowMs: number) {
  const db = await getDb();
  const slot = Math.floor(Date.now() / windowMs) * windowMs;
  const [row] = await db.insert(limits).values({ key, slot })
    .onConflictDoUpdate({ target: [limits.key, limits.slot], set: { count: sql`${limits.count} + 1` } })
    .returning({ count: limits.count });
  if (row.count > max) throw new HttpError(429, "limit");
}

const recent = new Map<string, { slot: number; count: number }>();

/** Counter in memory for reads: it costs no database time. */
export function limitReads(key: string, max: number) {
  const slot = Math.floor(Date.now() / 60_000);
  if (recent.size > 5_000) recent.clear();
  const hit = recent.get(key);
  const count = hit?.slot === slot ? hit.count + 1 : 1;
  recent.set(key, { slot, count });
  if (count > max) throw new HttpError(429, "limit");
}
