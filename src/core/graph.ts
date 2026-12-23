/** Street classes, fastest first. Index is stored in the graph file. */
export const ROAD_CLASSES = ["trunk", "primary", "secondary", "tertiary", "residential", "service"] as const;

/** Average moving speed in metres per second for a motorcycle in the city. */
const SPEED_MPS = [12, 10, 9, 8, 6, 4] as const;
/** Time lost at each junction. */
const JUNCTION_MS = 1500;
/** Classes whose traffic collapses at rush hour. */
const ARTERIAL_MAX = 2;

export interface GraphFile {
  version: 1;
  /** Date of the OpenStreetMap extract. */
  extract: string;
  bbox: [number, number, number, number];
  /** Node coordinates in micro-degrees, delta encoded. */
  lon: number[];
  lat: number[];
  /** Segments: from node, to node, length in decimetres, class, name index, one-way flag. */
  a: number[];
  b: number[];
  len: number[];
  cls: number[];
  name: number[];
  oneway: number[];
  /** Inner shape points per segment: count, then flat delta-encoded lon/lat pairs. */
  shapeCount: number[];
  shape: number[];
  names: string[];
  /** Forbidden turns as [from edge, to edge] pairs, flattened. */
  banned: number[];
  /** Zone index of each node. */
  zone: number[];
  zones: string[];
  merchants: { name: string; kind: string; node: number }[];
  /** Nodes where a delivery can end. */
  homes: number[];
}

export interface Graph {
  nodeCount: number;
  edgeCount: number;
  lon: Int32Array;
  lat: Int32Array;
  /** Local planar coordinates in decimetres. */
  x: Int32Array;
  y: Int32Array;
  segA: Int32Array;
  segB: Int32Array;
  segLen: Int32Array;
  segClass: Uint8Array;
  segName: Int32Array;
  segOneway: Uint8Array;
  /** Outgoing edges per node (CSR). Edge id = segment * 2 + direction. */
  outStart: Int32Array;
  outEdges: Int32Array;
  inStart: Int32Array;
  inEdges: Int32Array;
  /** Free-flow travel time of each segment in ms. */
  baseMs: Int32Array;
  shapeStart: Int32Array;
  shapeLon: Int32Array;
  shapeLat: Int32Array;
  banned: Set<number>;
  names: string[];
  zone: Uint8Array;
  zones: string[];
  merchants: { name: string; kind: string; node: number }[];
  homes: number[];
  /** Lower-bound tables used by the A* heuristic. */
  landmarks: { from: Int32Array; to: Int32Array }[];
}

const undelta = (values: number[]): Int32Array => {
  const out = new Int32Array(values.length);
  let acc = 0;
  for (let i = 0; i < values.length; i++) out[i] = acc += values[i];
  return out;
};

export const edgeTo = (g: Graph, e: number) => (e & 1 ? g.segA[e >> 1] : g.segB[e >> 1]);
export const edgeFrom = (g: Graph, e: number) => (e & 1 ? g.segB[e >> 1] : g.segA[e >> 1]);

export function loadGraph(file: GraphFile): Graph {
  const lon = undelta(file.lon);
  const lat = undelta(file.lat);
  const n = lon.length;
  const m = file.a.length;
  const lon0 = Math.round(file.bbox[0] * 1e6);
  const lat0 = Math.round(file.bbox[1] * 1e6);
  // cos(14.61°) written as a constant: trigonometry may differ between browsers.
  const x = Int32Array.from(lon, (v) => Math.round((v - lon0) * 1.1131949 * 0.9676652));
  const y = Int32Array.from(lat, (v) => Math.round((v - lat0) * 1.1131949));

  const segA = Int32Array.from(file.a);
  const segB = Int32Array.from(file.b);
  const segLen = Int32Array.from(file.len);
  const segClass = Uint8Array.from(file.cls);
  const segOneway = Uint8Array.from(file.oneway);
  const baseMs = new Int32Array(m);
  for (let s = 0; s < m; s++) baseMs[s] = Math.round((segLen[s] * 100) / SPEED_MPS[segClass[s]]) + JUNCTION_MS;

  const outCount = new Int32Array(n + 1);
  const inCount = new Int32Array(n + 1);
  for (let s = 0; s < m; s++) {
    outCount[segA[s] + 1]++;
    inCount[segB[s] + 1]++;
    if (!segOneway[s]) {
      outCount[segB[s] + 1]++;
      inCount[segA[s] + 1]++;
    }
  }
  for (let i = 0; i < n; i++) {
    outCount[i + 1] += outCount[i];
    inCount[i + 1] += inCount[i];
  }
  const outEdges = new Int32Array(outCount[n]);
  const inEdges = new Int32Array(inCount[n]);
  const o = outCount.slice();
  const p = inCount.slice();
  for (let s = 0; s < m; s++) {
    outEdges[o[segA[s]]++] = s * 2;
    inEdges[p[segB[s]]++] = s * 2;
    if (!segOneway[s]) {
      outEdges[o[segB[s]]++] = s * 2 + 1;
      inEdges[p[segA[s]]++] = s * 2 + 1;
    }
  }

  const shapeStart = new Int32Array(m + 1);
  for (let s = 0; s < m; s++) shapeStart[s + 1] = shapeStart[s] + file.shapeCount[s];
  const shapeLon = new Int32Array(shapeStart[m]);
  const shapeLat = new Int32Array(shapeStart[m]);
  for (let s = 0, k = 0; s < m; s++) {
    let px = lon[segA[s]];
    let py = lat[segA[s]];
    for (let i = shapeStart[s]; i < shapeStart[s + 1]; i++) {
      shapeLon[i] = px += file.shape[k++];
      shapeLat[i] = py += file.shape[k++];
    }
  }

  const banned = new Set<number>();
  for (let i = 0; i < file.banned.length; i += 2) banned.add(file.banned[i] * m * 2 + file.banned[i + 1]);

  const g: Graph = {
    nodeCount: n, edgeCount: m * 2, lon, lat, x, y, segA, segB, segLen, segClass,
    segName: Int32Array.from(file.name), segOneway, outStart: outCount, outEdges, inStart: inCount, inEdges,
    baseMs, shapeStart, shapeLon, shapeLat, banned, names: file.names,
    zone: Uint8Array.from(file.zone), zones: file.zones, merchants: file.merchants, homes: file.homes, landmarks: [],
  };
  g.landmarks = buildLandmarks(g, 6);
  return g;
}

export interface Conditions {
  rain: boolean;
  rush: boolean;
  /** Closed segment ids. */
  closed: ReadonlySet<number>;
}

/** Multipliers never go below 100 %, so free-flow bounds stay valid for A*. */
export function segmentMs(g: Graph, s: number, c: Conditions): number {
  let pct = 100;
  if (c.rush) pct += g.segClass[s] <= ARTERIAL_MAX ? 80 : 20;
  if (c.rain) pct += 30;
  return Math.round((g.baseMs[s] * pct) / 100);
}

/** Shape of a directed edge as [lon, lat] in degrees, both ends included. */
export function edgeShape(g: Graph, e: number): [number, number][] {
  const s = e >> 1;
  const pts: [number, number][] = [[g.lon[g.segA[s]] / 1e6, g.lat[g.segA[s]] / 1e6]];
  for (let i = g.shapeStart[s]; i < g.shapeStart[s + 1]; i++) pts.push([g.shapeLon[i] / 1e6, g.shapeLat[i] / 1e6]);
  pts.push([g.lon[g.segB[s]] / 1e6, g.lat[g.segB[s]] / 1e6]);
  return e & 1 ? pts.reverse() : pts;
}

/** Min-heap over parallel arrays with a stable tie-break. */
export class Heap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size() { return this.keys.length; }
  clear() { this.keys.length = 0; this.vals.length = 0; }
  private less(i: number, j: number) {
    return this.keys[i] < this.keys[j] || (this.keys[i] === this.keys[j] && this.vals[i] < this.vals[j]);
  }
  private swap(i: number, j: number) {
    const k = this.keys[i]; this.keys[i] = this.keys[j]; this.keys[j] = k;
    const v = this.vals[i]; this.vals[i] = this.vals[j]; this.vals[j] = v;
  }
  push(key: number, val: number) {
    let i = this.keys.push(key) - 1;
    this.vals.push(val);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!this.less(i, up)) break;
      this.swap(i, up);
      i = up;
    }
  }
  pop(): number {
    const top = this.vals[0];
    const key = this.keys.pop()!;
    const val = this.vals.pop()!;
    if (this.keys.length) {
      this.keys[0] = key;
      this.vals[0] = val;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let best = i;
        if (l < this.keys.length && this.less(l, best)) best = l;
        if (r < this.keys.length && this.less(r, best)) best = r;
        if (best === i) break;
        this.swap(i, best);
        i = best;
      }
    }
    return top;
  }
}

const FAR = 0x3fffffff;

function dijkstra(g: Graph, source: number, backwards: boolean): Int32Array {
  const dist = new Int32Array(g.nodeCount).fill(FAR);
  const done = new Uint8Array(g.nodeCount);
  const heap = new Heap();
  dist[source] = 0;
  heap.push(0, source);
  const start = backwards ? g.inStart : g.outStart;
  const list = backwards ? g.inEdges : g.outEdges;
  while (heap.size) {
    const u = heap.pop();
    if (done[u]) continue;
    done[u] = 1;
    for (let i = start[u]; i < start[u + 1]; i++) {
      const e = list[i];
      const v = backwards ? edgeFrom(g, e) : edgeTo(g, e);
      const d = dist[u] + g.baseMs[e >> 1];
      if (d < dist[v]) {
        dist[v] = d;
        heap.push(d, v);
      }
    }
  }
  return dist;
}

/** Landmarks sit at the edge of the map: exact distances to them give tight lower bounds. */
function buildLandmarks(g: Graph, count: number) {
  const out: { from: Int32Array; to: Int32Array }[] = [];
  if (!g.nodeCount) return out;
  let next = 0;
  for (let i = 0; i < g.nodeCount; i++) if (g.x[i] + g.y[i] < g.x[next] + g.y[next]) next = i;
  const nearest = new Int32Array(g.nodeCount).fill(FAR);
  for (let k = 0; k < count; k++) {
    const mark = { from: dijkstra(g, next, false), to: dijkstra(g, next, true) };
    out.push(mark);
    let far = -1;
    for (let i = 0; i < g.nodeCount; i++) {
      const d = Math.min(mark.from[i], mark.to[i]);
      if (d < nearest[i]) nearest[i] = d;
      if (nearest[i] < FAR && nearest[i] > far) { far = nearest[i]; next = i; }
    }
  }
  return out;
}

/** Travel time that no route between the two nodes can beat. */
export function lowerBound(g: Graph, from: number, to: number): number {
  let best = 0;
  for (const m of g.landmarks) {
    if (m.to[from] < FAR && m.to[to] < FAR) best = Math.max(best, m.to[from] - m.to[to]);
    if (m.from[from] < FAR && m.from[to] < FAR) best = Math.max(best, m.from[to] - m.from[from]);
  }
  return best;
}
