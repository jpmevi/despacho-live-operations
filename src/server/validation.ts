import { z } from "zod";
import { COURIERS } from "@/core/engine.ts";
import { DAY_CLOSE, DAY_START } from "@/core/time.ts";

const id = (max: number) => z.number().int().min(0).max(max);

export const actionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("close"), segments: z.array(id(200_000)).min(1).max(40), name: z.string().max(80) }),
  z.strictObject({ type: z.literal("reopen"), ref: id(100_000) }),
  z.strictObject({ type: z.literal("rain"), on: z.boolean() }),
  z.strictObject({ type: z.literal("rush"), on: z.boolean() }),
  z.strictObject({ type: z.literal("offline"), courier: id(COURIERS - 1) }),
  z.strictObject({ type: z.literal("online"), courier: id(COURIERS - 1) }),
  z.strictObject({ type: z.literal("assign"), order: id(5_000), courier: id(COURIERS - 1) }),
  z.strictObject({ type: z.literal("speed"), rate: z.union([z.literal(1), z.literal(10), z.literal(60)]) }),
]);

export const eventBody = z.strictObject({ action: actionSchema, at: z.number().int().min(DAY_START).max(DAY_CLOSE) });
export const cityBody = z.strictObject({ fresh: z.boolean() });
export const trackBody = z.strictObject({ order: id(5_000) });
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32}$/);
export const afterSchema = z.coerce.number().int().min(-1).max(100_000).catch(-1);
