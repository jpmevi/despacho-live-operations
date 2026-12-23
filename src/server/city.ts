import "server-only";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { clockFrom, readClock } from "@/core/clock.ts";
import { Engine } from "@/core/engine.ts";
import type { Action, CityEvent } from "@/core/events.ts";
import { projectOrder, type Track } from "@/core/projection.ts";
import { DAY_CLOSE } from "@/core/time.ts";
import { getDb } from "./db.ts";
import { getGraph } from "./graph.ts";
import { HttpError, newToken, sha256 } from "./http.ts";
import { cities, events, limits, tracks } from "./schema.ts";

const LIFETIME_MS = 24 * 3_600_000;
export const MAX_EVENTS = 300;
const MAX_TRACKS = 60;
/** The first city of every visitor starts from a day that was checked by hand. */
export const FIRST_SEED = 15;

const secure = process.env.NODE_ENV === "production" && process.env.LOCAL_DB !== "memory";
/** The __Host- prefix ties the cookie to this exact host over HTTPS. */
export const COOKIE = secure ? "__Host-city" : "city";

type City = typeof cities.$inferSelect;
export interface CityView {
  seed: number;
  startedAt: number;
  expiresAt: number;
  now: number;
  events: CityEvent[];
}

async function sessionCity(): Promise<City | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token || token.length > 64) return null;
  const db = await getDb();
  const [city] = await db.select().from(cities).where(and(eq(cities.sessionHash, sha256(token)), gt(cities.expiresAt, new Date()))).limit(1);
  return city ?? null;
}

async function eventsOf(cityId: string): Promise<CityEvent[]> {
  const db = await getDb();
  const rows = await db.select().from(events).where(eq(events.cityId, cityId)).orderBy(events.seq);
  return rows.map((r) => ({ ...r.action, seq: r.seq, at: r.at, wall: r.wall }));
}

const view = async (c: City): Promise<CityView> => ({
  seed: c.seed, startedAt: c.startedAt, expiresAt: c.expiresAt.getTime(), now: Date.now(), events: await eventsOf(c.id),
});

export async function currentCity(): Promise<CityView | null> {
  const c = await sessionCity();
  return c && view(c);
}

export async function createCity(random: boolean): Promise<CityView> {
  const db = await getDb();
  await purge();
  const token = newToken();
  const now = Date.now();
  const seed = random ? 1 + (Math.floor(Math.random() * 1e9) >>> 0) : FIRST_SEED;
  const [city] = await db.insert(cities).values({ sessionHash: sha256(token), seed, startedAt: now, expiresAt: new Date(now + LIFETIME_MS) }).returning();
  (await cookies()).set(COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: LIFETIME_MS / 1000 });
  return view(city);
}

/** Deletes expired cities with everything that belongs to them. */
export async function purge() {
  const db = await getDb();
  await db.delete(cities).where(lt(cities.expiresAt, new Date()));
  await db.delete(limits).where(lt(limits.slot, Date.now() - 2 * 3_600_000));
}

export async function requireCity(): Promise<City> {
  const city = await sessionCity();
  if (!city) throw new HttpError(401, "city");
  return city;
}

export async function addEvent(city: City, action: Action, wanted: number): Promise<CityEvent> {
  const db = await getDb();
  const wall = Date.now();
  const past = await eventsOf(city.id);
  const clock = clockFrom(city.startedAt, past);
  const now = readClock(clock, wall);
  if (now >= DAY_CLOSE) throw new HttpError(409, "closed");
  if (action.type === "close" && !(await validStreet(action.segments))) throw new HttpError(400, "invalid");
  if (action.type === "reopen" && !past.some((e) => e.seq === action.ref && e.type === "close")) throw new HttpError(400, "invalid");
  // The panel says when it happened; the server accepts that only near its own clock.
  const slack = 4_000 * clock.rate;
  const at = Math.abs(wanted - now) <= slack ? wanted : now;
  const [row] = await db.update(cities)
    .set({ lastSeq: sql`${cities.lastSeq} + 1`, lastAt: sql`greatest(${cities.lastAt}, ${at}::int)` })
    .where(and(eq(cities.id, city.id), lt(cities.lastSeq, MAX_EVENTS)))
    .returning({ seq: cities.lastSeq, at: cities.lastAt });
  if (!row) throw new HttpError(429, "events");
  await db.insert(events).values({ cityId: city.id, seq: row.seq, at: row.at, wall, action });
  return { ...action, seq: row.seq, at: row.at, wall };
}

async function validStreet(segments: number[]) {
  const g = await getGraph();
  return segments.every((s) => s < g.segA.length);
}

// ---- tracking -------------------------------------------------------------

const engines = new Map<string, Engine>();

/** Keeps a few warm simulations so that a poll after an event replays only the difference. */
async function engineFor(city: City): Promise<Engine> {
  let e = engines.get(city.id);
  if (!e) {
    e = new Engine(await getGraph(), city.seed);
    if (engines.size >= 8) engines.delete(engines.keys().next().value!);
  } else engines.delete(city.id);
  engines.set(city.id, e);
  return e;
}

export async function shareOrder(city: City, order: number): Promise<string> {
  const db = await getDb();
  const past = await eventsOf(city.id);
  const engine = await engineFor(city);
  engine.setEvents(past);
  engine.seek(readClock(clockFrom(city.startedAt, past), Date.now()) + 5_000);
  if (!engine.state.orders[order]) throw new HttpError(404, "order");
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(tracks).where(eq(tracks.cityId, city.id));
  if (n >= MAX_TRACKS) throw new HttpError(429, "events");
  const token = newToken();
  await db.insert(tracks).values({ tokenHash: sha256(token), cityId: city.id, orderId: order });
  return token;
}

export interface TrackReply {
  seq: number;
  now: number;
  clock: { wall: number; at: number; rate: 1 | 10 | 60 };
  track: Track | null;
}

/** Everything a tracking link may see. When nothing changed since `after`, `track` is null. */
export async function readTrack(token: string, after: number): Promise<TrackReply | null> {
  const db = await getDb();
  const [hit] = await db.select({ city: cities, order: tracks.orderId }).from(tracks).innerJoin(cities, eq(tracks.cityId, cities.id))
    .where(and(eq(tracks.tokenHash, sha256(token)), gt(cities.expiresAt, new Date()))).limit(1);
  if (!hit) return null;
  const now = Date.now();
  const past = hit.city.lastSeq ? await eventsOf(hit.city.id) : [];
  const seq = past.at(-1)?.seq ?? 0;
  const clock = clockFrom(hit.city.startedAt, past);
  if (seq === after) return { seq, now, clock, track: null };
  const engine = await engineFor(hit.city);
  engine.setEvents(past);
  return { seq, now, clock, track: projectOrder(engine, hit.order, readClock(clock, now)) };
}
