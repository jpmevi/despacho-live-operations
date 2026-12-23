import type { Map as MapLibre } from "maplibre-gl";
import { spotAt, type Path, type Spot } from "@/core/path.ts";
import { CAUTION, FONT, INK, LATE, PAPER, ROUTE } from "./theme.ts";

export interface Point { lon: number; lat: number }
export type Shape = "full" | "empty" | "stop" | "off";

export interface Rider extends Point {
  id: number;
  path: Path | null;
  shape: Shape;
  late: boolean;
  dim: boolean;
  /** False for riders without an order: they are drawn smaller and without a route. */
  busy: boolean;
  name: string;
}
export interface Pin extends Point {
  kind: "door" | "shop";
  late: boolean;
  strong: boolean;
  label?: string;
}
export interface Closure { seq: number; name: string; lines: [number, number][][] }
/** Short notes next to a rider after something changed. */
export interface Flag { rider: number; text: string; late: boolean }
export interface Scene {
  riders: Rider[];
  pins: Pin[];
  closures: Closure[];
  selected: number | null;
  target: number | null;
  flags: Flag[];
  handovers: { from: number; to: number; text: string }[];
  /** Grows when the city was disturbed: only then old routes are kept on screen for a moment. */
  change: number;
}
export const NO_SCENE: Scene = { riders: [], pins: [], closures: [], selected: null, target: null, flags: [], handovers: [], change: 0 };

export const AREA = { west: -90.555, south: 14.578, east: -90.475, north: 14.643 };
const LAT = Math.PI / 180;
const mx = (lon: number) => (lon + 180) / 360;
const my = (lat: number) => (1 - Math.log(Math.tan(lat * LAT) + 1 / Math.cos(lat * LAT)) / Math.PI) / 2;
const unx = (x: number) => x * 360 - 180;
const uny = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / LAT;
const BOX = { x0: mx(AREA.west), x1: mx(AREA.east), y0: my(AREA.north), y1: my(AREA.south) };
/** Height of the service area for a width of 1. globals.css repeats it for the still image. */
export const AREA_RATIO = (BOX.y1 - BOX.y0) / (BOX.x1 - BOX.x0);
export const MIN_WIDTH = 760;

const GHOST_MS = 2_600;
const DRAW_MS = 700;
const FLAG_MS = 9_000;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t: number) => 1 - (1 - t) ** 4;

interface Track { path: Path | null; x: number; y: number; dx: number; dy: number; drawnAt: number; seen: boolean; spot: Spot }
interface Ghost { path: Path; from: number; born: number }

/**
 * Draws everything that moves on its own canvas above the map. The map below
 * only renders when the camera moves, which is what keeps phones at full speed.
 */
export class Stage {
  private readonly ctx: CanvasRenderingContext2D;
  private map: MapLibre | null = null;
  private loading: Promise<void> | null = null;
  private cx = (BOX.x0 + BOX.x1) / 2;
  private cy = (BOX.y0 + BOX.y1) / 2;
  private zoom = 13;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private frame = 0;
  private lastFrame = 0;
  private lastDraw = 0;
  private scene: Scene = NO_SCENE;
  private tracks = new Map<number, Track>();
  private ghosts: Ghost[] = [];
  private changedAt = -1e9;
  private flagsAt = -1e9;
  private slow = 0;
  private fast = 0;
  /** 0 = full detail, 2 = lightest. */
  quality = 0;
  private follow: number | null = null;
  private followFrom = 0;
  private bottom = 0;
  private readonly watcher: ResizeObserver;
  private touched = false;
  private readonly reduced: MediaQueryList;
  private steady = 0;
  /** Signs already placed in this frame, so that none covers another. */
  private signs: { x: number; y: number; w: number }[] = [];

  onPick: (hit: { rider: number | null; at: Point }) => void = () => {};
  onFree: () => void = () => {};
  onMap: (state: "ready" | "failed") => void = () => {};
  /** Extra camera for the still image under the canvas. */
  onCamera: (moved: boolean) => void = () => {};

  private readonly box: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly now: () => number;

  constructor(box: HTMLElement, canvas: HTMLCanvasElement, now: () => number) {
    this.box = box;
    this.canvas = canvas;
    this.now = now;
    this.ctx = canvas.getContext("2d")!;
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)");
    this.resize();
    this.watcher = new ResizeObserver(() => { this.resize(); this.draw(performance.now()); });
    this.watcher.observe(box);
    document.addEventListener("visibilitychange", this.wake);
    this.wake();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.watcher.disconnect();
    document.removeEventListener("visibilitychange", this.wake);
    this.map?.remove();
    this.map = null;
  }

  private wake = () => {
    cancelAnimationFrame(this.frame);
    this.lastFrame = 0;
    if (!document.hidden) this.frame = requestAnimationFrame(this.tick);
  };

  private resize() {
    const r = this.box.getBoundingClientRect();
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.dpr = Math.min(devicePixelRatio || 1, [2, 1.5, 1][this.quality]);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    if (!this.touched && !this.map) this.zoom = this.coverZoom();
    else if (!this.touched && this.map) this.map.jumpTo({ center: [unx((BOX.x0 + BOX.x1) / 2), uny((BOX.y0 + BOX.y1) / 2)], zoom: this.coverZoom() });
  }

  /** Zoom at which the service area covers the box, exactly like the still image does in CSS. */
  private coverZoom() {
    const width = Math.max(this.w, this.h / AREA_RATIO, MIN_WIDTH);
    return Math.log2(width / (512 * (BOX.x1 - BOX.x0)));
  }

  // ---- interactive map -----------------------------------------------------

  /** Loads MapLibre and swaps it in behind the riders. */
  load(host: HTMLElement): Promise<void> {
    this.loading ??= this.mount(host).catch(() => this.onMap("failed"));
    return this.loading;
  }

  private async mount(host: HTMLElement) {
    const probe = document.createElement("canvas").getContext("webgl2");
    if (!probe) throw new Error("webgl");
    probe.getExtension("WEBGL_lose_context")?.loseContext();
    const [{ Map, setWorkerUrl }, { mapStyle }] = await Promise.all([import("maplibre-gl"), import("./style.ts"), document.fonts.load(`600 14px ${FONT}`)]);
    setWorkerUrl(`/map/worker-${process.env.MAPLIBRE_VERSION}.mjs`);
    if (!host.isConnected) return;
    const map = new Map({
      container: host, style: mapStyle(), center: [unx(this.cx), uny(this.cy)], zoom: this.zoom, minZoom: 11.5, maxZoom: 18,
      dragRotate: false, pitchWithRotate: false, touchPitch: false, rollEnabled: false, attributionControl: false,
      maxBounds: [[AREA.west - 0.04, AREA.south - 0.03], [AREA.east + 0.04, AREA.north + 0.03]], fadeDuration: 120,
      pixelRatio: Math.min(devicePixelRatio || 1, 2),
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.on("render", () => this.sync(true));
    map.on("dragstart", () => { this.touched = true; this.release(); });
    map.on("zoomstart", (e) => { if ((e as { originalEvent?: unknown }).originalEvent) this.touched = true; });
    map.on("click", (e) => this.pick(e.point.x, e.point.y));
    map.on("mousemove", (e) => { map.getCanvas().style.cursor = this.riderAt(e.point.x, e.point.y, 18) === null ? "" : "pointer"; });
    this.map = map;
    await new Promise<void>((done, fail) => {
      map.once("load", () => done());
      map.on("error", (e) => { if (!map.loaded()) fail(e.error); });
    });
    this.onMap("ready");
  }

  private sync(redraw: boolean) {
    if (!this.map) return;
    const c = this.map.getCenter();
    this.cx = mx(c.lng);
    this.cy = my(c.lat);
    this.zoom = this.map.getZoom();
    if (redraw) this.draw(performance.now());
  }

  private release() {
    if (this.follow === null) return;
    this.follow = null;
    this.onFree();
  }

  setFollow(id: number | null) {
    if (this.follow === id) return;
    this.follow = id;
    this.followFrom = performance.now();
    if (id !== null) this.touched = true;
  }
  /** Part of the box hidden behind the bottom sheet. */
  setBottom(px: number) { this.bottom = px; }

  zoomBy(d: number) {
    this.touched = true;
    this.map?.easeTo({ zoom: this.map.getZoom() + d, duration: this.reduced.matches ? 0 : 220 });
  }
  overview() {
    this.release();
    this.touched = false;
    const zoom = this.coverZoom();
    this.map?.easeTo({ center: [unx((BOX.x0 + BOX.x1) / 2), uny((BOX.y0 + BOX.y1) / 2)], zoom, duration: this.reduced.matches ? 0 : 500 });
  }
  /** Moves the camera so that a set of points fits in view. */
  frameOn(points: Point[], maxZoom = 15) {
    if (!this.map || !points.length) return;
    this.release();
    this.touched = true;
    const lon = points.map((p) => p.lon);
    const lat = points.map((p) => p.lat);
    const pad = Math.min(80, this.w / 6);
    this.map.fitBounds([[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]], {
      padding: { top: pad, left: pad, right: pad, bottom: pad + this.bottom }, maxZoom, duration: this.reduced.matches ? 0 : 700,
    });
  }

  toPoint(x: number, y: number): Point {
    const k = 512 * 2 ** this.zoom;
    return { lon: unx(this.cx + (x - this.w / 2) / k), lat: uny(this.cy + (y - this.h / 2) / k) };
  }
  /** Rider closest to a pixel of the box. */
  riderAt(x: number, y: number, reach = 26): number | null {
    let best: number | null = null;
    let gap = reach * reach;
    for (const r of this.scene.riders) {
      const t = this.tracks.get(r.id);
      if (!t) continue;
      const d = (t.x - x) ** 2 + (t.y - y) ** 2;
      if (d < gap) { gap = d; best = r.id; }
    }
    return best;
  }
  pick(x: number, y: number) { this.onPick({ rider: this.riderAt(x, y), at: this.toPoint(x, y) }); }

  // ---- scene -----------------------------------------------------------------

  setScene(next: Scene) {
    const t = performance.now();
    const disturbed = next.change !== this.scene.change;
    if (disturbed) this.changedAt = t;
    if (next.flags !== this.scene.flags) this.flagsAt = t;
    for (const r of next.riders) {
      const k = this.tracks.get(r.id);
      if (!k || k.path === r.path) continue;
      const calm = this.reduced.matches || t - this.changedAt > 1_200;
      if (!calm && k.path && r.path && r.busy) {
        this.ghosts.push({ path: k.path, from: k.spot.index, born: t });
        k.drawnAt = t;
      }
    }
    this.scene = next;
  }

  private tick = (t: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = this.lastFrame ? t - this.lastFrame : 16;
    this.lastFrame = t;
    if (!this.scene.riders.length && !this.scene.pins.length) return;
    this.measure(dt);
    this.cameraStep(t, dt);
    // Reduced motion: positions update once per second instead of gliding.
    if (this.reduced.matches && t - this.steady < 1_000 && !this.map?.isMoving()) return;
    this.steady = t;
    this.draw(t);
  };

  /** Lowers the detail when frames keep arriving late, and raises it only after a long calm. */
  private measure(dt: number) {
    if (dt > 200) return;
    if (dt > 24) { this.slow++; this.fast = 0; } else { this.fast++; if (this.fast % 4 === 0 && this.slow) this.slow--; }
    if (this.slow > 45 && this.quality < 2) {
      this.quality++;
      this.slow = 0;
      this.map?.setPixelRatio([2, 1.5, 1][this.quality]);
      this.resize();
    }
  }

  private cameraStep(t: number, dt: number) {
    if (this.follow === null || !this.map) return;
    const k = this.tracks.get(this.follow);
    if (!k?.seen) return;
    const scale = 512 * 2 ** this.zoom;
    const at = this.toPoint(k.x, k.y);
    const goalY = my(at.lat) + this.bottom / 2 / scale;
    const goalZ = Math.max(this.zoom, 14.6);
    const settle = this.reduced.matches ? 1 : 1 - Math.exp(-dt / (t - this.followFrom < 900 ? 140 : 90));
    this.map.jumpTo({ center: [unx(this.cx + (mx(at.lon) - this.cx) * settle), uny(this.cy + (goalY - this.cy) * settle)], zoom: this.zoom + (goalZ - this.zoom) * settle });
    this.sync(false);
  }

  private draw(t: number) {
    const { ctx, scene } = this;
    const now = this.now();
    const scale = 512 * 2 ** this.zoom;
    const ox = this.cx * scale - this.w / 2;
    const oy = this.cy * scale - this.h / 2;
    const X = (lon: number) => mx(lon) * scale - ox;
    const Y = (lat: number) => my(lat) * scale - oy;
    const dt = Math.min(100, t - this.lastDraw);
    this.lastDraw = t;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    this.signs = [];
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    // Positions first: routes start at the rider.
    for (const r of scene.riders) {
      let k = this.tracks.get(r.id);
      if (!k) { k = { path: null, x: 0, y: 0, dx: 0, dy: 0, drawnAt: 0, seen: false, spot: { lon: r.lon, lat: r.lat, heading: 0, index: 0 } }; this.tracks.set(r.id, k); }
      const px = X(k.spot.lon);
      const py = Y(k.spot.lat);
      if (r.path) spotAt(r.path, now, k.spot);
      else { k.spot.lon = r.lon; k.spot.lat = r.lat; k.spot.index = 0; }
      const x = X(k.spot.lon);
      const y = Y(k.spot.lat);
      if (k.path !== r.path) {
        // Corrections glide; jumps in time do not.
        const gap = Math.hypot(px - x, py - y);
        if (k.seen && gap > 1.5 && gap < 60 && !this.reduced.matches) { k.dx += px - x; k.dy += py - y; } else { k.dx = 0; k.dy = 0; }
        k.path = r.path;
      }
      const fade = Math.exp(-dt / 130);
      k.dx *= fade;
      k.dy *= fade;
      k.x = x + k.dx;
      k.y = y + k.dy;
      k.seen = true;
    }

    const trace = (p: Path, from: number, x0: number, y0: number, share = 1) => {
      const n = p.at.length;
      const last = share >= 1 ? n - 1 : from + Math.ceil((n - 1 - from) * share);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      for (let i = from + 1; i <= last; i++) ctx.lineTo(X(p.pts[i * 2]), Y(p.pts[i * 2 + 1]));
      ctx.stroke();
    };

    // Routes. The chosen rider's route is the only strong one.
    for (const r of scene.riders) {
      if (!r.path || !r.busy || r.id === scene.selected) continue;
      const k = this.tracks.get(r.id)!;
      const fresh = t - k.drawnAt;
      const share = fresh < DRAW_MS ? easeInOut(fresh / DRAW_MS) : 1;
      const recent = k.drawnAt > 0 && fresh < FLAG_MS;
      if (this.quality === 2 && !recent) continue;
      ctx.strokeStyle = ROUTE;
      ctx.globalAlpha = r.dim ? 0.08 : recent ? 0.9 : scene.selected === null ? 0.5 : 0.16;
      ctx.lineWidth = recent ? 3.5 : 2;
      trace(r.path, k.spot.index, k.x, k.y, share);
    }
    const chosen = scene.selected === null ? undefined : scene.riders.find((r) => r.id === scene.selected);
    if (chosen?.path) {
      const k = this.tracks.get(chosen.id)!;
      const fresh = t - k.drawnAt;
      ctx.globalAlpha = 1;
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = 8;
      trace(chosen.path, k.spot.index, k.x, k.y);
      ctx.strokeStyle = ROUTE;
      ctx.lineWidth = 5;
      trace(chosen.path, k.spot.index, k.x, k.y, fresh < DRAW_MS ? easeInOut(fresh / DRAW_MS) : 1);
    }

    // Where the route went before the change.
    this.ghosts = this.ghosts.filter((g) => t - g.born < GHOST_MS);
    ctx.setLineDash([3, 7]);
    for (const g of this.ghosts) {
      ctx.globalAlpha = 0.7 * (1 - easeInOut((t - g.born) / GHOST_MS));
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      trace(g.path, g.from, X(g.path.pts[g.from * 2]), Y(g.path.pts[g.from * 2 + 1]));
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    for (const c of scene.closures) this.barrier(c, X, Y);
    for (const c of scene.closures) {
      const line = c.lines[0];
      const [lon, lat] = line[line.length >> 1];
      if (c.name) this.plate(c.name, X(lon), Y(lat) - 14, CAUTION, INK);
    }
    for (const p of scene.pins) this.pin(p, X(p.lon), Y(p.lat));

    const age = t - this.flagsAt;
    if (age < 3_200) {
      ctx.setLineDash([2, 6]);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      for (const m of scene.handovers) {
        const a = this.tracks.get(m.from);
        const b = this.tracks.get(m.to);
        if (!a || !b) continue;
        const f = this.reduced.matches ? 1 : easeOut(Math.min(1, age / 600));
        ctx.globalAlpha = Math.min(1, (3_200 - age) / 600);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo((a.x + b.x) / 2, Math.min(a.y, b.y) - 40, a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    for (const r of scene.riders) if (r.id !== scene.selected) this.rider(r, false);
    if (chosen) this.rider(chosen, true);

    if (age < FLAG_MS) {
      ctx.globalAlpha = Math.min(1, age / 160, (FLAG_MS - age) / 400);
      for (const f of scene.flags) {
        const k = this.tracks.get(f.rider);
        if (k) this.plate(f.text, k.x, k.y - 17, f.late ? LATE : CAUTION, f.late ? PAPER : INK);
      }
      ctx.globalAlpha = 1;
    }
  }

  private barrier(c: Closure, X: (v: number) => number, Y: (v: number) => number) {
    const { ctx } = this;
    const w = Math.max(7, Math.min(15, 7 + (this.zoom - 13) * 2.5));
    for (const [color, width, dash] of [[INK, w + 3, null], [CAUTION, w, [w, w]]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = dash ? "butt" : "round";
      ctx.setLineDash(dash ? [...dash] : []);
      for (const line of c.lines) {
        ctx.beginPath();
        line.forEach(([lon, lat], i) => (i ? ctx.lineTo(X(lon), Y(lat)) : ctx.moveTo(X(lon), Y(lat))));
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    ctx.lineCap = "round";
  }

  /** A small sign standing on a point. */
  private plate(text: string, x: number, y: number, fill: string, ink: string) {
    if (x < 0 || y < -10 || x > this.w || y > this.h + 30) return;
    const { ctx } = this;
    ctx.font = `700 12px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    const w = Math.ceil(ctx.measureText(text).width) + 14;
    const left = Math.round(Math.max(4, Math.min(this.w - w - 4, x - w / 2)));
    let top = Math.round(Math.max(4, y - 20));
    for (let i = 0; i < 6; i++) {
      const hit = this.signs.find((s) => left < s.x + s.w + 3 && left + w + 3 > s.x && Math.abs(top - s.y) < 24);
      if (!hit) break;
      top = hit.y - 25;
    }
    this.signs.push({ x: left, y: top, w });
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.roundRect(left - 1.5, top - 1.5, w + 3, 23, 4.5);
    ctx.fill();
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(left, top, w, 20, 3);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.fillText(text, left + w / 2, top + 14.5);
  }

  private pin(p: Pin, x: number, y: number) {
    if (x < -20 || y < -20 || x > this.w + 20 || y > this.h + 20) return;
    const { ctx } = this;
    const s = p.strong ? 7 : 3.5;
    ctx.fillStyle = p.kind === "shop" ? INK : p.late ? LATE : PAPER;
    ctx.strokeStyle = p.kind === "shop" ? PAPER : p.late ? PAPER : INK;
    ctx.lineWidth = p.strong ? 2.5 : 1.5;
    ctx.beginPath();
    if (p.kind === "shop") ctx.rect(x - s, y - s, s * 2, s * 2);
    else { ctx.moveTo(x, y - s * 1.3); ctx.lineTo(x + s * 1.3, y); ctx.lineTo(x, y + s * 1.3); ctx.lineTo(x - s * 1.3, y); ctx.closePath(); }
    ctx.fill();
    ctx.stroke();
    if (p.label) this.plate(p.label, x, y - s - 6, PAPER, INK);
  }

  private rider(r: Rider, chosen: boolean) {
    const k = this.tracks.get(r.id)!;
    if (k.x < -30 || k.y < -30 || k.x > this.w + 30 || k.y > this.h + 30) return;
    const { ctx } = this;
    const grow = Math.max(0.85, Math.min(1.35, 0.95 + (this.zoom - 13) * 0.14)) * (chosen ? 1.35 : r.busy ? 1 : 0.72);
    ctx.save();
    ctx.translate(k.x, k.y);
    ctx.globalAlpha *= r.dim ? 0.28 : 1;
    if (r.id === this.scene.target || chosen) {
      ctx.beginPath();
      ctx.arc(0, 0, 17 * grow, 0, Math.PI * 2);
      ctx.fillStyle = r.id === this.scene.target ? CAUTION : PAPER;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = r.id === this.scene.target ? INK : ROUTE;
      ctx.stroke();
    }
    ctx.scale(grow, grow);
    const ink = r.late ? LATE : INK;
    ctx.beginPath();
    if (r.shape === "stop") ctx.rect(-6, -6, 12, 12);
    else if (r.shape === "off") {
      ctx.moveTo(-6, -6); ctx.lineTo(6, 6); ctx.moveTo(6, -6); ctx.lineTo(-6, 6);
      ctx.strokeStyle = PAPER; ctx.lineWidth = 7.5; ctx.stroke();
      ctx.strokeStyle = INK; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.restore();
      return;
    } else {
      ctx.rotate(-k.spot.heading);
      ctx.moveTo(11, 0); ctx.lineTo(-8, 8); ctx.lineTo(-4, 0); ctx.lineTo(-8, -8); ctx.closePath();
    }
    ctx.lineWidth = r.shape === "empty" ? 6 : 4.5;
    ctx.strokeStyle = PAPER;
    ctx.stroke();
    if (r.shape === "empty") { ctx.lineWidth = 2.4; ctx.strokeStyle = ink; ctx.stroke(); ctx.fillStyle = PAPER; } else ctx.fillStyle = ink;
    ctx.fill();
    ctx.restore();
    if (chosen || (this.zoom > 15.2 && this.quality < 2 && !r.dim)) this.plate(r.name, k.x, k.y + 17 * grow + 25, PAPER, INK);
  }
}
