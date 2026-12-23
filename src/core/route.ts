import { edgeTo, Heap, lowerBound, segmentMs, type Conditions, type Graph } from "./graph.ts";

/** Turning around in the middle of the street is allowed, but it costs time. */
const U_TURN_MS = 20_000;

export interface Route {
  edges: number[];
  ms: number;
}

/**
 * A* over directed edges. Searching edges instead of nodes makes turn
 * restrictions and U-turns part of the cost, not a repair made afterwards.
 */
export class Router {
  private readonly best: Int32Array;
  private readonly prev: Int32Array;
  private readonly seen: Int32Array;
  private readonly done: Int32Array;
  private readonly bound: Int32Array;
  private readonly boundRun: Int32Array;
  private readonly heap = new Heap();
  private run = 0;
  /** Edges expanded by the last search. */
  expanded = 0;

  readonly g: Graph;

  constructor(g: Graph) {
    this.g = g;
    this.best = new Int32Array(g.edgeCount);
    this.prev = new Int32Array(g.edgeCount);
    this.seen = new Int32Array(g.edgeCount);
    this.done = new Int32Array(g.edgeCount);
    this.bound = new Int32Array(g.nodeCount);
    this.boundRun = new Int32Array(g.nodeCount);
  }

  private h(node: number, target: number): number {
    if (this.boundRun[node] !== this.run) {
      this.boundRun[node] = this.run;
      this.bound[node] = lowerBound(this.g, node, target);
    }
    return this.bound[node];
  }

  /** Fastest legal route, or null when the target cannot be reached. */
  find(from: number, to: number, c: Conditions, arrivingBy = -1): Route | null {
    if (from === to) return { edges: [], ms: 0 };
    const { g, best, prev, seen, done, heap } = this;
    const run = ++this.run;
    heap.clear();
    this.expanded = 0;

    const relax = (node: number, via: number, cost: number, parent = via) => {
      for (let i = g.outStart[node]; i < g.outStart[node + 1]; i++) {
        const e = g.outEdges[i];
        const s = e >> 1;
        if (c.closed.has(s) || done[e] === run) continue;
        if (via >= 0 && g.banned.has(via * g.edgeCount + e)) continue;
        const total = cost + segmentMs(g, s, c) + (via >= 0 && (via ^ 1) === e ? U_TURN_MS : 0);
        if (seen[e] === run && best[e] <= total) continue;
        seen[e] = run;
        best[e] = total;
        prev[e] = parent;
        heap.push(total + this.h(edgeTo(g, e), to), e);
      }
    };

    relax(from, arrivingBy, 0, -1);
    while (heap.size) {
      const e = heap.pop();
      if (done[e] === run) continue;
      done[e] = run;
      this.expanded++;
      const node = edgeTo(g, e);
      if (node === to) {
        const edges = [e];
        for (let p = prev[e]; p >= 0; p = prev[p]) edges.push(p);
        return { edges: edges.reverse(), ms: best[e] };
      }
      relax(node, e, best[e]);
    }
    return null;
  }
}
