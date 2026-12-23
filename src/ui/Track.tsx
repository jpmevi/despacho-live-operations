"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { wholeMinutes } from "@/client/derive.ts";
import { readClock, type Clock } from "@/core/clock.ts";
import { spotAt } from "@/core/path.ts";
import type { Track as Data, TrackStep } from "@/core/projection.ts";
import { MINUTE } from "@/core/time.ts";
import { dict, hhmm, type Lang } from "@/i18n.ts";
import { Stage, type Pin, type Rider } from "@/map/stage.ts";

interface Reply { seq: number; now: number; clock: Clock; track: Data | null }
const POLL_MS = 4_000;
/** A forgotten tab stops asking after this long. */
const REST_MS = 20 * MINUTE;

/** What the customer sees. It knows one order, and nothing else about the city. */
export function Track({ token, lang }: { token: string; lang: Lang }) {
  const t = dict[lang];
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [map, setMap] = useState<"still" | "ready" | "failed">("still");
  const [data, setData] = useState<Data | null>(null);
  const [step, setStep] = useState<TrackStep | null>(null);
  const [gone, setGone] = useState(false);
  const [offline, setOffline] = useState(false);
  const [resting, setResting] = useState(false);
  const time = useRef<{ clock: Clock; offset: number } | null>(null);
  const seq = useRef(-1);
  const now = useCallback(() => (time.current ? readClock(time.current.clock, Date.now() + time.current.offset) : 0), []);

  useEffect(() => {
    if (resting) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let on = true;
    const since = Date.now();
    const poll = async () => {
      clearTimeout(timer);
      if (document.hidden || !on) return;
      if (Date.now() - since > REST_MS) { setResting(true); return; }
      try {
        const r = await fetch(`/api/track/${token}?after=${seq.current}`, { cache: "no-store" });
        if (r.status === 404) { setGone(true); return; }
        if (!r.ok) throw new Error("retry");
        const reply = (await r.json()) as Reply;
        if (!on) return;
        time.current = { clock: reply.clock, offset: reply.now - Date.now() };
        seq.current = reply.seq;
        if (reply.track) setData(reply.track);
        setOffline(false);
      } catch { setOffline(true); }
      timer = setTimeout(() => void poll(), POLL_MS);
    };
    const wake = () => { if (!document.hidden) void poll(); };
    void poll();
    document.addEventListener("visibilitychange", wake);
    addEventListener("online", wake);
    return () => { on = false; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); removeEventListener("online", wake); };
  }, [token, resting]);

  // The server already sent what will happen; the phone only looks up where that is now.
  useEffect(() => {
    if (!data) return;
    const look = () => {
      const at = now();
      let cur = data.steps[0];
      for (const x of data.steps) if (x.at <= at) cur = x;
      setStep(cur);
    };
    look();
    const id = setInterval(() => { if (!document.hidden) look(); }, 200);
    return () => clearInterval(id);
  }, [data, now]);

  useEffect(() => {
    const st = new Stage(box.current!, canvas.current!, now);
    st.onMap = setMap;
    setStage(st);
    const id = setTimeout(() => void st.load(host.current!), 900);
    return () => { clearTimeout(id); st.destroy(); };
  }, [now]);

  useEffect(() => {
    if (!stage || !data || !step) return;
    const riders: Rider[] = [];
    const spot = step.path ? { lon: step.path.pts[0], lat: step.path.pts[1] } : step.status === "onboard" && step.ahead === 0 ? data.door : data.shop;
    if (step.courier && step.status !== "delivered" && step.ahead === 0) {
      riders.push({ id: 0, path: step.path, ...spot, shape: step.offline ? "off" : !step.path ? "stop" : step.status === "onboard" ? "full" : "empty", late: false, dim: false, busy: true, name: step.courier.name });
    }
    const pins: Pin[] = [
      { ...data.door, kind: "door", late: false, strong: true, label: t.track.you },
      ...(step.status === "onboard" || step.status === "delivered" ? [] : [{ ...data.shop, kind: "shop" as const, late: false, strong: true, label: t.track.shop }]),
    ];
    stage.setScene({ riders, pins, closures: [], selected: riders.length ? 0 : null, target: null, flags: [], handovers: [], change: seq.current });
  }, [stage, data, step, t]);

  // Frames the ride whenever the courier starts a different part of it.
  const phase = step ? `${step.status}|${step.ahead === 0}` : "";
  useEffect(() => {
    if (!stage || map !== "ready" || !data || !phase) return;
    const at = now();
    const cur = data.steps.filter((x) => x.at <= at).at(-1);
    const from = cur?.path ? spotAt(cur.path, at, { lon: 0, lat: 0, heading: 0, index: 0 }) : data.shop;
    stage.frameOn([data.door, from, ...(cur?.status === "onboard" ? [] : [data.shop])], 15.8);
  }, [stage, map, data, phase, now]);

  const late = data && step ? wholeMinutes(step.eta - data.promisedAt) : 0;
  const done = step?.status === "delivered";
  const who = step?.courier?.name ?? "";
  const line = !step ? t.loadingCity
    : done ? t.track.delivered : step.offline ? t.track.offline : step.noRoute ? t.track.noRoute
    : step.status === "waiting" ? t.track.waiting
    : step.status === "onboard" ? t.track.onboard(who) : step.ahead === 0 && step.path ? t.track.toShop(who) : t.track.assigned;
  const stage3 = !step ? 0 : done ? 3 : step.status === "onboard" ? 2 : 1;

  return (
    <div className="track">
      <main className="map" ref={box}>
        <picture className="still" data-hidden={map === "ready" || undefined}><img src={`/map/still-1000.avif?v=${process.env.MAP_VERSION}`} alt="" width={1000} height={840} fetchPriority="high" /></picture>
        <div className="host" ref={host} data-ready={map === "ready" || undefined} />
        <canvas className="riders" ref={canvas} role="img" aria-label={line} />
        <div className="foot"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div>
      </main>
      <section className="card">
        {gone ? (
          <><h1>{t.track.gone}</h1><p>{t.track.goneText}</p><p><a className="tool" href={lang === "en" ? "/en" : "/"}>{t.track.home}</a></p></>
        ) : (
          <>
            <h1>{data ? t.track.heading(data.code) : t.track.title}</h1>
            <p className="eta"><span>{done ? t.track.arrivedAt : t.track.arrives}</span><strong>{step ? (step.noRoute && !done ? "--:--" : hhmm(step.eta)) : "00:00"}</strong></p>
            <p className="line" aria-live="polite">{line}{step && step.ahead > 0 && !done && <span>. {t.track.ahead(step.ahead)}</span>}</p>
            <ol className="steps">
              {[t.track.received, t.track.picked, t.track.door].map((label, i) => (
                <li key={label} data-done={stage3 > i || undefined} aria-current={stage3 === i + 1 && !done ? "step" : undefined}>{label}<time>{data && (i === 0 ? hhmm(data.createdAt) : i === 1 && stage3 >= 2 ? hhmm(data.pickedAt) : i === 2 && done ? hhmm(step.eta) : "")}</time></li>
              ))}
            </ol>
            {data && <p className="from">{data.shop.name}, {t.items(data.items)}. {t.track.promised} {hhmm(data.promisedAt)}. <b data-late={late > 0 || undefined}>{late > 0 ? t.track.late(late) : t.track.onTime}</b></p>}
            {offline && <p className="note" role="status">{t.track.net}</p>}
            {resting && <p className="note" role="status">{t.track.paused} <button className="link" onClick={() => setResting(false)}>{t.track.resume}</button></p>}
          </>
        )}
        <p className="fine">{t.simulated}</p>
      </section>
    </div>
  );
}
