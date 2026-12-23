import type { Engine, OrderStatus } from "./engine.ts";
import { clientName, courierName, orderCode, unit } from "./people.ts";
import { legPath, type Path } from "./path.ts";
import { DAY_CLOSE } from "./time.ts";

/** From `at` on, this is what the customer may know about the order. */
export interface TrackStep {
  at: number;
  status: OrderStatus;
  eta: number;
  noRoute: boolean;
  offline: boolean;
  courier: { name: string; unit: string } | null;
  /** Deliveries that come before this one. While there are any, no position is shared. */
  ahead: number;
  path: Path | null;
}

export interface Track {
  code: string;
  client: string;
  shop: { name: string; lon: number; lat: number };
  door: { lon: number; lat: number };
  zone: string;
  items: number;
  total: number;
  createdAt: number;
  promisedAt: number;
  pickedAt: number;
  steps: TrackStep[];
}

/**
 * Runs the city forward until the order is delivered and keeps only what concerns
 * that order. The result stays true until somebody changes the city, so a phone
 * needs no positions from the server, just the number of the last event.
 */
export function projectOrder(engine: Engine, id: number, now: number): Track | null {
  engine.seek(now);
  const o = engine.state.orders[id];
  if (!o) return null;
  const { g, seed } = engine;
  const shop = g.merchants[o.merchant];
  const steps: TrackStep[] = [];
  let last = "";
  for (;;) {
    const st = engine.state;
    const cur = st.orders[id];
    const c = cur.courier >= 0 && cur.status !== "delivered" ? st.couriers[cur.courier] : null;
    const position = c ? c.stops.findIndex((s) => s.order === id) : -1;
    const ahead = c ? new Set(c.stops.slice(0, position).map((s) => s.order)).size : 0;
    const visible = c && ahead === 0 ? c.leg : null;
    const key = `${cur.status}|${cur.courier}|${ahead}|${visible ? visible.startedAt + ":" + visible.to : "-"}|${Math.round(cur.eta / 30_000)}|${cur.noRoute}|${c?.online}`;
    if (key !== last) {
      last = key;
      const who = cur.courier >= 0 ? { name: courierName(seed, cur.courier), unit: unit(cur.courier) } : null;
      steps.push({
        at: st.now, status: cur.status, eta: cur.eta, noRoute: cur.noRoute, offline: c ? !c.online : false,
        courier: who, ahead, path: visible && visible.edges.length ? legPath(g, visible) : null,
      });
    }
    if (cur.status === "delivered" || st.now >= DAY_CLOSE) break;
    engine.seek(Math.min(DAY_CLOSE, engine.nextAt()));
  }
  const end = engine.state.orders[id];
  return {
    code: orderCode(id), client: clientName(seed, id),
    shop: { name: shop.name, lon: g.lon[shop.node] / 1e6, lat: g.lat[shop.node] / 1e6 },
    door: { lon: g.lon[o.home] / 1e6, lat: g.lat[o.home] / 1e6 },
    zone: g.zones[o.zone], items: o.items, total: o.total, createdAt: o.createdAt, promisedAt: o.promisedAt,
    pickedAt: end.pickedAt, steps,
  };
}
