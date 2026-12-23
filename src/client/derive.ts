import type { Order } from "@/core/engine.ts";
import { DAY_START, MINUTE } from "@/core/time.ts";
import type { CourierView } from "./protocol.ts";
import type { Filter, Snapshot } from "./city.ts";

export const SLOT = 30 * MINUTE;

export const isLate = (o: Order) => (o.status === "delivered" ? o.deliveredAt : o.eta) > o.promisedAt || o.noRoute;
/** Whole minutes, so that the figure matches the two times shown next to it. */
export const wholeMinutes = (ms: number) => (ms > 0 ? Math.max(1, Math.floor(ms / MINUTE)) : 0);
export const lateMinutes = (o: Order) => wholeMinutes((o.status === "delivered" ? o.deliveredAt : o.eta) - o.promisedAt);
export const slotOf = (o: Order) => Math.floor((o.deliveredAt - DAY_START) / SLOT);

export function matches(o: Order, f: Filter): boolean {
  if (f.zone !== null && o.zone !== f.zone) return false;
  if (f.slot !== null && (o.status !== "delivered" || slotOf(o) !== f.slot)) return false;
  if (f.late !== null && isLate(o) !== f.late) return false;
  return true;
}
export const filtering = (f: Filter) => f.zone !== null || f.slot !== null || f.late !== null;

export interface Figures {
  delivered: number;
  onTime: number;
  late: number;
  averageMs: number;
  sales: number;
}

/** Rates come from the counted orders themselves, never from rounded parts. */
export function figures(orders: readonly Order[]): Figures {
  let delivered = 0, onTime = 0, total = 0, sales = 0;
  for (const o of orders) {
    if (o.status !== "delivered") continue;
    delivered++;
    if (o.deliveredAt <= o.promisedAt) onTime++;
    total += o.deliveredAt - o.createdAt;
    sales += o.total;
  }
  return { delivered, onTime, late: delivered - onTime, averageMs: delivered ? total / delivered : 0, sales };
}

export function bySlot(orders: readonly Order[]) {
  const out = Array.from({ length: 23 }, (_, slot) => ({ slot, onTime: 0, late: 0 }));
  for (const o of orders) {
    if (o.status !== "delivered") continue;
    const row = out[Math.min(22, slotOf(o))];
    if (o.deliveredAt <= o.promisedAt) row.onTime++;
    else row.late++;
  }
  return out;
}

export function byZone(orders: readonly Order[], zones: readonly string[]) {
  const count = zones.map(() => 0);
  for (const o of orders) count[o.zone]++;
  return count.map((n, zone) => ({ zone, n })).filter((z) => z.n > 0).sort((a, b) => b.n - a.n || a.zone - b.zone);
}

export type CourierState = "idle" | "patrol" | "toShop" | "toDoor" | "atShop" | "atDoor" | "blocked" | "offline";
export function courierState(c: CourierView): CourierState {
  if (!c.online) return "offline";
  if (c.phase === "blocked") return "blocked";
  const next = c.stops[0];
  if (c.phase === "service") return next?.kind === "drop" ? "atDoor" : "atShop";
  if (!next) return c.path ? "patrol" : "idle";
  return next.kind === "drop" ? "toDoor" : "toShop";
}

export type OrderState = "waiting" | "toShop" | "atShop" | "queued" | "onboard" | "atDoor" | "delivered" | "noRoute" | "offline";
export function orderState(o: Order, s: Pick<Snapshot, "couriers">): OrderState {
  if (o.status === "delivered") return "delivered";
  if (o.status === "waiting" || o.courier < 0) return "waiting";
  const c = s.couriers[o.courier];
  if (c && !c.online) return "offline";
  if (o.noRoute) return "noRoute";
  const first = c?.stops[0]?.order === o.id;
  if (o.status === "onboard") return first && c.phase === "service" ? "atDoor" : "onboard";
  return first ? (c.phase === "service" ? "atShop" : "toShop") : "queued";
}
