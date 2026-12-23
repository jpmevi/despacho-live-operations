/**
 * Turns one Overpass extract into the two files the app ships:
 *   public/map/graph.json  street graph used by the router and the simulation
 *   public/map/base.json   GeoJSON drawn by MapLibre
 *
 *   npm run map:build -- data/raw/guatemala.json
 *
 * Street geometry, names, directions and turn restrictions come from
 * OpenStreetMap. Only the shops are invented, and they sit on real corners.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROAD_CLASSES, type GraphFile } from "../src/core/graph.ts";
import { hash } from "../src/core/random.ts";

interface Pt { lat: number; lon: number }
interface Way { type: "way"; id: number; nodes: number[]; geometry: Pt[]; tags?: Record<string, string> }
interface Node { type: "node"; id: number; lat: number; lon: number; tags?: Record<string, string> }
interface Relation { type: "relation"; id: number; members: { type: string; ref: number; role: string; geometry?: Pt[] }[]; tags?: Record<string, string> }
export interface Overpass { osm3s?: { timestamp_osm_base?: string }; elements: (Way | Node | Relation)[] }

const CLASS: Record<string, number> = {
  motorway: 0, motorway_link: 0, trunk: 0, trunk_link: 0, primary: 1, primary_link: 1, secondary: 2, secondary_link: 2,
  tertiary: 3, tertiary_link: 3, residential: 4, unclassified: 4, living_street: 4,
};

const KINDS: [string, string[]][] = [
  ["pollo", ["Pollo La Ceiba", "Asados Don Tello", "Brasas del Valle", "Pollo Tres Volcanes"]],
  ["tacos", ["Taquería El Comalito", "Tacos Doña Lupe", "La Tortilla Azul", "Tacos del Portal"]],
  ["cafe", ["Café Barranco", "Tostaduría Jade", "Café Media Luna", "La Cafetera Roja"]],
  ["farmacia", ["Farmacia Santa Inés", "Farmacia del Sur", "Botica Los Cedros"]],
  ["pizza", ["Pizzería Horno Viejo", "Pizza Avenida", "La Pizzería de Nico"]],
  ["super", ["Abarrotes La Esquina", "Mercadito Verde", "Tienda Las Flores", "Despensa Maíz"]],
  ["comida", ["Cocina de Marta", "Pepián y Punto", "Caldos El Fogón", "Sopas La Abuela", "Kak'ik Casa"]],
  ["panaderia", ["Panadería San Judas", "Pan de Yemas", "Champurradas Lola"]],
];

/** Area covered by the couriers: west, south, east, north. */
export const SERVICE_AREA: [number, number, number, number] = [-90.555, 14.578, -90.475, 14.643];

const usable = (t: Record<string, string>) =>
  t.highway in CLASS && t.area !== "yes" && t.access !== "private" && t.access !== "no" &&
  t.motor_vehicle !== "no" && t.motor_vehicle !== "private" && t.construction === undefined;

const metres = (a: Pt, b: Pt) => {
  const k = Math.PI / 180;
  const x = (b.lon - a.lon) * k * Math.cos(((a.lat + b.lat) / 2) * k);
  return Math.hypot(x, (b.lat - a.lat) * k) * 6_371_000;
};

/** Douglas-Peucker with a tolerance in metres. */
function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const len = metres(a, b);
  let far = 0;
  let at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const da = metres(a, pts[i]);
    const db = metres(b, pts[i]);
    const p = (len + da + db) / 2;
    const d = len < 0.5 ? da : (2 * Math.sqrt(Math.max(0, p * (p - len) * (p - da) * (p - db)))) / len;
    if (d > far) { far = d; at = i; }
  }
  if (far <= tol) return [a, b];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}

const delta = (v: number[]) => v.map((x, i) => (i ? x - v[i - 1] : x));
const round = (v: number, d = 5) => Number(v.toFixed(d));

export function buildMap(data: Overpass, bbox: [number, number, number, number]) {
  const inside = (p: Pt) => p.lon >= bbox[0] && p.lon <= bbox[2] && p.lat >= bbox[1] && p.lat <= bbox[3];
  const ways = data.elements.filter((e): e is Way => e.type === "way" && !!e.geometry);
  const streets = ways.filter((w) => w.tags && usable(w.tags));

  // Junctions: nodes shared by several streets, or where a street ends.
  const uses = new Map<number, number>();
  for (const w of streets) w.nodes.forEach((n, i) => uses.set(n, (uses.get(n) ?? 0) + (i === 0 || i === w.nodes.length - 1 ? 2 : 1)));

  interface Seg { a: number; b: number; pts: Pt[]; way: number; cls: number; name: string; oneway: boolean; bridge: boolean }
  let segs: Seg[] = [];
  const at = new Map<number, Pt>();
  for (const w of streets) {
    const t = w.tags!;
    const back = t.oneway === "-1";
    const oneway = back || ["yes", "1", "true"].includes(t.oneway ?? "") ||
      (t.oneway !== "no" && (t.junction === "roundabout" || t.junction === "circular" || t.highway === "motorway"));
    const nodes = back ? w.nodes.slice().reverse() : w.nodes;
    const geo = back ? w.geometry.slice().reverse() : w.geometry;
    let start = 0;
    for (let i = 1; i < nodes.length; i++) {
      if ((uses.get(nodes[i]) ?? 0) < 2 && i < nodes.length - 1) continue;
      const pts = geo.slice(start, i + 1);
      if (pts.every((p) => p && inside(p)) && nodes[start] !== nodes[i]) {
        at.set(nodes[start], pts[0]);
        at.set(nodes[i], pts[pts.length - 1]);
        segs.push({ a: nodes[start], b: nodes[i], pts, way: w.id, cls: CLASS[t.highway], name: t.name ?? t.ref ?? "", oneway, bridge: !!t.bridge });
      }
      start = i;
    }
  }

  // Keep the largest set of junctions that can all reach each other.
  const keep = largestComponent(segs);
  segs = segs.filter((s) => keep.has(s.a) && keep.has(s.b));

  const ids = [...keep].filter((n) => at.has(n)).sort((p, q) => at.get(p)!.lat - at.get(q)!.lat || at.get(p)!.lon - at.get(q)!.lon);
  const index = new Map(ids.map((n, i) => [n, i]));
  const names: string[] = [""];
  const nameIndex = new Map([["", 0]]);
  const nameOf = (s: string) => {
    let i = nameIndex.get(s);
    if (i === undefined) { i = names.push(s) - 1; nameIndex.set(s, i); }
    return i;
  };

  const micro = (v: number) => Math.round(v * 1e6);
  const shape: number[] = [];
  const shapeCount: number[] = [];
  const lens: number[] = [];
  const shapes: Pt[][] = [];
  for (const s of segs) {
    let len = 0;
    for (let i = 1; i < s.pts.length; i++) len += metres(s.pts[i - 1], s.pts[i]);
    lens.push(Math.max(1, Math.round(len * 10)));
    const pts = simplify(s.pts, 1.5);
    shapes.push(pts);
    shapeCount.push(pts.length - 2);
    let [px, py] = [micro(pts[0].lon), micro(pts[0].lat)];
    for (const p of pts.slice(1, -1)) {
      shape.push(micro(p.lon) - px, micro(p.lat) - py);
      [px, py] = [micro(p.lon), micro(p.lat)];
    }
  }

  // Turn restrictions that go through one junction.
  const banned: number[] = [];
  const byWay = new Map<number, number[]>();
  segs.forEach((s, i) => byWay.set(s.way, [...(byWay.get(s.way) ?? []), i]));
  for (const r of data.elements) {
    if (r.type !== "relation" || r.tags?.type !== "restriction") continue;
    const kind = r.tags.restriction ?? "";
    if (!/^(no|only)_/.test(kind)) continue;
    const from = r.members.find((m) => m.role === "from")?.ref;
    const to = r.members.find((m) => m.role === "to")?.ref;
    const via = r.members.find((m) => m.role === "via" && m.type === "node")?.ref;
    if (from === undefined || to === undefined || via === undefined) continue;
    const arriving = (byWay.get(from) ?? []).flatMap((i) => [...(segs[i].b === via ? [i * 2] : []), ...(segs[i].a === via && !segs[i].oneway ? [i * 2 + 1] : [])]);
    const leaving = segs.flatMap((s, i) => [...(s.a === via ? [{ e: i * 2, way: s.way }] : []), ...(s.b === via && !s.oneway ? [{ e: i * 2 + 1, way: s.way }] : [])]);
    for (const f of arriving) {
      for (const l of leaving) {
        if ((f ^ 1) === l.e) continue;
        if (kind.startsWith("no_") ? l.way === to : l.way !== to && leaving.some((x) => x.way === to)) banned.push(f, l.e);
      }
    }
  }

  // Zones: nearest named place, preferring the official "Zona N".
  const places = data.elements.filter((e): e is Node => e.type === "node" && !!e.tags?.place && !!e.tags.name);
  const zonal = places.filter((p) => /^zona\s*\d+/i.test(p.tags!.name));
  const seeds = zonal.length >= 3 ? zonal : places;
  const zones = [...new Set(seeds.map((p) => p.tags!.name))];
  if (!zones.length) zones.push("Centro");
  const areas = zoneAreas(data);
  const zoneOf = (p: Pt) => {
    for (const a of areas) if (contains(a.ring, p)) {
      if (!zones.includes(a.name)) zones.push(a.name);
      return zones.indexOf(a.name);
    }
    let best = 0;
    let d = Infinity;
    for (const s of seeds) { const m = metres(s, p); if (m < d) { d = m; best = zones.indexOf(s.tags!.name); } }
    return best;
  };
  const rawZone = ids.map((n) => zoneOf(at.get(n)!));
  const usedZones = [...new Set(rawZone)].sort((a, b) => zones[a].localeCompare(zones[b], "es", { numeric: true }));
  const zone = rawZone.map((z) => usedZones.indexOf(z));

  const classes = ids.map(() => new Set<number>());
  segs.forEach((s) => { classes[index.get(s.a)!].add(s.cls); classes[index.get(s.b)!].add(s.cls); });
  const margin = 0.0025;
  const central = (i: number) => {
    const p = at.get(ids[i])!;
    return p.lon > bbox[0] + margin && p.lon < bbox[2] - margin && p.lat > bbox[1] + margin && p.lat < bbox[3] - margin;
  };
  const homes = ids.map((_, i) => i).filter((i) => central(i) && classes[i].has(4) && !classes[i].has(0));
  const corners = ids.map((_, i) => i).filter((i) => central(i) && (classes[i].has(3) || classes[i].has(2)) && !classes[i].has(0));
  const merchants: GraphFile["merchants"] = [];
  const pool = corners.length ? corners : homes;
  for (const [k, [kind, list]] of KINDS.entries()) {
    for (const [j, name] of list.entries()) {
      // Farthest of a few seeded draws, so shops spread over the whole area.
      let node = pool[0];
      let gap = -1;
      for (let t = 0; t < 12; t++) {
        const c = pool[hash(7, k * 100 + j, t) % pool.length];
        const d = Math.min(1e9, ...merchants.map((m) => metres(at.get(ids[m.node])!, at.get(ids[c])!)));
        if (d > gap) { gap = d; node = c; }
      }
      merchants.push({ name, kind, node });
    }
  }

  const graph: GraphFile = {
    version: 1, extract: data.osm3s?.timestamp_osm_base?.slice(0, 10) ?? "", bbox,
    lon: delta(ids.map((n) => micro(at.get(n)!.lon))), lat: delta(ids.map((n) => micro(at.get(n)!.lat))),
    a: segs.map((s) => index.get(s.a)!), b: segs.map((s) => index.get(s.b)!), len: lens, cls: segs.map((s) => s.cls),
    name: segs.map((s) => nameOf(s.name)), oneway: segs.map((s) => (s.oneway ? 1 : 0)),
    shapeCount, shape, names, banned, zone, zones: usedZones.map((z) => zones[z]), merchants, homes,
  };
  return { graph, base: baseLayer(data, ways, bbox, areas.length ? zoneLabels(areas, inside) : seeds.map((p) => ({ name: p.tags!.name, lat: p.lat, lon: p.lon }))) };
}

function largestComponent(segs: { a: number; b: number; oneway: boolean }[]): Set<number> {
  const out = new Map<number, number[]>();
  const into = new Map<number, number[]>();
  const add = (m: Map<number, number[]>, k: number, v: number) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
  for (const s of segs) {
    add(out, s.a, s.b); add(into, s.b, s.a);
    if (!s.oneway) { add(out, s.b, s.a); add(into, s.a, s.b); }
  }
  const nodes = [...new Set(segs.flatMap((s) => [s.a, s.b]))];
  const order: number[] = [];
  const seen = new Set<number>();
  for (const root of nodes) {
    if (seen.has(root)) continue;
    seen.add(root);
    const stack: [number, number][] = [[root, 0]];
    while (stack.length) {
      const top = stack[stack.length - 1];
      const next = (out.get(top[0]) ?? [])[top[1]++];
      if (next === undefined) { order.push(top[0]); stack.pop(); } else if (!seen.has(next)) { seen.add(next); stack.push([next, 0]); }
    }
  }
  let best = new Set<number>();
  const taken = new Set<number>();
  for (const root of order.reverse()) {
    if (taken.has(root)) continue;
    const comp = new Set([root]);
    taken.add(root);
    const stack = [root];
    while (stack.length) for (const v of into.get(stack.pop()!) ?? []) if (!taken.has(v)) { taken.add(v); comp.add(v); stack.push(v); }
    if (comp.size > best.size) best = comp;
  }
  return best;
}

/** Joins the outer members of a boundary into one ring. */
function ringOf(r: Relation): Pt[] | null {
  const parts = r.members.filter((m) => m.type === "way" && m.role !== "inner" && m.geometry?.length).map((m) => m.geometry!.filter(Boolean).slice());
  if (!parts.length) return null;
  const same = (a: Pt, b: Pt) => a.lat === b.lat && a.lon === b.lon;
  const ring = parts.shift()!;
  while (parts.length) {
    const end = ring[ring.length - 1];
    const i = parts.findIndex((p) => p.length && (same(p[0], end) || same(p[p.length - 1], end)));
    if (i < 0) break;
    const p = parts.splice(i, 1)[0];
    ring.push(...(same(p[0], end) ? p : p.reverse()).slice(1));
  }
  return ring.length > 3 && same(ring[0], ring[ring.length - 1]) ? ring : null;
}

function zoneAreas(data: Overpass) {
  const out: { name: string; ring: Pt[] }[] = [];
  for (const e of data.elements) {
    if (e.type !== "relation" || e.tags?.boundary !== "administrative" || !/^zona\s*\d+$/i.test(e.tags.name ?? "")) continue;
    const ring = ringOf(e);
    if (ring) out.push({ name: e.tags.name, ring });
  }
  return out;
}

/** One label per zone, at the visible point that lies deepest inside it. */
function zoneLabels(areas: { name: string; ring: Pt[] }[], inside: (p: Pt) => boolean) {
  const out: ({ name: string } & Pt)[] = [];
  for (const { name, ring } of areas) {
    const lat = ring.map((p) => p.lat);
    const lon = ring.map((p) => p.lon);
    const [s, n, w, e] = [Math.min(...lat), Math.max(...lat), Math.min(...lon), Math.max(...lon)];
    let best: Pt | null = null;
    let depth = 120;
    for (let i = 1; i < 40; i++) for (let j = 1; j < 40; j++) {
      const p = { lat: s + ((n - s) * i) / 40, lon: w + ((e - w) * j) / 40 };
      if (!inside(p) || !contains(ring, p)) continue;
      const d = Math.min(...ring.map((q) => metres(p, q)));
      if (d > depth) { depth = d; best = p; }
    }
    if (best) out.push({ name, ...best });
  }
  return out;
}

function contains(ring: Pt[], p: Pt) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i], ring[j]];
    if (a.lat > p.lat !== b.lat > p.lat && p.lon < ((b.lon - a.lon) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lon) hit = !hit;
  }
  return hit;
}

const areaKind = (t: Record<string, string>): string | null => {
  if (t.natural === "water") return "water";
  if (["wood", "scrub", "grassland"].includes(t.natural) || ["forest"].includes(t.landuse)) return "wood";
  if (["park", "garden", "golf_course", "nature_reserve", "pitch"].includes(t.leisure) || ["grass", "recreation_ground", "cemetery", "village_green", "meadow"].includes(t.landuse)) return "park";
  if (["runway", "apron", "aerodrome", "taxiway"].includes(t.aeroway)) return t.aeroway === "aerodrome" ? "airport" : t.aeroway === "apron" ? "airport" : null;
  return null;
};

function baseLayer(data: Overpass, ways: Way[], bbox: [number, number, number, number], labels: ({ name: string } & Pt)[]) {
  type Feature = { type: "Feature"; properties: Record<string, string | number>; geometry: { type: string; coordinates: unknown } };
  const features: Feature[] = [];
  const line = (pts: Pt[], tol: number) => simplify(pts, tol).map((p) => [round(p.lon), round(p.lat)]);
  const near = (p: Pt) => p.lon > bbox[0] - 0.004 && p.lon < bbox[2] + 0.004 && p.lat > bbox[1] - 0.004 && p.lat < bbox[3] + 0.004;
  // Neighbouring pieces of the same street are joined: fewer features, longer labels.
  const groups = new Map<string, Pt[][]>();
  for (const w of ways) {
    const t = w.tags ?? {};
    const pts = w.geometry.filter(Boolean);
    if (t.highway in CLASS && t.area !== "yes") {
      const key = `${CLASS[t.highway]}|${t.name ?? ""}`;
      groups.set(key, [...(groups.get(key) ?? []), pts]);
    } else if (t.aeroway === "runway") {
      features.push({ type: "Feature", properties: { k: "runway" }, geometry: { type: "LineString", coordinates: line(pts, 3) } });
    } else if (t.waterway === "river" || t.waterway === "stream") {
      features.push({ type: "Feature", properties: { k: "river" }, geometry: { type: "LineString", coordinates: line(pts, 5) } });
    } else {
      const k = areaKind(t);
      if (k && pts.length > 3 && w.nodes[0] === w.nodes[w.nodes.length - 1]) {
        const props: Record<string, string> = t.name && k !== "wood" ? { k, name: t.name } : { k };
        features.push({ type: "Feature", properties: props, geometry: { type: "Polygon", coordinates: [line(pts, 3)] } });
      }
    }
  }
  for (const r of data.elements) {
    if (r.type !== "relation" || !r.tags || r.tags.type !== "multipolygon") continue;
    const k = areaKind(r.tags);
    const ring = k ? ringOf(r) : null;
    if (k && ring) features.push({ type: "Feature", properties: { k }, geometry: { type: "Polygon", coordinates: [line(ring, 4)] } });
  }
  for (const [key, parts] of groups) {
    const [cls, name] = [Number(key.split("|")[0]), key.slice(key.indexOf("|") + 1)];
    const lines = join2(parts).filter((p) => p.some(near)).map((p) => line(p, 2));
    if (!lines.length) continue;
    features.push({ type: "Feature", properties: name ? { k: "road", c: cls, name } : { k: "road", c: cls }, geometry: { type: "MultiLineString", coordinates: lines } });
  }
  for (const p of labels) if (near(p)) features.push({ type: "Feature", properties: { k: "zone", name: p.name }, geometry: { type: "Point", coordinates: [round(p.lon), round(p.lat)] } });
  return { type: "FeatureCollection", features };
}

function join2(parts: Pt[][]): Pt[][] {
  const key = (p: Pt) => `${p.lat},${p.lon}`;
  const out = parts.map((p) => p.slice());
  for (let i = 0; i < out.length; i++) {
    for (;;) {
      const end = key(out[i][out[i].length - 1]);
      const j = out.findIndex((p, k) => k > i && key(p[0]) === end);
      if (j < 0) break;
      out[i].push(...out[j].slice(1));
      out.splice(j, 1);
    }
  }
  return out;
}

if (process.argv[1]?.endsWith("build-map.ts")) {
  const input = process.argv[2] ?? "data/raw/guatemala.json";
  const outDir = process.argv[3] ?? "public/map";
  const { graph, base } = buildMap(JSON.parse(readFileSync(input, "utf8")) as Overpass, SERVICE_AREA);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "graph.json"), JSON.stringify(graph));
  writeFileSync(join(outDir, "base.json"), JSON.stringify(base));
  console.log(`${graph.lon.length} junctions, ${graph.a.length} streets (${ROAD_CLASSES.map((c, i) => `${c} ${graph.cls.filter((x) => x === i).length}`).join(", ")}), ${graph.oneway.filter(Boolean).length} one-way, ${graph.banned.length / 2} banned turns, zones: ${graph.zones.join(", ")}`);
}
