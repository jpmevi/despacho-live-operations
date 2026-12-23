import type { Leg } from "./engine.ts";
import type { Graph } from "./graph.ts";

/** A ride as points with the time each one is reached. */
export interface Path {
  /** Flat lon/lat pairs in degrees. */
  pts: number[];
  at: number[];
}

/** Expands a leg into its street geometry, starting where the courier stood. */
export function legPath(g: Graph, leg: Leg): Path {
  const pts: number[] = [];
  const at: number[] = [];
  let begin = leg.startedAt;
  leg.edges.forEach((e, i) => {
    const s = e >> 1;
    const n = g.shapeStart[s + 1] - g.shapeStart[s];
    const point = (k: number): [number, number] => {
      const j = e & 1 ? n + 1 - k : k;
      if (j === 0) return [g.lon[g.segA[s]], g.lat[g.segA[s]]];
      if (j === n + 1) return [g.lon[g.segB[s]], g.lat[g.segB[s]]];
      return [g.shapeLon[g.shapeStart[s] + j - 1], g.shapeLat[g.shapeStart[s] + j - 1]];
    };
    const cum = [0];
    for (let k = 1; k <= n + 1; k++) {
      const [ax, ay] = point(k - 1);
      const [bx, by] = point(k);
      cum.push(cum[k - 1] + Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2));
    }
    const total = cum[n + 1] || 1;
    const skip = i === 0 ? leg.skip / 1000 : 0;
    const span = leg.ends[i] - begin;
    for (let k = 0; k <= n + 1; k++) {
      const share = cum[k] / total;
      if (share < skip) {
        const next = cum[k + 1] / total;
        if (next > skip) {
          const f = (skip - share) / (next - share);
          const [ax, ay] = point(k);
          const [bx, by] = point(k + 1);
          pts.push((ax + (bx - ax) * f) / 1e6, (ay + (by - ay) * f) / 1e6);
          at.push(begin);
        }
        continue;
      }
      if (k === 0 && pts.length) continue;
      const [px, py] = point(k);
      pts.push(px / 1e6, py / 1e6);
      at.push(begin + ((share - skip) / Math.max(0.001, 1 - skip)) * span);
    }
    begin = leg.ends[i];
  });
  return { pts, at };
}

export interface Spot {
  lon: number;
  lat: number;
  /** Direction of travel in radians, 0 = east, counter-clockwise. */
  heading: number;
  /** Index of the last point already passed. */
  index: number;
}

/** Position on a path at time t. Writes into `out` so animation frames allocate nothing. */
export function spotAt(p: Path, t: number, out: Spot): Spot {
  const n = p.at.length;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (p.at[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  const i = Math.min(lo, n - 2);
  if (n < 2) {
    out.lon = p.pts[0]; out.lat = p.pts[1]; out.index = 0;
    return out;
  }
  const f = Math.max(0, Math.min(1, (t - p.at[i]) / Math.max(1, p.at[i + 1] - p.at[i])));
  const dx = p.pts[i * 2 + 2] - p.pts[i * 2];
  const dy = p.pts[i * 2 + 3] - p.pts[i * 2 + 1];
  out.lon = p.pts[i * 2] + dx * f;
  out.lat = p.pts[i * 2 + 1] + dy * f;
  if (dx || dy) out.heading = Math.atan2(dy, dx * 0.9677);
  out.index = i;
  return out;
}
