import { currentEdge, type Engine } from "@/core/engine.ts";
import type { CityEvent } from "@/core/events.ts";
import { edgeShape, type Graph } from "@/core/graph.ts";
import type { Street } from "./protocol.ts";

const TARGET_DM = 4_500;

/** Grows a stretch of about 450 m along one named street, both carriageways included. */
export function stretch(g: Graph, seed: number, max = 24): number[] {
  const name = g.segName[seed];
  const out = [seed];
  if (!name) return out;
  const taken = new Set(out);
  let length = g.segLen[seed];
  const ends = [g.segA[seed], g.segB[seed]];
  for (let guard = 0; guard < 60 && length < TARGET_DM && out.length < max; guard++) {
    const side = guard % 2;
    const node = ends[side];
    let next = -1;
    for (const [start, list] of [[g.outStart, g.outEdges], [g.inStart, g.inEdges]] as const) {
      for (let i = start[node]; i < start[node + 1]; i++) {
        const s = list[i] >> 1;
        if (g.segName[s] === name && !taken.has(s) && (next < 0 || s < next)) next = s;
      }
    }
    if (next < 0) { if (guard > 30) break; continue; }
    taken.add(next);
    out.push(next);
    length += g.segLen[next];
    ends[side] = g.segA[next] === node ? g.segB[next] : g.segA[next];
  }
  return out;
}

/** How many riders have this street ahead of them. */
function riders(e: Engine, segments: ReadonlySet<number>): number {
  let n = 0;
  for (const c of e.state.couriers) {
    if (!c.leg || !c.stops.length) continue;
    const i = currentEdge(c.leg, e.state.now);
    if (c.leg.edges.some((x, k) => k > i && segments.has(x >> 1))) n++;
  }
  return n;
}

function describe(e: Engine, segments: number[]): Street {
  const { g } = e;
  const mid = edgeShape(g, segments[0] * 2);
  const [lon, lat] = mid[mid.length >> 1];
  return { segments, name: g.names[g.segName[segments[0]]], center: { lon, lat }, riders: riders(e, new Set(segments)) };
}

/**
 * The street whose closure would disturb the city most right now. Candidates come
 * from the routes in progress; each one is really closed on a rehearsal of the
 * same city, its consequences are counted, and everything is taken back.
 */
export function busiestStreet(e: Engine, events: readonly CityEvent[]): Street | null {
  const { g, state } = e;
  const now = state.now;
  const shut = new Set(state.closures.flatMap((c) => c.segments));
  const count = new Map<number, number>();
  for (const c of state.couriers) {
    if (!c.leg || !c.stops.length) continue;
    const i = currentEdge(c.leg, now);
    // Streets right at the destination would leave the door without access.
    c.leg.edges.slice(i + 2, -2).forEach((x) => count.set(x >> 1, (count.get(x >> 1) ?? 0) + 1));
  }
  const tried = new Set<number>();
  const options: Street[] = [];
  for (const [s] of [...count].filter(([s]) => g.segName[s] && !shut.has(s)).sort((a, b) => b[1] - a[1] || g.segClass[a[0]] - g.segClass[b[0]] || a[0] - b[0])) {
    if (tried.has(s)) continue;
    const segments = stretch(g, s).filter((x) => !shut.has(x));
    segments.forEach((x) => tried.add(x));
    options.push(describe(e, segments));
    if (options.length === 14) break;
  }
  let best: Street | null = null;
  let most = -1;
  for (const street of options) {
    e.setEvents([...events, { type: "close", segments: street.segments, name: street.name, seq: Number.MAX_SAFE_INTEGER, at: now, wall: 0 }]);
    e.seek(now);
    const entry = e.state.log.at(-1);
    if (entry?.kind !== "impact") continue;
    let score = entry.moved.length * 4;
    for (const r of entry.rerouted) {
      const minutes = (r.after - r.before) / 60_000;
      // A door without access is a dead end for a demonstration, not a detour.
      score += minutes > 600 ? -8 : minutes >= 1 ? 3 + Math.min(4, minutes) : 1;
    }
    if (score > most) { most = score; best = street; }
  }
  e.setEvents(events);
  e.seek(now);
  return best;
}

/** The street under a point of the map, within about 60 m. */
export function streetAt(e: Engine, lon: number, lat: number): Street | null {
  const { g } = e;
  let best = -1;
  let gap = 60 ** 2;
  const kx = 107_550;
  const ky = 111_320;
  for (let s = 0; s < g.segA.length; s++) {
    const roughly = Math.abs(g.lat[g.segA[s]] / 1e6 - lat) * ky - g.segLen[s] / 10;
    if (roughly > 60) continue;
    const pts = edgeShape(g, s * 2);
    for (let i = 1; i < pts.length; i++) {
      const ax = (pts[i - 1][0] - lon) * kx, ay = (pts[i - 1][1] - lat) * ky;
      const bx = (pts[i][0] - lon) * kx, by = (pts[i][1] - lat) * ky;
      const len = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const f = Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / len));
      const d = (ax + (bx - ax) * f) ** 2 + (ay + (by - ay) * f) ** 2;
      if (d < gap) { gap = d; best = s; }
    }
  }
  return best < 0 ? null : describe(e, stretch(g, best));
}
