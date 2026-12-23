import { beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => ({ current: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.current.has(k) ? { name: k, value: jar.current.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.current.set(k, v),
  }),
}));
vi.mock("@/server/graph.ts", async () => {
  const [{ loadGraph }, { buildMap }, { gridCity }] = await Promise.all([
    import("@/core/graph.ts"), import("../../scripts/build-map.ts"), import("../fixtures/grid.ts"),
  ]);
  const graph = loadGraph(buildMap(gridCity(), [-90.535, 14.58, -90.488, 14.648]).graph);
  return { getGraph: async () => graph };
});

import { sql } from "drizzle-orm";
import { GET as getCity, POST as postCity } from "@/app/api/city/route.ts";
import { POST as postEvent } from "@/app/api/events/route.ts";
import { GET as getTrack } from "@/app/api/track/[token]/route.ts";
import { POST as postTrack } from "@/app/api/track/route.ts";
import { Engine } from "@/core/engine.ts";
import { ENTRY_TIME } from "@/core/time.ts";
import type { CityView, TrackReply } from "@/server/city.ts";
import { getDb } from "@/server/db.ts";
import { getGraph } from "@/server/graph.ts";

let address = 0;
const site = "http://despacho.test";
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(site + path, {
    method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json", origin: site, host: "despacho.test", "x-real-ip": `10.0.0.${address}`, ...headers },
  });
const get = (path: string) => new Request(site + path, { headers: { host: "despacho.test", "x-real-ip": `10.0.0.${address}` } });

class Visitor {
  jar = new Map<string, string>();
  use() { jar.current = this.jar; return this; }
  async open(): Promise<CityView> { this.use(); return (await postCity(post("/api/city", { fresh: false }))).json(); }
  async act(action: unknown, at = ENTRY_TIME) { this.use(); return postEvent(post("/api/events", { action, at })); }
  async share(order: number) { this.use(); return postTrack(post("/api/track", { order })); }
}
const track = async (token: string, after = -1) => {
  jar.current = new Map();
  return getTrack(get(`/api/track/${token}?after=${after}`), { params: Promise.resolve({ token }) });
};

beforeEach(() => { address++; });

describe("private cities", () => {
  it("gives each visitor a city and returns to it", async () => {
    const a = new Visitor();
    const first = await a.open();
    await a.act({ type: "rain", on: true });
    const again = await a.open();
    expect(again.startedAt).toBe(first.startedAt);
    expect(again.events).toHaveLength(1);
  });

  it("never lets a visitor read or change someone else's city", async () => {
    const [a, b] = [new Visitor(), new Visitor()];
    await a.open();
    await a.act({ type: "rain", on: true });
    const other = await b.open();
    expect(other.events).toEqual([]);
    await b.act({ type: "rush", on: true });
    expect((await a.open()).events.map((e) => e.type)).toEqual(["rain"]);
    // A made-up or altered cookie opens nothing.
    const thief = new Visitor();
    thief.jar.set("city", `${[...a.jar.values()][0].slice(0, -1)}!`);
    thief.use();
    expect((await getCity(get("/api/city"))).status).toBe(404);
    expect((await thief.act({ type: "rain", on: false })).status).toBe(401);
    expect((await thief.share(1)).status).toBe(401);
  });

  it("stores neither the session nor the link, only their hashes", async () => {
    const a = new Visitor();
    await a.open();
    const { token } = await (await a.share(3)).json();
    const db = await getDb();
    const dump = JSON.stringify([await db.execute(sql`select * from cities`), await db.execute(sql`select * from tracks`)]);
    expect(dump).not.toContain(token);
    expect(dump).not.toContain([...a.jar.values()][0]);
  });

  it("closes the door after 24 hours", async () => {
    const a = new Visitor();
    await a.open();
    const { token } = await (await a.share(3)).json();
    vi.useFakeTimers({ now: Date.now() + 24 * 3_600_000 + 1_000, toFake: ["Date"] });
    try {
      a.use();
      expect((await getCity(get("/api/city"))).status).toBe(404);
      expect((await track(token)).status).toBe(404);
    } finally { vi.useRealTimers(); }
  });
});

describe("tracking link", () => {
  it("shows one order and nothing about the rest of the city", async () => {
    const a = new Visitor();
    const city = await a.open();
    const engine = new Engine(await getGraph(), city.seed);
    engine.seek(ENTRY_TIME);
    const order = engine.state.orders.find((o) => o.status === "onboard")!;
    const { token } = await (await a.share(order.id)).json();
    expect(token).toMatch(/^[\w-]{32}$/);
    const reply = await track(token);
    const text = await reply.text();
    const body = JSON.parse(text) as TrackReply;
    expect(body.track!.code).toBe(`P-${1001 + order.id}`);
    expect(text).not.toMatch(/seed|"orders"|"couriers"|"events"/);
    expect([...text.matchAll(/P-\d{4}/g)].map((m) => m[0])).toEqual([body.track!.code]);
    // While other deliveries go first there is no position to infer them from.
    for (const s of body.track!.steps) if (s.ahead > 0) expect(s.path).toBeNull();
    expect(body.track!.steps.at(-1)!.status).toBe("delivered");
  });

  it("follows what happens in the panel", async () => {
    const a = new Visitor();
    const city = await a.open();
    const g = await getGraph();
    const engine = new Engine(g, city.seed);
    engine.seek(ENTRY_TIME);
    const order = engine.state.orders.find((o) => o.status === "onboard" && engine.state.couriers[o.courier].phase === "moving")!;
    const { token } = await (await a.share(order.id)).json();
    const before = (await (await track(token)).json()) as TrackReply;
    expect((await (await track(token, before.seq)).json()).track).toBeNull();
    const saved = await (await a.act({ type: "rain", on: true })).json();
    const after = (await (await track(token, before.seq)).json()) as TrackReply;
    expect(after.seq).toBe(saved.seq);
    engine.setEvents([saved]);
    while (engine.state.orders[order.id].status !== "delivered") engine.seek(engine.nextAt());
    expect(after.track!.steps.at(-1)!.at).toBe(engine.state.orders[order.id].deliveredAt);
  });

  it("answers the same for a wrong link and a malformed one", async () => {
    expect((await track("A".repeat(32))).status).toBe(404);
    expect((await track("../../etc/passwd")).status).toBe(404);
  });
});

describe("input", () => {
  it("rejects anything that does not match the schema", async () => {
    const a = new Visitor();
    await a.open();
    for (const bad of [
      { type: "close", segments: [], name: "x" }, { type: "close", segments: [199_999], name: "x" }, { type: "rain", on: "yes" },
      { type: "offline", courier: 40 }, { type: "speed", rate: 1000 }, { type: "drop table" }, { type: "rain", on: true, extra: 1 }, { type: "reopen", ref: 9 },
    ]) expect((await a.act(bad)).status, JSON.stringify(bad)).toBe(400);
    a.use();
    expect((await postEvent(post("/api/events", "{oops"))).status).toBe(400);
    expect((await postEvent(post("/api/events", " ".repeat(5_000)))).status).toBe(413);
    expect((await a.open()).events).toEqual([]);
  });

  it("rejects requests from other sites", async () => {
    const a = new Visitor();
    await a.open();
    a.use();
    const body = { action: { type: "rain", on: true }, at: ENTRY_TIME };
    expect((await postEvent(post("/api/events", body, { origin: "https://evil.test" }))).status).toBe(403);
    expect((await postEvent(post("/api/events", body, { "sec-fetch-site": "cross-site" }))).status).toBe(403);
    expect((await postEvent(post("/api/events", body, { "content-type": "text/plain" }))).status).toBe(415);
  });

  it("limits how much a visitor can do", async () => {
    const a = new Visitor();
    await a.open();
    const codes: number[] = [];
    for (let i = 0; i < 42; i++) codes.push((await a.act({ type: "rain", on: i % 2 === 0 })).status);
    expect(codes.slice(0, 40).every((c) => c === 201)).toBe(true);
    expect(codes.slice(40)).toEqual([429, 429]);
    const cities: number[] = [];
    for (let i = 0; i < 21; i++) { new Visitor().use(); cities.push((await postCity(post("/api/city", { fresh: true }))).status); }
    expect(cities.at(-1)).toBe(429);
  });

  it("does not trust the time sent by the browser", async () => {
    const a = new Visitor();
    await a.open();
    const e = await (await a.act({ type: "rain", on: true }, 21 * 3_600_000)).json();
    expect(Math.abs(e.at - ENTRY_TIME)).toBeLessThan(120_000);
  });
});
