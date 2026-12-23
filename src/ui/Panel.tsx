"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { City, type Snapshot } from "@/client/city.ts";
import { courierState, filtering, isLate, matches } from "@/client/derive.ts";
import type { Candidate } from "@/core/engine.ts";
import { MINUTE } from "@/core/time.ts";
import { courierName, orderCode, unit } from "@/core/people.ts";
import { dict, hhmm, hhmmss, type Dict, type Lang } from "@/i18n.ts";
import { Stage, type Flag, type Pin, type Rider, type Scene, type Shape } from "@/map/stage.ts";
import { Board } from "./Board.tsx";
import { UiContext, type Ui } from "./context.ts";
import { Frame, Minus, Plus, Shape as Mark } from "./icons.tsx";
import { Share } from "./Share.tsx";
import { Summary } from "./Summary.tsx";
import { Timeline } from "./Timeline.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { useSheet, type Snap } from "./useSheet.ts";

const NO_FLAGS: Flag[] = [];
const NO_MOVES: Scene["handovers"] = [];

/** Notes on the map for the last change. Kept stable so they appear once. */
function notes(s: Snapshot, t: Dict): Pick<Scene, "flags" | "handovers" | "change"> {
  const l = s.impact;
  if (l?.kind !== "impact") return { flags: NO_FLAGS, handovers: NO_MOVES, change: 0 };
  const worst = new Map<number, number>();
  for (const r of l.rerouted) {
    const min = Math.round((r.after - r.before) / MINUTE);
    if (r.courier >= 0 && Math.abs(min) >= 1 && min < 600 && Math.abs(min) > Math.abs(worst.get(r.courier) ?? 0)) worst.set(r.courier, min);
  }
  const flags = [...worst].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 9).map(([rider, min]): Flag => ({ rider, text: `${min > 0 ? "+" : "\u2212"}${Math.abs(min)} ${t.min}`, late: min >= 5 }));
  return { flags, handovers: l.moved.map((m) => ({ from: m.from, to: m.to, text: orderCode(m.order) })), change: l.at };
}

function buildScene(s: Snapshot, target: number | null, note: Pick<Scene, "flags" | "handovers" | "change">): Scene {
  const filtered = filtering(s.filter);
  const wanted = new Set<number>();
  const late = new Set<number>();
  for (const o of s.orders) {
    if (o.status === "delivered" || o.courier < 0) continue;
    if (filtered && matches(o, s.filter)) wanted.add(o.courier);
    if (isLate(o)) late.add(o.courier);
  }
  const riders = s.couriers.map((c): Rider => {
    const state = courierState(c);
    const shape: Shape = state === "offline" || state === "blocked" ? "off" : state === "atShop" || state === "atDoor" || state === "idle" ? "stop" : state === "toDoor" ? "full" : "empty";
    return { id: c.id, path: c.path, lon: c.lon, lat: c.lat, shape, late: late.has(c.id), dim: filtered && !wanted.has(c.id), busy: c.stops.length > 0, name: `${unit(c.id)} ${courierName(s.seed, c.id)}` };
  });
  const pins: Pin[] = [];
  const { courier, order } = s.selection;
  for (const o of s.orders) {
    const strong = o.id === order || (courier !== null && o.courier === courier && o.status !== "delivered");
    const old = o.status === "delivered";
    if (old ? !(o.id === order || (s.filter.slot !== null && matches(o, s.filter))) : filtered && !strong && !matches(o, s.filter)) continue;
    if (!old && courier !== null && !strong) continue;
    const door = s.doors[o.id];
    if (door) pins.push({ ...door, kind: "door", late: isLate(o), strong, ...(strong && { label: orderCode(o.id) }) });
    const shop = s.info?.merchants[o.merchant];
    if (strong && shop && (o.status === "assigned" || o.id === order)) pins.push({ lon: shop.lon, lat: shop.lat, kind: "shop", late: false, strong: true });
  }
  return { riders, pins, closures: s.closures, selected: courier, target, ...note };
}

const NARROW = "(max-width: 899px)";
const onNarrow = (fn: () => void) => { const m = matchMedia(NARROW); m.addEventListener("change", fn); return () => m.removeEventListener("change", fn); };

interface Drag { order: number; target: number | null; candidates: Candidate[] | null }

export function Panel({ lang }: { lang: Lang }) {
  const t = dict[lang];
  const [city] = useState(() => new City());
  const s = useSyncExternalStore(city.subscribe, city.get, City.server);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [map, setMap] = useState<"still" | "loading" | "ready" | "failed">("still");
  const [snap, setSnap] = useState<Snap>("peek");
  const [held, setHeld] = useState(false);
  const narrow = useSyncExternalStore(onNarrow, () => matchMedia(NARROW).matches, () => false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragging = useRef<Drag | null>(null);

  // After the first paint, in a task of its own.
  useEffect(() => { const id = setTimeout(() => city.start(), 0); return () => { clearTimeout(id); city.stop(); }; }, [city]);

  useEffect(() => {
    const st = new Stage(box.current!, canvas.current!, () => city.now());
    st.onPick = ({ rider, at }) => {
      const now = city.get();
      if (now.picking) { void city.streetAt(at).then((street) => { if (street) city.close(street); }); return; }
      if (rider !== null) { city.select({ courier: rider }); setSnap((v) => (v === "full" ? "half" : v)); } else if (now.selection.courier !== null || now.selection.order !== null) city.select({});
    };
    st.onFree = () => city.set({ following: false });
    st.onMap = setMap;
    setStage(st);
    // The still image and the riders are already on screen, so the heavy map can wait:
    // for a quiet moment on a computer, for the first touch on a phone.
    const go = () => { cancel(); setMap((m) => (m === "still" ? "loading" : m)); void st.load(host.current!); };
    const early = ["pointerdown", "wheel", "keydown", "touchstart"] as const;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => { timer = setTimeout(() => ("requestIdleCallback" in window ? requestIdleCallback(go, { timeout: 2_000 }) : go()), 1_200); };
    const cancel = () => { clearTimeout(timer); removeEventListener("load", settle); early.forEach((e) => removeEventListener(e, go)); };
    early.forEach((e) => addEventListener(e, go, { once: true, passive: true }));
    if (matchMedia(NARROW).matches) { /* first touch */ } else if (document.readyState === "complete") settle(); else addEventListener("load", settle, { once: true });
    return () => { cancel(); st.destroy(); };
  }, [city]);

  const note = useMemo(() => notes(s, t), [s.impact?.at, s.impact?.seq, t]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { stage?.setScene(buildScene(s, drag?.target ?? null, note)); }, [stage, s, note, drag?.target]);
  useEffect(() => { stage?.setFollow(s.following ? s.selection.courier : null); }, [stage, s.following, s.selection.courier]);

  // A closure brings the camera to the street and to everyone it affects.
  const framed = useRef(0);
  useEffect(() => {
    const l = s.impact;
    if (!stage || map !== "ready" || l?.kind !== "impact" || l.cause !== "close" || framed.current === l.at) return;
    framed.current = l.at;
    const closure = s.closures.find((c) => c.seq === l.seq);
    const near = l.rerouted.map((r) => s.couriers[r.courier]).filter(Boolean);
    stage.frameOn([...(closure?.lines.flat().map(([lon, lat]) => ({ lon, lat })) ?? []), ...near], 15.2);
    setSnap("peek");
  }, [stage, map, s.impact, s.closures, s.couriers]);

  useEffect(() => {
    const id = setInterval(() => { if (clock.current && !document.hidden && s.phase === "ready") clock.current.textContent = hhmmss(city.now()); }, 100);
    return () => clearInterval(id);
  }, [city, s.phase]);

  const onMove = useCallback((visible: number) => stage?.setBottom(Math.max(0, visible - 200)), [stage]);
  useSheet(sheet, handle, snap, setSnap, onMove, setHeld);

  // Drag an order onto a courier, on the map or in the list.
  const startDrag = useCallback((order: number, e: React.PointerEvent) => {
    if (e.button !== 0 || dragging.current) return;
    e.preventDefault();
    const id = e.pointerId;
    const from = { x: e.clientX, y: e.clientY };
    let live = false;
    const update = (d: Drag | null) => { dragging.current = d; setDrag(d); };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (!live) {
        if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 5) return;
        live = true;
        if (matchMedia(NARROW).matches) setSnap("peek");
        update({ order, target: null, candidates: null });
        void city.preview(order).then((candidates) => { if (dragging.current?.order === order) update({ ...dragging.current, candidates }); });
      }
      if (ghost.current) ghost.current.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px)`;
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const row = under?.closest<HTMLElement>("[data-courier]");
      const r = box.current!.getBoundingClientRect();
      const found = row ? Number(row.dataset.courier) : under && box.current!.contains(under) ? stage?.riderAt(ev.clientX - r.left, ev.clientY - r.top, 44) ?? null : null;
      const d = dragging.current!;
      const target = found !== null && (!d.candidates || d.candidates.some((c) => c.courier === found)) ? found : null;
      if (target !== d.target) update({ ...d, target });
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      stop();
      const d = dragging.current;
      if (ev.type === "pointerup" && d && d.target !== null) city.assign(order, d.target);
      update(null);
    };
    const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") { stop(); update(null); } };
    const stop = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end); removeEventListener("keydown", key); };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
    addEventListener("keydown", key);
  }, [city, stage]);

  const ui = useMemo<Ui>(() => ({ city, t, lang, startDrag, frame: (p, z) => stage?.frameOn(p, z) }), [city, t, lang, startDrag, stage]);
  const offer = drag && drag.target !== null ? drag.candidates?.find((c) => c.courier === drag.target) : undefined;
  const notice = s.phase === "failed" ? null : s.net === "ok" ? null : t.net[s.net];

  return (
    <UiContext value={ui}>
      <div className="app" data-snap={snap} data-dragging={drag ? "" : undefined} data-picking={s.picking || undefined} data-detail={s.selection.courier !== null || s.selection.order !== null || undefined}>
        <a className="skip" href="#lista" onClick={() => setSnap("full")}>{t.skip}</a>
        <header className="plate">
          <div>
            <h1><span className="brand">Despacho</span> <span className="place">{t.heading}</span></h1>
            <p>{t.simulated}</p>
          </div>
          <div className="clock"><span ref={clock} aria-hidden="true">12:20:00</span><span className="sim">{t.simulatedShort}</span></div>
          <a className="lang" href={lang === "es" ? "/en" : "/"} hrefLang={lang === "es" ? "en" : "es"} lang={lang === "es" ? "en" : "es"}><span aria-hidden="true">{t.otherLangShort}</span><span className="hidden">{t.otherLang}</span></a>
        </header>

        <main className="map" ref={box} aria-label={t.mapLabel}>
          <picture className="still" data-hidden={map === "ready" || undefined}>
            <source media="(max-width: 899px)" srcSet={`/map/still-1000.avif?v=${process.env.MAP_VERSION}`} />
            <img src={`/map/still-1600.avif?v=${process.env.MAP_VERSION}`} alt="" width={1600} height={1343} fetchPriority="high" />
          </picture>
          <div className="host" ref={host} data-ready={map === "ready" || undefined} />
          <canvas className="riders" ref={canvas} role="img" aria-label={t.mapLabel} />
          {(notice || map === "failed" || s.picking || s.dayOver || s.phase === "failed" || !s.live) && (
            <div className="notices" role="status">
              {s.phase === "failed" && <p>{t.error} <button className="link" onClick={() => location.reload()}>{t.retry}</button></p>}
              {notice && <p>{notice}{s.net === "events" && <> <button className="link" onClick={() => void city.open(true)}>{t.newDay}</button></>}</p>}
              {map === "failed" && <p>{t.noWebgl}</p>}
              {s.picking && <p>{t.closing}</p>}
              {!s.live && <p><b>{t.past}.</b> {t.pastNote} <button className="link" onClick={() => city.goLive()}>{t.backToLive}</button></p>}
              {s.dayOver && s.live && <p><b>{t.dayOver}.</b> {t.dayOverText} <button className="link" onClick={() => void city.open(true)}>{t.newDay}</button></p>}
            </div>
          )}
          <div className="zoom">
            <button className="icon" aria-label={t.zoomIn} disabled={map !== "ready"} onClick={() => stage?.zoomBy(1)}><Plus /></button>
            <button className="icon" aria-label={t.zoomOut} disabled={map !== "ready"} onClick={() => stage?.zoomBy(-1)}><Minus /></button>
            <button className="icon" aria-label={t.center} disabled={map !== "ready"} onClick={() => stage?.overview()}><Frame /></button>
          </div>
          <div className="foot">
            <ul className="legend">
              <li><Mark mark="full" />{t.legend.full}</li><li><Mark mark="empty" />{t.legend.empty}</li><li><Mark mark="stop" />{t.legend.stop}</li><li><Mark mark="off" />{t.legend.off}</li>
            </ul>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>
          </div>
        </main>

        <aside className="sheet" id="lista" tabIndex={-1} ref={sheet} aria-label={t.sheet}>
          <div className="grab" ref={handle}>
            <button className="handle" aria-label={snap === "peek" ? t.expand : t.collapse} aria-expanded={snap !== "peek"} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSnap(snap === "peek" ? "half" : "peek"); } }}><i /></button>
            <Toolbar />
            <Summary />
          </div>
          {/* Lists nobody can see are not worth rendering four times per second. */}
          {narrow && snap === "peek" && !held ? null : <><Timeline /><Board /></>}
        </aside>

        <div className="ghost-chip" ref={ghost} hidden={!drag} aria-hidden="true">
          {drag && <><b>{orderCode(drag.order)}</b> <span>{drag.target === null ? t.dropHere : <>{unit(drag.target)}{offer && <> {t.wouldArrive} {hhmm(offer.etaMs)}</>}</>}</span></>}
        </div>
        <div className="toast" data-open={s.toast ? "" : undefined} role="status" onPointerEnter={() => city.holdToast(true)} onPointerLeave={() => city.holdToast(false)} onFocus={() => city.holdToast(true)} onBlur={() => city.holdToast(false)}>
          {s.toast && <><span>{t.moved(orderCode(s.toast.order), `${unit(s.toast.to)} ${courierName(s.seed, s.toast.to)}`)}</span><button onClick={() => city.undo(s.toast!)}>{t.undo}</button></>}
        </div>
        <Share />
      </div>
    </UiContext>
  );
}
