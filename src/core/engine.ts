import type { Action, CityEvent } from "./events.ts";
import { edgeTo, lowerBound, segmentMs, type Conditions, type Graph } from "./graph.ts";
import { between, hash, pick } from "./random.ts";
import { Router } from "./route.ts";
import { DAY_CLOSE, DAY_START, HOUR, MINUTE } from "./time.ts";

export const COURIERS = 40;
export const MAX_LOAD = 3;
const SHORTLIST = 5;
const PICKUP_MS = 60_000;
const DROPOFF_MS = 90_000;
/** A courier must win by this much before an order changes hands on its own. */
const SWITCH_MARGIN_MS = 90_000;
const SNAPSHOT_MS = 5 * MINUTE;

const S = { courier: 1, arrival: 2, merchant: 3, home: 4, total: 5, items: 6, prep: 7, patrol: 8, accept: 9, service: 10 } as const;

export type OrderStatus = "waiting" | "assigned" | "onboard" | "delivered";

/** Why a courier was chosen: the figures that were compared, not a sentence. */
export interface Candidate {
  courier: number;
  pickupMs: number;
  metres: number;
  load: number;
  etaMs: number;
  /** Minutes past the promise, in ms. Zero when on time. */
  lateMs: number;
  score: number;
}
export type Reason = "ontime" | "nearest" | "lighter" | "route" | "manual" | "only";
export interface Choice {
  at: number;
  reason: Reason;
  candidates: Candidate[];
}

export interface Order {
  id: number;
  merchant: number;
  home: number;
  zone: number;
  total: number;
  items: number;
  createdAt: number;
  readyAt: number;
  promisedAt: number;
  status: OrderStatus;
  courier: number;
  eta: number;
  pickedAt: number;
  deliveredAt: number;
  /** True while no street leads to the next stop. */
  noRoute: boolean;
  choice: Choice | null;
}

export interface Stop {
  order: number;
  kind: "pickup" | "drop";
}

export interface Leg {
  edges: number[];
  /** Absolute time at the end of each edge. */
  ends: number[];
  startedAt: number;
  /** Share of the first edge already behind the courier, in 1/1000. */
  skip: number;
  to: number;
}

export type Phase = "idle" | "moving" | "service" | "blocked";

export interface Courier {
  id: number;
  node: number;
  lastEdge: number;
  phase: Phase;
  online: boolean;
  stops: Stop[];
  leg: Leg | null;
  /** End of the current pickup or hand-over. */
  until: number;
  delivered: number;
}

export type LogEntry =
  | { at: number; seq: number; kind: "impact"; cause: CityEvent["type"]; name: string; courier: number; on: boolean; rerouted: Shift[]; moved: { order: number; from: number; to: number }[] }
  | { at: number; seq: number; kind: "moved"; order: number; from: number; to: number; manual: boolean };

/** Arrival time of an order before and after something happened. */
export interface Shift {
  courier: number;
  order: number;
  before: number;
  after: number;
}

export interface CityState {
  now: number;
  nextArrival: number;
  arrivalIndex: number;
  orders: Order[];
  couriers: Courier[];
  /** Orders without a courier. */
  queue: number[];
  closures: { seq: number; name: string; segments: number[] }[];
  rain: boolean;
  rush: boolean;
  log: LogEntry[];
  /** How many events of the list are already part of this state. */
  applied: number;
}

export const INF = Number.MAX_SAFE_INTEGER;
/** Arrivals are drawn at this peak rate and thinned by the demand of the hour. */
const PEAK_GAP_MS = 32_000;

function demandPct(t: number, rush: boolean): number {
  const h = t / HOUR;
  const base = h < 11.5 ? 55 : h < 14 ? 80 : h < 18 ? 48 : h < 20.5 ? 78 : 45;
  return Math.min(100, base + (rush ? 20 : 0));
}

const cloneCourier = (c: Courier): Courier => ({ ...c, stops: c.stops.map((s) => ({ ...s })) });

/**
 * Discrete-event simulation of one day. State is a pure function of
 * (graph, seed, events, time): the panel and the tracking page replay the same city.
 */
export class Engine {
  readonly router: Router;
  state: CityState;
  private events: CityEvent[] = [];
  private snapshots: CityState[] = [];
  private conditions: Conditions = { rain: false, rush: false, closed: new Set() };
  private routeCache = new Map<number, number>();

  readonly g: Graph;
  readonly seed: number;

  constructor(g: Graph, seed: number) {
    this.g = g;
    this.seed = seed;
    this.router = new Router(g);
    this.state = this.initial();
    this.snapshots = [this.copy(this.state)];
  }

  // ---- time travel -------------------------------------------------------

  /** Replaces the event list and rewinds past the first difference. */
  setEvents(events: readonly CityEvent[]) {
    const next = events.filter((e) => e.type !== "speed").sort((a, b) => a.at - b.at || a.seq - b.seq);
    let i = 0;
    while (i < next.length && i < this.events.length && sameEvent(next[i], this.events[i])) i++;
    if (i === next.length && i === this.events.length) return;
    const from = Math.min(next[i]?.at ?? INF, this.events[i]?.at ?? INF);
    this.events = next;
    this.snapshots = this.snapshots.filter((s) => s.now < from);
    if (this.state.now >= from) this.restore(this.snapshots[this.snapshots.length - 1] ?? this.initial());
  }

  seek(t: number) {
    t = Math.max(DAY_START, Math.min(DAY_CLOSE, Math.round(t)));
    if (t < this.state.now) {
      let i = this.snapshots.length - 1;
      while (i > 0 && this.snapshots[i].now > t) i--;
      this.restore(this.snapshots[i] ?? this.initial());
    }
    this.advance(t);
  }

  /** Moment of the next thing that will happen. */
  nextAt(): number {
    let t = this.state.nextArrival;
    for (const c of this.state.couriers) t = Math.min(t, dueAt(c));
    return Math.max(this.state.now + 1, Math.min(t, this.events[this.state.applied]?.at ?? INF));
  }

  /** What an action would cause right now. The city stays as it was. */
  rehearse(action: Action): LogEntry | undefined {
    const kept = this.copy(this.state);
    this.apply({ ...action, seq: 0, at: this.state.now, wall: 0 });
    const entry = this.state.log.at(-1);
    this.state = kept;
    this.refreshConditions();
    return entry;
  }

  private restore(s: CityState) {
    this.state = this.copy(s);
    this.refreshConditions();
  }

  private copy(s: CityState): CityState {
    return {
      ...s,
      // Delivered orders never change again, so snapshots share them.
      orders: s.orders.map((o) => (o.status === "delivered" ? o : { ...o })),
      couriers: s.couriers.map(cloneCourier),
      queue: s.queue.slice(),
      closures: s.closures.slice(),
      log: s.log.slice(),
    };
  }

  private initial(): CityState {
    const couriers: Courier[] = [];
    for (let id = 0; id < COURIERS; id++) {
      const m = this.g.merchants[pick(this.seed, S.courier, id, this.g.merchants.length)];
      couriers.push({ id, node: m.node, lastEdge: -1, phase: "idle", online: true, stops: [], leg: null, until: DAY_START + id * 7_000, delivered: 0 });
    }
    return {
      now: DAY_START, nextArrival: DAY_START + 5_000, arrivalIndex: 0, orders: [], couriers, queue: [],
      closures: [], rain: false, rush: false, log: [], applied: 0,
    };
  }

  private advance(target: number) {
    const st = this.state;
    for (;;) {
      let t = st.nextArrival;
      let who = -1;
      for (const c of st.couriers) {
        const due = dueAt(c);
        if (due < t) { t = due; who = c.id; }
      }
      const ev = this.events[st.applied];
      const isEvent = ev !== undefined && ev.at <= t;
      if (isEvent) t = Math.max(st.now, ev.at);
      const snapAt = (Math.floor(st.now / SNAPSHOT_MS) + 1) * SNAPSHOT_MS;
      if (snapAt <= target && snapAt < t) {
        st.now = snapAt;
        if (this.snapshots[this.snapshots.length - 1].now < snapAt) this.snapshots.push(this.copy(st));
        continue;
      }
      if (t > target) break;
      st.now = t;
      if (isEvent) { st.applied++; this.apply(ev); }
      else if (who >= 0) this.courierStep(st.couriers[who]);
      else this.arrival();
    }
    st.now = target;
  }

  // ---- orders ------------------------------------------------------------

  private arrival() {
    const st = this.state;
    const i = st.arrivalIndex++;
    const t = st.now;
    const gap = between(this.seed, S.arrival, i, PEAK_GAP_MS / 2, (PEAK_GAP_MS * 3) / 2);
    st.nextArrival = t + gap >= DAY_CLOSE - 45 * MINUTE ? INF : t + gap;
    if (hash(this.seed, S.accept, i) % 100 >= demandPct(t, st.rush)) return;

    const g = this.g;
    const merchant = pick(this.seed, S.merchant, i, g.merchants.length);
    const home = this.homeFor(i, g.merchants[merchant].node);
    const prep = between(this.seed, S.prep, i, 5, 14) * MINUTE;
    const direct = lowerBound(g, g.merchants[merchant].node, home);
    // The promise is quoted like a real shop would: preparation, ride and slack, rounded to 5 min.
    const promise = Math.ceil((t + prep + direct * 1.5 + 6 * MINUTE) / (5 * MINUTE)) * 5 * MINUTE;
    const items = between(this.seed, S.items, i, 1, 5);
    const order: Order = {
      id: st.orders.length, merchant, home, zone: g.zone[home],
      total: items * between(this.seed, S.total, i, 28, 74) * 100 + between(this.seed, S.total + 100, i, 0, 3) * 25,
      items, createdAt: t, readyAt: t + prep, promisedAt: promise, status: "waiting", courier: -1,
      eta: promise, pickedAt: 0, deliveredAt: 0, noRoute: false, choice: null,
    };
    st.orders.push(order);
    st.queue.push(order.id);
    this.drainQueue();
  }

  /** Customers live within reach of the shop: best of a few seeded draws. */
  private homeFor(i: number, from: number): number {
    const { homes } = this.g;
    let best = homes[0];
    let bestGap = INF;
    for (let k = 0; k < 4; k++) {
      const node = homes[pick(this.seed, S.home + k * 16, i, homes.length)];
      const gap = Math.abs(lowerBound(this.g, from, node) - 6 * MINUTE);
      if (node !== from && gap < bestGap) { bestGap = gap; best = node; }
    }
    return best;
  }

  private drainQueue() {
    const st = this.state;
    st.queue = st.queue.filter((id) => {
      const o = st.orders[id];
      const choice = this.evaluate(o);
      if (!choice) return true;
      this.give(o, choice.plan, choice.choice);
      return false;
    });
  }

  // ---- assignment --------------------------------------------------------

  /** Compares couriers by detour, load and promised time. */
  private evaluate(o: Order, exclude = -1): { choice: Choice; plan: Plan } | null {
    const st = this.state;
    const pickup = this.g.merchants[o.merchant].node;
    const short = st.couriers
      .filter((c) => c.online && c.phase !== "blocked" && c.id !== exclude && load(c) < MAX_LOAD)
      .map((c) => ({ c, guess: lowerBound(this.g, this.anchor(c).node, pickup) + load(c) * 4 * MINUTE }))
      .sort((a, b) => a.guess - b.guess || a.c.id - b.c.id)
      .slice(0, SHORTLIST);
    const plans: Plan[] = [];
    for (const { c } of short) {
      const p = this.planFor(c, o);
      if (p) plans.push(p);
    }
    if (!plans.length) return null;
    plans.sort((a, b) => a.score - b.score || a.courier - b.courier);
    const win = plans[0];
    const rest = plans.slice(1);
    const reason: Reason = !rest.length ? "only"
      : win.lateMs === 0 && rest.every((p) => p.lateMs > 0) ? "ontime"
      : win.load > 0 && rest.some((p) => p.load < win.load) ? "route"
      : rest.every((p) => p.pickupMs >= win.pickupMs) ? "nearest" : "lighter";
    return { choice: { at: st.now, reason, candidates: plans.slice(0, 3).map(toCandidate) }, plan: win };
  }

  /** Cheapest place for the pickup and the hand-over inside a courier's current plan. */
  private planFor(c: Courier, o: Order): Plan | null {
    const st = this.state;
    const g = this.g;
    const start = this.anchor(c);
    const pickup = g.merchants[o.merchant].node;
    // A hand-over in progress keeps its place at the head of the plan.
    const locked = c.phase === "service" ? 1 : 0;
    const nodeOf = (s: Stop) => (s.order === o.id ? (s.kind === "pickup" ? pickup : o.home) : this.stopNode(s));
    let best: { stops: Stop[]; guess: number } | null = null;
    for (let i = locked; i <= c.stops.length; i++) {
      for (let j = i; j <= c.stops.length; j++) {
        const stops = c.stops.slice();
        stops.splice(i, 0, { order: o.id, kind: "pickup" });
        stops.splice(j + 1, 0, { order: o.id, kind: "drop" });
        let node = start.node;
        let t = start.at;
        let guess = 0;
        for (let k = locked; k < stops.length; k++) {
          const s = stops[k];
          const ord = st.orders[s.order];
          const to = nodeOf(s);
          t += Math.round(lowerBound(g, node, to) * 1.15);
          node = to;
          if (s.kind === "pickup") t = Math.max(t, ord.readyAt) + PICKUP_MS;
          else { t += DROPOFF_MS; guess += Math.max(0, t - ord.promisedAt) * 3; }
        }
        guess += t - start.at;
        if (!best || guess < best.guess) best = { stops, guess };
      }
    }
    if (!best) return null;

    const times = this.schedule(c, best.stops);
    if (!times) return null;
    const previous = this.schedule(c, c.stops);
    const endBefore = previous && previous.length ? previous[previous.length - 1] : start.at;
    const pi = best.stops.findIndex((s) => s.order === o.id && s.kind === "pickup");
    const di = best.stops.findIndex((s) => s.order === o.id && s.kind === "drop");
    let late = 0;
    best.stops.forEach((s, k) => { if (s.kind === "drop") late += Math.max(0, times[k] - st.orders[s.order].promisedAt); });
    let lateBefore = 0;
    if (previous) c.stops.forEach((s, k) => { if (s.kind === "drop") lateBefore += Math.max(0, previous[k] - st.orders[s.order].promisedAt); });
    const n = load(c);
    const before = pi > 0 ? this.stopNodeOr(best.stops[pi - 1], o) : start.node;
    const leg = this.router.find(before, pickup, this.conditions);
    return {
      courier: c.id, stops: best.stops, pickupMs: times[pi] - PICKUP_MS - st.now,
      metres: leg ? Math.round(leg.edges.reduce((sum, e) => sum + g.segLen[e >> 1], 0) / 10) : 0,
      load: n, etaMs: times[di], lateMs: Math.max(0, times[di] - o.promisedAt),
      score: times[times.length - 1] - endBefore + Math.max(0, late - lateBefore) * 3 + n * 90_000,
    };
  }

  /** What would happen if a person gave this order to each courier. */
  preview(orderId: number): Candidate[] {
    const o = this.state.orders[orderId];
    if (!o || o.status === "delivered" || o.status === "onboard") return [];
    const out: Candidate[] = [];
    for (const c of this.state.couriers) {
      if (!c.online || c.id === o.courier || load(c) >= MAX_LOAD) continue;
      const p = this.planFor(c, o);
      if (p) out.push(toCandidate(p));
    }
    return out.sort((a, b) => a.etaMs - b.etaMs || a.courier - b.courier);
  }

  private give(o: Order, plan: Plan, choice: Choice) {
    const c = this.state.couriers[plan.courier];
    const head = c.stops[0];
    c.stops = plan.stops;
    o.courier = c.id;
    o.status = "assigned";
    o.choice = choice;
    if (c.phase !== "service" && (c.stops[0] !== head || c.phase === "idle" || !c.leg)) this.startLeg(c);
    this.updateEtas(c);
  }

  private take(o: Order): Courier {
    const c = this.state.couriers[o.courier];
    const wasHead = c.stops[0]?.order === o.id;
    c.stops = c.stops.filter((s) => s.order !== o.id);
    o.courier = -1;
    o.status = "waiting";
    o.noRoute = false;
    if (wasHead) {
      if (c.phase === "service") c.phase = "idle";
      this.startLeg(c);
    }
    this.updateEtas(c);
    return c;
  }

  // ---- movement ----------------------------------------------------------

  private stopNode(s: Stop): number {
    const o = this.state.orders[s.order];
    return s.kind === "pickup" ? this.g.merchants[o.merchant].node : o.home;
  }
  private stopNodeOr(s: Stop, o: Order): number {
    return s.order === o.id && s.kind === "drop" ? o.home : this.stopNode(s);
  }

  /** Where and when a courier can next change direction. */
  private anchor(c: Courier): { node: number; at: number; edge: number } {
    const now = this.state.now;
    if (c.phase === "service") return { node: c.node, at: Math.max(now, c.until), edge: -1 };
    if (c.leg && c.leg.edges.length) {
      const i = currentEdge(c.leg, now);
      if (i < c.leg.edges.length) return { node: edgeTo(this.g, c.leg.edges[i]), at: c.leg.ends[i], edge: c.leg.edges[i] };
    }
    return { node: c.node, at: now, edge: c.lastEdge };
  }

  private rideMs(from: number, to: number): number {
    if (from === to) return 0;
    const key = from * this.g.nodeCount + to;
    const hit = this.routeCache.get(key);
    if (hit !== undefined) return hit;
    const ms = this.router.find(from, to, this.conditions)?.ms ?? INF;
    if (this.routeCache.size > 40_000) this.routeCache.clear();
    this.routeCache.set(key, ms);
    return ms;
  }

  /** Departure time from every stop of a plan, or null when a stop is unreachable. */
  private schedule(c: Courier, stops: Stop[]): number[] | null {
    const a = this.anchor(c);
    let t = a.at;
    let node = a.node;
    const out: number[] = [];
    for (let k = 0; k < stops.length; k++) {
      const s = stops[k];
      const o = this.state.orders[s.order];
      if (k === 0 && c.phase === "service") { out.push(c.until); continue; }
      const to = this.stopNode(s);
      if (k === 0 && c.leg && c.leg.to === to && c.stops[0] === s) t = c.leg.ends[c.leg.ends.length - 1] ?? t;
      else {
        const ride = this.rideMs(node, to);
        if (ride >= INF) return null;
        t += ride;
      }
      node = to;
      t = s.kind === "pickup" ? Math.max(t, o.readyAt) + PICKUP_MS : t + DROPOFF_MS;
      out.push(t);
    }
    return out;
  }

  private updateEtas(c: Courier) {
    const times = this.schedule(c, c.stops);
    c.stops.forEach((s, k) => {
      const o = this.state.orders[s.order];
      o.noRoute = !times || !c.online;
      if (times && s.kind === "drop") o.eta = times[k];
    });
  }

  /** Routes from the current position to the next stop, keeping the edge being ridden. */
  private startLeg(c: Courier) {
    const st = this.state;
    const now = st.now;
    const target = c.stops.length ? this.stopNode(c.stops[0]) : this.patrolTarget(c);
    const a = this.anchor(c);
    const old = c.leg;
    const riding = old && a.edge >= 0 && old.edges.length > 0 && a.at > now && c.phase !== "service";
    if (target < 0) {
      if (riding) this.keepEdge(c, old, a);
      else { c.leg = null; c.phase = "idle"; c.until = now + 90_000; }
      return;
    }
    const route = this.router.find(a.node, target, this.conditions, a.edge);
    if (!route) {
      if (riding) this.keepEdge(c, old, a);
      else { c.leg = null; c.phase = "blocked"; c.until = INF; }
      return;
    }
    const leg: Leg = { edges: [], ends: [], startedAt: now, skip: 0, to: target };
    let t = now;
    if (riding) {
      const i = currentEdge(old, now);
      const from = i === 0 ? old.startedAt : old.ends[i - 1];
      const base = i === 0 ? old.skip : 0;
      const span = Math.max(1, old.ends[i] - from);
      leg.skip = base + Math.floor(((1000 - base) * (now - from)) / span);
      leg.edges.push(a.edge);
      leg.ends.push(a.at);
      t = a.at;
    }
    for (const e of route.edges) {
      t += segmentMs(this.g, e >> 1, this.conditions);
      leg.edges.push(e);
      leg.ends.push(t);
    }
    c.leg = leg;
    c.phase = "moving";
    c.until = 0;
  }

  /** Finishes the current block, then stands still. */
  private keepEdge(c: Courier, old: Leg, a: { node: number; at: number; edge: number }) {
    const now = this.state.now;
    const i = currentEdge(old, now);
    const from = i === 0 ? old.startedAt : old.ends[i - 1];
    const base = i === 0 ? old.skip : 0;
    const skip = base + Math.floor(((1000 - base) * (now - from)) / Math.max(1, a.at - from));
    c.leg = { edges: [a.edge], ends: [a.at], startedAt: now, skip, to: a.node };
    c.phase = "moving";
  }

  /** Free couriers drift towards a busy corner instead of parking at the last door. */
  private patrolTarget(c: Courier): number {
    const st = this.state;
    if (!c.online || st.now > DAY_CLOSE - 30 * MINUTE) return -1;
    const m = this.g.merchants[pick(this.seed, S.patrol, c.id * 1000 + Math.floor(st.now / (4 * MINUTE)), this.g.merchants.length)];
    return m.node === c.node ? -1 : m.node;
  }

  private courierStep(c: Courier) {
    const st = this.state;
    if (c.phase === "moving" && c.leg) {
      const leg = c.leg;
      c.node = leg.to;
      c.lastEdge = leg.edges[leg.edges.length - 1] ?? c.lastEdge;
      c.leg = null;
      const s = c.stops[0];
      if (!c.online) { c.phase = "idle"; c.until = INF; return; }
      if (!s) { c.phase = "idle"; c.until = st.now + 60_000; return; }
      if (this.stopNode(s) !== c.node) { this.startLeg(c); this.updateEtas(c); return; }
      this.beginService(c, s);
      return;
    }
    if (c.phase === "service") {
      const s = c.stops.shift();
      if (s) {
        const o = st.orders[s.order];
        if (s.kind === "pickup") { o.status = "onboard"; o.pickedAt = st.now; }
        else { o.status = "delivered"; o.deliveredAt = st.now; o.eta = st.now; c.delivered++; }
      }
      c.phase = "idle";
      if (c.stops.length && this.stopNode(c.stops[0]) === c.node) this.beginService(c, c.stops[0]);
      else this.startLeg(c);
      if (st.queue.length) this.drainQueue();
      return;
    }
    // Idle: look for the next corner.
    if (!c.online) { c.until = INF; return; }
    this.startLeg(c);
  }

  private beginService(c: Courier, s: Stop) {
    const now = this.state.now;
    c.phase = "service";
    c.leg = null;
    c.until = s.kind === "pickup" ? Math.max(now, this.state.orders[s.order].readyAt) + PICKUP_MS : now + DROPOFF_MS;
    this.updateEtas(c);
  }

  // ---- events ------------------------------------------------------------

  private refreshConditions() {
    const st = this.state;
    const closed = new Set<number>();
    for (const c of st.closures) for (const s of c.segments) closed.add(s);
    this.conditions = { rain: st.rain, rush: st.rush, closed };
    this.routeCache.clear();
  }

  private apply(ev: CityEvent) {
    const st = this.state;
    if (ev.type === "assign") {
      this.assignByHand(ev);
      return;
    }
    const before = new Map<number, number>();
    for (const o of st.orders) if (o.status === "assigned" || o.status === "onboard") before.set(o.id, o.noRoute ? INF : o.eta);
    const moved: { order: number; from: number; to: number }[] = [];
    const touched = new Set<number>();
    let name = "";

    if (ev.type === "close") {
      name = ev.name;
      const valid = ev.segments.filter((s) => s < this.g.segA.length);
      st.closures.push({ seq: ev.seq, name, segments: valid });
      const shut = new Set(valid);
      for (const c of st.couriers) {
        if (!c.leg) continue;
        const i = currentEdge(c.leg, st.now);
        if (c.leg.edges.some((e, k) => k > i && shut.has(e >> 1))) touched.add(c.id);
      }
    } else if (ev.type === "reopen") {
      const hit = st.closures.find((c) => c.seq === ev.ref);
      name = hit?.name ?? "";
      st.closures = st.closures.filter((c) => c.seq !== ev.ref);
    } else if (ev.type === "rain") st.rain = ev.on;
    else if (ev.type === "rush") st.rush = ev.on;
    this.refreshConditions();

    if (ev.type === "offline" || ev.type === "online") {
      const c = st.couriers[ev.courier];
      if (c && c.online !== (ev.type === "online")) {
        c.online = ev.type === "online";
        if (!c.online) this.goOffline(c, moved);
        else { c.phase = "idle"; c.leg = null; c.until = st.now; this.startLeg(c); }
        touched.add(c.id);
      }
    } else {
      // Everything that is still moving is routed again under the new conditions.
      for (const c of st.couriers) {
        if (c.phase === "blocked" || (c.phase === "moving" && (ev.type !== "close" || touched.has(c.id)))) this.startLeg(c);
        this.updateEtas(c);
      }
      this.rebalance(touched, before, moved);
    }
    this.drainQueue();

    const rerouted: Shift[] = [];
    for (const [id, was] of before) {
      const o = st.orders[id];
      const after = o.noRoute ? INF : o.eta;
      if (Math.abs(after - was) >= 30_000 || (o.courier >= 0 && touched.has(o.courier))) rerouted.push({ courier: o.courier, order: id, before: was, after });
    }
    st.log.push({ at: st.now, seq: ev.seq, kind: "impact", cause: ev.type, name, courier: "courier" in ev ? ev.courier : -1, on: "on" in ev && ev.on, rerouted, moved });
  }

  /** Orders still in the shop change hands when someone else is now clearly better. */
  private rebalance(touched: Set<number>, before: Map<number, number>, moved: { order: number; from: number; to: number }[]) {
    const st = this.state;
    for (const o of st.orders) {
      if (o.status !== "assigned") continue;
      const was = before.get(o.id) ?? o.eta;
      const worse = o.noRoute || o.eta - was > 60_000;
      const c = st.couriers[o.courier];
      if (!worse && !touched.has(c.id)) continue;
      if (c.phase === "service" && c.stops[0]?.order === o.id) continue;
      const other = this.evaluate(o, c.id);
      if (!other) continue;
      if (!o.noRoute && other.plan.etaMs + SWITCH_MARGIN_MS > o.eta) continue;
      const from = c.id;
      this.take(o);
      const again = this.evaluate(o, from);
      if (!again) { st.queue.push(o.id); continue; }
      this.give(o, again.plan, again.choice);
      moved.push({ order: o.id, from, to: o.courier });
    }
  }

  private goOffline(c: Courier, moved: { order: number; from: number; to: number }[]) {
    const st = this.state;
    const waiting = c.stops.filter((s) => s.kind === "pickup").map((s) => s.order);
    c.leg = c.leg ? { ...c.leg } : null;
    for (const id of waiting) {
      const o = st.orders[id];
      const from = c.id;
      this.take(o);
      const next = this.evaluate(o, from);
      if (next) { this.give(o, next.plan, next.choice); moved.push({ order: id, from, to: o.courier }); }
      else st.queue.push(id);
    }
    // Without a signal the last known position stands still; orders on board wait with it.
    const a = this.anchor(c);
    if (c.leg && a.at > st.now) this.keepEdge(c, c.leg, a);
    else { c.leg = null; c.phase = "idle"; c.until = INF; }
    for (const s of c.stops) st.orders[s.order].noRoute = true;
  }

  private assignByHand(ev: CityEvent & { type: "assign" }) {
    const st = this.state;
    const o = st.orders[ev.order];
    const c = st.couriers[ev.courier];
    if (!o || !c || !c.online || o.courier === c.id || load(c) >= MAX_LOAD) return;
    if (o.status !== "assigned" && o.status !== "waiting") return;
    const plan = this.planFor(c, o);
    if (!plan) return;
    const from = o.courier;
    if (from >= 0) this.take(o);
    st.queue = st.queue.filter((id) => id !== o.id);
    this.give(o, plan, { at: st.now, reason: "manual", candidates: [toCandidate(plan)] });
    st.log.push({ at: st.now, seq: ev.seq, kind: "moved", order: o.id, from, to: c.id, manual: true });
  }
}

interface Plan extends Candidate { stops: Stop[] }

const toCandidate = (p: Plan): Candidate => ({
  courier: p.courier, pickupMs: p.pickupMs, metres: p.metres, load: p.load, etaMs: p.etaMs, lateMs: p.lateMs, score: p.score,
});

export function load(c: Courier): number {
  let n = 0;
  for (const s of c.stops) if (s.kind === "drop") n++;
  return n;
}

const dueAt = (c: Courier) => (c.phase === "moving" && c.leg ? c.leg.ends[c.leg.ends.length - 1] ?? c.leg.startedAt : c.until);

const sameEvent = (a: CityEvent, b: CityEvent) => JSON.stringify({ ...a, wall: 0 }) === JSON.stringify({ ...b, wall: 0 });

/** Index of the edge being ridden at time t. */
export function currentEdge(leg: Leg, t: number): number {
  let lo = 0;
  let hi = leg.ends.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (leg.ends[mid] > t) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
