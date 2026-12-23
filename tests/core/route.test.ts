import { describe, expect, it } from "vitest";
import { edgeFrom, edgeTo, Heap, loadGraph, segmentMs, type Conditions } from "@/core/graph.ts";
import { pick } from "@/core/random.ts";
import { Router } from "@/core/route.ts";
import { buildMap } from "../../scripts/build-map.ts";
import { gridCity } from "../fixtures/grid.ts";

const { graph: file } = buildMap(gridCity(), [-90.535, 14.58, -90.488, 14.648]);
const g = loadGraph(file);
const open: Conditions = { rain: false, rush: false, closed: new Set() };

/** Plain Dijkstra over directed edges, written without any shortcut. */
function reference(from: number, to: number, c: Conditions): number {
  const best = new Map<number, number>();
  const heap = new Heap();
  const relax = (node: number, via: number, cost: number) => {
    for (let i = g.outStart[node]; i < g.outStart[node + 1]; i++) {
      const e = g.outEdges[i];
      if (c.closed.has(e >> 1) || (via >= 0 && g.banned.has(via * g.edgeCount + e))) continue;
      const t = cost + segmentMs(g, e >> 1, c) + (via >= 0 && (via ^ 1) === e ? 20_000 : 0);
      if (t < (best.get(e) ?? Infinity)) { best.set(e, t); heap.push(t, e); }
    }
  };
  relax(from, -1, 0);
  while (heap.size) {
    const e = heap.pop();
    if (edgeTo(g, e) === to) return best.get(e)!;
    relax(edgeTo(g, e), e, best.get(e)!);
  }
  return Infinity;
}

describe("routes", () => {
  const router = new Router(g);
  const pairs = Array.from({ length: 60 }, (_, i) => [pick(11, 1, i, g.nodeCount), pick(11, 2, i, g.nodeCount)]).filter(([a, b]) => a !== b);

  it("finds the fastest route, like an exhaustive search", () => {
    for (const c of [open, { ...open, rain: true }, { ...open, rush: true }]) {
      for (const [a, b] of pairs) expect(router.find(a, b, c)!.ms).toBe(reference(a, b, c));
    }
  });

  it("is connected and never rides a one-way street backwards", () => {
    for (const [a, b] of pairs) {
      const { edges } = router.find(a, b, open)!;
      expect(edgeFrom(g, edges[0])).toBe(a);
      expect(edgeTo(g, edges[edges.length - 1])).toBe(b);
      edges.forEach((e, i) => {
        if (i) expect(edgeFrom(g, e)).toBe(edgeTo(g, edges[i - 1]));
        if (e & 1) expect(g.segOneway[e >> 1]).toBe(0);
      });
    }
  });

  it("avoids closed streets and still finds the best detour", () => {
    let changed = 0;
    for (const [a, b] of pairs) {
      const before = router.find(a, b, open)!;
      const shut = new Set([before.edges[before.edges.length >> 1] >> 1]);
      const after = router.find(a, b, { ...open, closed: shut });
      const expected = reference(a, b, { ...open, closed: shut });
      if (!after) { expect(expected).toBe(Infinity); continue; }
      expect(after.edges.some((e) => shut.has(e >> 1))).toBe(false);
      expect(after.ms).toBe(expected);
      if (after.ms > before.ms) changed++;
    }
    expect(changed).toBeGreaterThan(5);
  });

  it("reports when no street leads there", () => {
    const target = 400;
    const closed = new Set<number>();
    for (let i = g.inStart[target]; i < g.inStart[target + 1]; i++) closed.add(g.inEdges[i] >> 1);
    expect(router.find(0, target, { ...open, closed })).toBeNull();
  });

  it("obeys turn restrictions", () => {
    const [a, b] = pairs[0];
    const { edges } = router.find(a, b, open)!;
    const strict = { ...g, banned: new Set([edges[0] * g.edgeCount + edges[1]]) };
    const after = new Router(strict).find(a, b, open)!;
    after.edges.forEach((e, i) => { if (i) expect(strict.banned.has(after.edges[i - 1] * g.edgeCount + e)).toBe(false); });
    expect(after.ms).toBeGreaterThanOrEqual(router.find(a, b, open)!.ms);
  });

  it("expands a small part of the map", () => {
    let total = 0;
    for (const [a, b] of pairs) { router.find(a, b, open); total += router.expanded; }
    expect(total / pairs.length).toBeLessThan(g.edgeCount / 8);
  });
});
