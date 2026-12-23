import { describe, expect, it } from "vitest";
import { currentEdge, Engine, load, MAX_LOAD, type CityState } from "@/core/engine.ts";
import type { Action, CityEvent } from "@/core/events.ts";
import { loadGraph } from "@/core/graph.ts";
import { DAY_CLOSE, DAY_START, ENTRY_TIME, MINUTE } from "@/core/time.ts";
import { buildMap } from "../../scripts/build-map.ts";
import { gridCity } from "../fixtures/grid.ts";

const g = loadGraph(buildMap(gridCity(), [-90.535, 14.58, -90.488, 14.648]).graph);
const event = (seq: number, at: number, a: Action): CityEvent => ({ ...a, seq, at, wall: 0 });
const at = (seed: number, t: number, events: CityEvent[] = []) => {
  const e = new Engine(g, seed);
  e.setEvents(events);
  e.seek(t);
  return e;
};
/** The street with most riders on their way to it. */
function busiest(e: Engine): number[] {
  const count = new Map<number, number>();
  for (const c of e.state.couriers) if (c.leg) for (const x of c.leg.edges.slice(currentEdge(c.leg, e.state.now) + 1)) count.set(x >> 1, (count.get(x >> 1) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4).map(([s]) => s);
}

function check(s: CityState) {
  const seen = new Map<number, number>();
  for (const c of s.couriers) {
    expect(load(c)).toBeLessThanOrEqual(MAX_LOAD);
    for (const stop of c.stops) {
      const o = s.orders[stop.order];
      expect(o.courier).toBe(c.id);
      if (stop.kind === "pickup") {
        expect(o.status).toBe("assigned");
        expect(c.stops.findIndex((x) => x.order === o.id && x.kind === "drop")).toBeGreaterThan(c.stops.indexOf(stop));
      } else seen.set(o.id, (seen.get(o.id) ?? 0) + 1);
    }
  }
  for (const o of s.orders) {
    const live = o.status === "assigned" || o.status === "onboard";
    expect(seen.get(o.id) ?? 0).toBe(live ? 1 : 0);
    if (o.status === "waiting") expect(s.queue).toContain(o.id);
    if (o.status === "delivered") {
      expect(o.pickedAt).toBeGreaterThanOrEqual(o.readyAt);
      expect(o.deliveredAt).toBeGreaterThan(o.pickedAt);
    }
  }
}

const script = (e: Engine): CityEvent[] => [
  event(1, ENTRY_TIME, { type: "close", segments: busiest(e), name: "Calle 5" }),
  event(2, ENTRY_TIME + 6 * MINUTE, { type: "rain", on: true }),
  event(3, ENTRY_TIME + 11 * MINUTE, { type: "offline", courier: 4 }),
  event(4, ENTRY_TIME + 15 * MINUTE, { type: "rush", on: true }),
  event(5, ENTRY_TIME + 32 * MINUTE, { type: "online", courier: 4 }),
  event(6, ENTRY_TIME + 40 * MINUTE, { type: "reopen", ref: 1 }),
];

describe("simulation", () => {
  it("gives the same city for the same seed and events", () => {
    const events = script(at(5, ENTRY_TIME));
    const a = at(5, ENTRY_TIME + 90 * MINUTE, events);
    const b = at(5, ENTRY_TIME + 90 * MINUTE, events);
    expect(a.state).toEqual(b.state);
    expect(at(6, ENTRY_TIME + 90 * MINUTE, events).state.orders).not.toEqual(a.state.orders);
  });

  it("does not depend on how often it is advanced", () => {
    const events = script(at(5, ENTRY_TIME));
    const jump = at(5, ENTRY_TIME + 60 * MINUTE, events);
    const steps = at(5, DAY_START, events);
    for (let t = DAY_START; t < ENTRY_TIME + 60 * MINUTE; t += 7_333) steps.seek(t);
    steps.seek(ENTRY_TIME + 60 * MINUTE);
    expect(steps.state).toEqual(jump.state);
  });

  it("rewinds and returns to exactly the same present", () => {
    const e = at(9, ENTRY_TIME + 45 * MINUTE, script(at(9, ENTRY_TIME)));
    const now = structuredClone(e.state);
    e.seek(DAY_START + 50 * MINUTE);
    expect(e.state).toEqual(at(9, DAY_START + 50 * MINUTE).state);
    e.seek(now.now);
    expect(e.state).toEqual(now);
  });

  it("absorbs an event that arrives late, as another screen would", () => {
    const events = script(at(5, ENTRY_TIME));
    const phone = at(5, ENTRY_TIME + 20 * MINUTE, events.slice(0, 1));
    phone.setEvents(events);
    phone.seek(ENTRY_TIME + 50 * MINUTE);
    expect(phone.state).toEqual(at(5, ENTRY_TIME + 50 * MINUTE, events).state);
  });

  it("keeps every order with one courier, whatever happens", () => {
    for (const seed of [1, 2, 3]) {
      const e = at(seed, DAY_START, script(at(seed, ENTRY_TIME)));
      for (let t = DAY_START; t <= DAY_CLOSE; t += 9 * MINUTE) { e.seek(t); check(e.state); }
      expect(e.state.orders.filter((o) => o.status !== "delivered")).toEqual([]);
    }
  });
});

describe("closing a street", () => {
  it("moves every route off it and records what changed", () => {
    const base = at(5, ENTRY_TIME);
    const segments = busiest(base);
    const e = at(5, ENTRY_TIME, [event(1, ENTRY_TIME, { type: "close", segments, name: "Calle 5" })]);
    for (const c of e.state.couriers) {
      if (!c.leg) continue;
      const i = currentEdge(c.leg, ENTRY_TIME);
      expect(c.leg.edges.some((x, k) => k > i && segments.includes(x >> 1))).toBe(false);
    }
    const entry = e.state.log.at(-1)!;
    expect(entry.kind).toBe("impact");
    if (entry.kind === "impact") expect(entry.rerouted.length).toBeGreaterThan(0);
  });

  it("marks an address without access and recovers when it reopens", () => {
    const base = at(5, ENTRY_TIME);
    // Riders already on the last block may finish it, so pick one that still has turns ahead.
    const order = base.state.orders.find((o) => {
      const leg = o.status === "onboard" ? base.state.couriers[o.courier].leg : null;
      return leg && leg.to === o.home && currentEdge(leg, ENTRY_TIME) < leg.edges.length - 2;
    })!;
    const segments: number[] = [];
    for (let i = g.inStart[order.home]; i < g.inStart[order.home + 1]; i++) segments.push(g.inEdges[i] >> 1);
    const shut = event(1, ENTRY_TIME, { type: "close", segments, name: "Calle 5" });
    const e = at(5, ENTRY_TIME + 1, [shut]);
    expect(e.state.orders[order.id].noRoute).toBe(true);
    const again = at(5, ENTRY_TIME + 90 * MINUTE, [shut, event(2, ENTRY_TIME + 5 * MINUTE, { type: "reopen", ref: 1 })]);
    expect(again.state.orders[order.id].status).toBe("delivered");
  });
});

describe("assignment", () => {
  it("explains the choice with the figures it compared", () => {
    const e = at(5, ENTRY_TIME);
    const o = e.state.orders.at(-1)!;
    expect(o.choice!.candidates.length).toBeGreaterThan(1);
    const [win, ...rest] = o.choice!.candidates;
    for (const r of rest) expect(win.score).toBeLessThanOrEqual(r.score);
  });

  it("hands an order over by hand and undoes it", () => {
    const e = at(5, ENTRY_TIME);
    const o = e.state.orders.find((x) => x.status === "assigned" && e.state.couriers[x.courier].phase === "moving")!;
    const from = o.courier;
    const to = e.preview(o.id)[0].courier;
    const give = event(1, ENTRY_TIME, { type: "assign", order: o.id, courier: to });
    e.setEvents([give]);
    e.seek(ENTRY_TIME);
    expect(e.state.orders[o.id].courier).toBe(to);
    check(e.state);
    e.setEvents([give, event(2, ENTRY_TIME + 4_000, { type: "assign", order: o.id, courier: from })]);
    e.seek(ENTRY_TIME + 4_000);
    expect(e.state.orders[o.id].courier).toBe(from);
    check(e.state);
  });

  it("passes on what an unreachable courier had not collected", () => {
    const base = at(5, ENTRY_TIME);
    const c = base.state.couriers.find((x) => x.stops.some((s) => s.kind === "pickup"))!;
    const ids = c.stops.filter((s) => s.kind === "pickup").map((s) => s.order);
    const e = at(5, ENTRY_TIME + MINUTE, [event(1, ENTRY_TIME, { type: "offline", courier: c.id })]);
    for (const id of ids) expect(e.state.orders[id].courier).not.toBe(c.id);
    check(e.state);
  });
});
