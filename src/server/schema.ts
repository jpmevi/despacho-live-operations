import { bigint, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { Action } from "@/core/events.ts";

/** One private city per visitor. The session token is stored only as a hash. */
export const cities = pgTable("cities", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionHash: text("session_hash").notNull().unique(),
  seed: integer("seed").notNull(),
  startedAt: bigint("started_at", { mode: "number" }).notNull(),
  lastSeq: integer("last_seq").notNull().default(0),
  lastAt: integer("last_at").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => [index("cities_expires_idx").on(t.expiresAt)]);

/** What the visitor did. Positions are never stored: they are computed from this list. */
export const events = pgTable("events", {
  cityId: uuid("city_id").notNull().references(() => cities.id, { onDelete: "cascade" }),
  seq: integer("seq").notNull(),
  at: integer("at").notNull(),
  wall: bigint("wall", { mode: "number" }).notNull(),
  action: jsonb("action").$type<Action>().notNull(),
}, (t) => [primaryKey({ columns: [t.cityId, t.seq] })]);

/** Tracking links. Only the hash of each link is stored. */
export const tracks = pgTable("tracks", {
  tokenHash: text("token_hash").primaryKey(),
  cityId: uuid("city_id").notNull().references(() => cities.id, { onDelete: "cascade" }),
  orderId: integer("order_id").notNull(),
}, (t) => [index("tracks_city_idx").on(t.cityId)]);

export const limits = pgTable("limits", {
  key: text("key").notNull(),
  slot: bigint("slot", { mode: "number" }).notNull(),
  count: integer("count").notNull().default(1),
}, (t) => [primaryKey({ columns: [t.key, t.slot] })]);
