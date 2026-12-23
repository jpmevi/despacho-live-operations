import { clockFrom, readClock, type Clock } from "@/core/clock.ts";
import type { Candidate, LogEntry, Order } from "@/core/engine.ts";
import type { Action, CityEvent } from "@/core/events.ts";
import { DAY_CLOSE, ENTRY_TIME, type Rate } from "@/core/time.ts";
import type { CityInfo, ClosureView, CourierView, FromWorker, Place, Street, ToWorker } from "./protocol.ts";

export type Net = "ok" | "offline" | "local" | "events" | "limit" | "expired";
export type OrderFilter = "active" | "late" | "delivered";
export interface Filter {
  zone: number | null;
  /** Half-hour of the day in which the order was delivered. */
  slot: number | null;
  late: boolean | null;
}
export interface Selection {
  courier: number | null;
  order: number | null;
}
export interface Toast {
  id: number;
  order: number;
  from: number;
  to: number;
}

export interface Snapshot {
  phase: "loading" | "ready" | "failed";
  info: CityInfo | null;
  seed: number;
  live: boolean;
  rate: Rate;
  couriers: CourierView[];
  orders: Order[];
  doors: Place[];
  closures: ClosureView[];
  rain: boolean;
  rush: boolean;
  log: LogEntry[];
  dayOver: boolean;
  net: Net;
  selection: Selection;
  following: boolean;
  filter: Filter;
  tab: "orders" | "couriers" | "day";
  list: OrderFilter;
  picking: boolean;
  /** Rehearsing closures to find the one that matters most. */
  searching: boolean;
  /** Log entry whose consequences are on show. */
  impact: LogEntry | null;
  toast: Toast | null;
  share: { order: number; token: string | null; error: boolean } | null;
  reassign: { order: number; candidates: Candidate[] | null } | null;
}

const EMPTY: Snapshot = {
  phase: "loading", info: null, seed: 0, live: true, rate: 10, couriers: [], orders: [], doors: [], closures: [], rain: false, rush: false, log: [],
  dayOver: false, net: "ok", selection: { courier: null, order: null }, following: false, filter: { zone: null, slot: null, late: null },
  tab: "orders", list: "active", picking: false, searching: false, impact: null, toast: null, share: null, reassign: null,
};

/** Seed used while the server cannot be reached. */
const LOCAL_SEED = 15;
const PENDING = 1_000_000;

interface CityReply { seed: number; startedAt: number; expiresAt: number; now: number; events: CityEvent[] }

async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw Object.assign(new Error(data.error ?? "unavailable"), { status: r.status });
  return data;
}

/** One visitor's city: talks to the simulation worker and the server, and feeds the interface. */
export class City {
  snapshot = EMPTY;
  private listeners = new Set<() => void>();
  private worker: Worker | null = null;
  private events: CityEvent[] = [];
  private clock: Clock = { wall: 0, at: ENTRY_TIME, rate: 10 };
  private offset = 0;
  private startedAt = 0;
  private pastView: { at: number; since: number; rate: Rate } | null = null;
  private asks = new Map<number, (m: never) => void>();
  private counter = 1;
  private queue: Promise<void> = Promise.resolve();
  private pending: { action: Action; at: number; seq: number }[] = [];
  private cleanups: (() => void)[] = [];
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private expiresAt = 0;

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => void this.listeners.delete(fn); };
  get = () => this.snapshot;
  static readonly server = () => EMPTY;

  set(patch: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Simulated time on screen, ms since midnight. */
  now(): number {
    const live = this.liveNow();
    return this.pastView ? Math.min(live, this.pastView.at + (Date.now() - this.pastView.since) * this.pastView.rate) : live;
  }
  liveNow = () => (this.clock.wall ? readClock(this.clock, Date.now() + this.offset) : ENTRY_TIME);

  start() {
    this.worker = new Worker(new URL("./city.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.receive(data);
    this.worker.onerror = () => this.set({ phase: "failed" });
    void this.open(false);

    const visible = () => {
      this.send({ type: "sleep", on: document.hidden });
      if (!document.hidden && this.expiresAt && Date.now() + this.offset > this.expiresAt) void this.open(false).then(() => this.set({ net: "expired" }));
    };
    const online = () => { if (this.snapshot.net === "offline") this.set({ net: "ok" }); if (this.snapshot.net === "local" && !this.events.length) void this.open(false); else this.flush(); };
    const offline = () => { if (this.snapshot.net !== "local") this.set({ net: "offline" }); };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    this.cleanups = [
      () => document.removeEventListener("visibilitychange", visible),
      () => window.removeEventListener("online", online),
      () => window.removeEventListener("offline", offline),
      () => this.worker?.terminate(),
    ];
  }
  stop() { for (const f of this.cleanups) f(); this.cleanups = []; clearTimeout(this.toastTimer); }

  private send(m: ToWorker) { this.worker?.postMessage(m); }

  /** Opens the visitor's city. Without a server the same city runs on this device only. */
  async open(fresh: boolean) {
    let net: Net = "ok";
    let reply: CityReply;
    try {
      reply = await api<CityReply>("/api/city", { fresh });
      this.offset = reply.now - Date.now();
    } catch {
      net = navigator.onLine ? "local" : "offline";
      const t = Date.now();
      this.offset = 0;
      reply = { seed: fresh ? 1 + (t % 1_000_000) : LOCAL_SEED, startedAt: t, expiresAt: t + 86_400_000, now: t, events: [] };
      if (net === "offline") net = "local";
    }
    this.expiresAt = reply.expiresAt;
    this.startedAt = reply.startedAt;
    this.events = reply.events;
    this.pending = [];
    this.pastView = null;
    this.clock = clockFrom(this.startedAt, this.events);
    this.set({ ...EMPTY, info: this.snapshot.info, phase: "loading", seed: reply.seed, net, tab: this.snapshot.tab, rate: this.clock.rate });
    this.send({ type: "init", seed: reply.seed, startedAt: reply.startedAt, offset: this.offset, events: this.events });
  }

  private receive(m: FromWorker) {
    if (m.type === "failed") return this.set({ phase: "failed" });
    if (m.type === "ready") return this.set({ info: m.info });
    if (m.type === "street" || m.type === "preview") { this.asks.get(m.id)?.(m as never); this.asks.delete(m.id); return; }
    const s = this.snapshot;
    const orders = m.reset ? [] : s.orders.slice(0, m.count);
    const doors = m.reset ? [] : s.doors;
    for (const o of m.orders) orders[o.id] = o;
    for (const [id, p] of m.doors) doors[id] = p;
    // Rides that did not change keep their object, so nothing is redrawn for them.
    const couriers = m.couriers.map((c) => {
      const old = s.couriers[c.id];
      if (old?.path && c.path && old.path.at[0] === c.path.at[0] && old.path.at.length === c.path.at.length && old.path.at.at(-1) === c.path.at.at(-1)) return { ...c, path: old.path };
      return c;
    });
    const log = m.log.length || m.logFrom < s.log.length ? [...s.log.slice(0, m.logFrom), ...m.log] : s.log;
    if (m.live && this.pastView) this.pastView = null;
    const news = !m.reset && m.live ? m.log.filter((l) => l.kind === "impact" && !s.log.some((o) => o.at === l.at)).at(-1) : undefined;
    // The provisional entry is replaced by the confirmed one without starting over.
    const shown = s.impact && log.find((l) => l.at === s.impact!.at && l.kind === s.impact!.kind);
    this.set({
      phase: "ready", live: !this.pastView, rate: this.pastView?.rate ?? this.clock.rate, couriers, orders, doors, closures: m.closures, rain: m.rain, rush: m.rush, log,
      impact: news ?? shown ?? null, dayOver: this.liveNow() >= DAY_CLOSE,
    });
  }

  // ---- questions to the worker ---------------------------------------------

  private ask<T extends FromWorker>(build: (id: number) => ToWorker): Promise<T> {
    const id = this.counter++;
    return new Promise((resolve) => { this.asks.set(id, resolve as (m: never) => void); this.send(build(id)); });
  }
  private async street(build: (id: number) => ToWorker): Promise<Street | null> {
    return (await this.ask<Extract<FromWorker, { type: "street" }>>(build)).street;
  }
  suggestStreet = () => this.street((id) => ({ type: "suggest", id }));
  streetAt = (at: Place) => this.street((id) => ({ type: "street", id, at }));
  async preview(order: number): Promise<Candidate[]> {
    return (await this.ask<Extract<FromWorker, { type: "preview" }>>((id) => ({ type: "preview", id, order }))).candidates;
  }

  // ---- changes -------------------------------------------------------------

  /** Applies a change at once and confirms it with the server afterwards. */
  act(action: Action) {
    if (this.pastView && action.type !== "speed") this.goLive();
    if (this.liveNow() >= DAY_CLOSE) return;
    const last = this.events.at(-1);
    const at = Math.max(this.liveNow(), last?.at ?? 0);
    const seq = PENDING + this.counter++;
    this.events = [...this.events, { ...action, seq, at, wall: Date.now() + this.offset }];
    this.pending.push({ action, at, seq });
    this.apply();
    this.flush();
  }

  private apply() {
    this.clock = clockFrom(this.startedAt, this.events);
    this.set({ rate: this.pastView?.rate ?? this.clock.rate });
    this.send({ type: "events", events: this.events });
  }

  private flush() {
    if (this.snapshot.net === "local") { this.pending = []; return; }
    this.queue = this.queue.then(async () => {
      while (this.pending.length) {
        const { action, at, seq } = this.pending[0];
        try {
          const saved = await api<CityEvent>("/api/events", { action, at });
          this.pending.shift();
          this.events = this.events.map((e) => (e.seq === seq ? saved : e));
          // A closure reopened before it was confirmed follows its new number.
          for (const p of this.pending) if (p.action.type === "reopen" && p.action.ref === seq) p.action = { type: "reopen", ref: saved.seq };
          this.events = this.events.map((e) => (e.type === "reopen" && e.ref === seq ? { ...e, ref: saved.seq } : e));
          this.apply();
          if (this.snapshot.net === "offline" || this.snapshot.net === "limit") this.set({ net: "ok" });
        } catch (e) {
          const status = (e as { status?: number }).status;
          if (!status || status >= 500) { this.set({ net: "offline" }); return; }
          this.pending.shift();
          this.events = this.events.filter((x) => x.seq !== seq);
          this.apply();
          if (status === 429) this.set({ net: (e as Error).message === "events" ? "events" : "limit" });
          if (status === 401) { await this.open(false); this.set({ net: "expired" }); return; }
        }
      }
    });
  }

  async closeBusiest(): Promise<Street | null> {
    if (this.pastView) this.goLive();
    const slow = setTimeout(() => this.set({ searching: true }), 180);
    const street = await this.suggestStreet();
    clearTimeout(slow);
    this.set({ searching: false });
    if (street) this.close(street);
    return street;
  }
  close(street: Street) {
    this.set({ picking: false, selection: { courier: null, order: null }, following: false });
    this.act({ type: "close", segments: street.segments, name: street.name });
  }
  assign(order: number, to: number) {
    const from = this.snapshot.orders[order]?.courier ?? -1;
    this.act({ type: "assign", order, courier: to });
    this.set({ reassign: null });
    this.showToast(from >= 0 ? { id: this.counter++, order, from, to } : null);
  }
  undo(t: Toast) { this.act({ type: "assign", order: t.order, courier: t.from }); this.showToast(null); }
  private showToast(toast: Toast | null) {
    clearTimeout(this.toastTimer);
    this.set({ toast });
    if (toast) this.toastTimer = setTimeout(() => this.set({ toast: null }), 12_000);
  }
  dismissToast = () => this.showToast(null);
  holdToast = (hold: boolean) => {
    clearTimeout(this.toastTimer);
    if (!hold && this.snapshot.toast) this.toastTimer = setTimeout(() => this.set({ toast: null }), 6_000);
  };

  setRate(rate: Rate) {
    if (this.pastView) {
      this.pastView = { at: this.now(), since: Date.now(), rate };
      this.set({ rate });
      this.send({ type: "past", at: this.pastView.at, rate });
    } else this.act({ type: "speed", rate });
  }
  goTo(at: number) {
    if (at >= this.liveNow() - 1_000) return this.goLive();
    this.pastView = { at, since: Date.now(), rate: this.snapshot.rate };
    this.set({ live: false, picking: false, reassign: null, impact: null });
    this.send({ type: "past", at, rate: this.snapshot.rate });
  }
  goLive() {
    this.pastView = null;
    this.set({ live: true, rate: this.clock.rate });
    this.send({ type: "live" });
  }

  // ---- selection and sharing -------------------------------------------------

  select(selection: Partial<Selection>, follow = true) {
    const next = { courier: null, order: null, ...selection };
    if (next.order !== null && next.courier === null) {
      const o = this.snapshot.orders[next.order];
      next.courier = o && o.status !== "delivered" && o.courier >= 0 ? o.courier : null;
    }
    this.set({ selection: next, following: follow && next.courier !== null, reassign: null });
  }
  async openReassign(order: number) {
    this.set({ reassign: { order, candidates: null } });
    const candidates = await this.preview(order);
    if (this.snapshot.reassign?.order === order) this.set({ reassign: { order, candidates } });
  }
  async openShare(order: number) {
    this.set({ share: { order, token: null, error: false } });
    try {
      const { token } = await api<{ token: string }>("/api/track", { order });
      if (this.snapshot.share?.order === order) this.set({ share: { order, token, error: false } });
    } catch { if (this.snapshot.share?.order === order) this.set({ share: { order, token: null, error: true } }); }
  }
}
