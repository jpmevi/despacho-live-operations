import { clockFrom, readClock, type Clock } from "@/core/clock.ts";
import { Engine, type Leg, type Order } from "@/core/engine.ts";
import type { CityEvent } from "@/core/events.ts";
import { edgeShape, loadGraph, type Graph, type GraphFile } from "@/core/graph.ts";
import { legPath, type Path } from "@/core/path.ts";
import { DAY_CLOSE } from "@/core/time.ts";
import type { CourierView, FromWorker, Place, ToWorker } from "./protocol.ts";
import { busiestStreet, streetAt } from "./streets.ts";

const post = (m: FromWorker) => self.postMessage(m);

let graph: Promise<Graph> | null = null;
let engine: Engine | null = null;
let events: CityEvent[] = [];
let clock: Clock = { wall: 0, at: 0, rate: 10 };
let startedAt = 0;
let offset = 0;
let past: { at: number; since: number; rate: number } | null = null;
let asleep = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let reset = true;
let sentOrders: (string | undefined)[] = [];
let sentLog = 0;
let paths = new Map<number, { key: string; path: Path }>();

function load(): Promise<Graph> {
  graph ??= fetch(`/map/graph.json?v=${process.env.MAP_VERSION}`).then((r) => {
    if (!r.ok) throw new Error("graph");
    return r.json() as Promise<GraphFile>;
  }).then((f) => {
    const g = loadGraph(f);
    post({ type: "ready", info: { zones: g.zones, extract: f.extract, merchants: g.merchants.map((m) => ({ name: m.name, kind: m.kind, ...place(g, m.node) })) } });
    return g;
  });
  return graph;
}

const place = (g: Graph, node: number): Place => ({ lon: g.lon[node] / 1e6, lat: g.lat[node] / 1e6 });
const wall = () => Date.now() + offset;
const now = () => (past ? past.at + (Date.now() - past.since) * past.rate : readClock(clock, wall()));

const pathKey = (l: Leg) => `${l.startedAt}|${l.to}|${l.edges.length}|${l.ends[l.ends.length - 1]}`;
const orderKey = (o: Order) => `${o.status}|${o.courier}|${o.eta}|${o.noRoute}|${o.choice?.at}|${o.choice?.reason}`;

function send(e: Engine) {
  const { state, g } = e;
  if (reset || state.orders.length < sentOrders.length || state.log.length < sentLog) { reset = true; sentOrders = []; sentLog = 0; paths = new Map(); }
  const orders: Order[] = [];
  const doors: [number, Place][] = [];
  for (const o of state.orders) {
    const key = orderKey(o);
    if (sentOrders[o.id] === key) continue;
    if (sentOrders[o.id] === undefined) doors.push([o.id, place(g, o.home)]);
    sentOrders[o.id] = key;
    orders.push(o);
  }
  const couriers = state.couriers.map((c): CourierView => {
    let path: Path | null = null;
    if (c.leg && c.leg.edges.length) {
      const key = pathKey(c.leg);
      const hit = paths.get(c.id);
      path = hit?.key === key ? hit.path : legPath(g, c.leg);
      paths.set(c.id, { key, path });
    } else paths.delete(c.id);
    const { leg: _leg, ...rest } = c;
    return { ...rest, path, ...place(g, c.node), places: c.stops.map((s) => { const o = state.orders[s.order]; return place(g, s.kind === "pickup" ? g.merchants[o.merchant].node : o.home); }) };
  });
  post({
    type: "model", now: state.now, clock, live: !past, reset, count: state.orders.length, orders, doors, couriers,
    closures: state.closures.map((c) => ({ seq: c.seq, name: c.name, lines: c.segments.map((s) => edgeShape(g, s * 2)) })),
    rain: state.rain, rush: state.rush, logFrom: sentLog, log: state.log.slice(sentLog),
  });
  sentLog = state.log.length;
  reset = false;
}

/** Computes up to now and sleeps until the next thing happens. */
function tick() {
  clearTimeout(timer);
  const e = engine;
  if (!e || asleep) return;
  if (past && now() >= readClock(clock, wall())) { past = null; }
  const t = now();
  const before = e.state.now;
  const due = e.nextAt();
  e.seek(t);
  if (reset || t >= due || t < before) send(e);
  if (e.state.now >= DAY_CLOSE) return;
  const rate = past ? past.rate : clock.rate;
  timer = setTimeout(tick, Math.max(110, Math.min(2_000, (e.nextAt() - t) / rate)));
}

function setEvents(next: CityEvent[]) {
  events = next;
  clock = clockFrom(startedAt, events);
  engine?.setEvents(events);
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === "init") {
      const g = await load();
      startedAt = data.startedAt;
      offset = data.offset;
      past = null;
      engine = new Engine(g, data.seed);
      setEvents(data.events);
      reset = true;
      return tick();
    }
    const e = engine;
    if (data.type === "sleep") { asleep = data.on; if (!asleep) { if (past) past.since = Date.now(); reset = true; tick(); } else if (past) past.at = now(); return; }
    if (!e) return;
    switch (data.type) {
      case "events": setEvents(data.events); sentLog = 0; reset = reset || e.state.orders.length < sentOrders.length; e.seek(now()); send(e); return tick();
      case "past": past = { at: data.at, since: Date.now(), rate: data.rate }; reset = true; return tick();
      case "live": past = null; reset = true; return tick();
      case "suggest": e.seek(now()); return post({ type: "street", id: data.id, street: busiestStreet(e, events) });
      case "street": return post({ type: "street", id: data.id, street: streetAt(e, data.at.lon, data.at.lat) });
      case "preview": e.seek(now()); return post({ type: "preview", id: data.id, candidates: e.preview(data.order) });
    }
  } catch { post({ type: "failed" }); }
};

load().catch(() => post({ type: "failed" }));
