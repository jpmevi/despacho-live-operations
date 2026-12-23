"use client";
import { useEffect, useRef } from "react";
import { DAY_CLOSE, DAY_START, HOUR, RATES } from "@/core/time.ts";
import { hhmm } from "@/i18n.ts";
import { useCity, useUi } from "./context.ts";
import { impactTitle } from "./Summary.tsx";

const pos = (t: number) => ((t - DAY_START) / (DAY_CLOSE - DAY_START)) * 1000;

/** The whole day on one rail. Dragging back replays what really happened. */
export function Timeline() {
  const { city, t } = useUi();
  const s = useCity();
  const input = useRef<HTMLInputElement>(null);
  const done = useRef<SVGRectElement>(null);
  const live = useRef<SVGRectElement>(null);
  const holding = useRef(false);

  useEffect(() => {
    const step = () => {
      const now = city.now();
      const el = input.current;
      if (el && !holding.current) { el.value = String(Math.round(now / 1000)); el.setAttribute("aria-valuetext", hhmm(now)); }
      done.current?.setAttribute("width", String(pos(now)));
      live.current?.setAttribute("width", String(pos(city.liveNow())));
    };
    step();
    const id = setInterval(() => { if (!document.hidden) step(); }, 250);
    return () => clearInterval(id);
  }, [city, s.live]);

  const marks = s.log.filter((l) => l.kind === "impact");
  return (
    <section className="timeline" aria-label={t.timeline}>
      <button className="now" data-live={s.live || undefined} disabled={s.live} onClick={() => city.goLive()}>{s.live ? t.live : t.backToLive}</button>
      <div className="rail">
        <svg viewBox="0 0 1000 20" preserveAspectRatio="none" aria-hidden="true">
          <rect className="day" y="8" width="1000" height="4" />
          <rect className="live" y="8" height="4" width="0" ref={live} />
          <rect className="done" y="8" height="4" width="0" ref={done} />
          {marks.map((l) => <rect key={l.seq} className="mark" x={pos(l.at) - 1.5} y="2" width="3" height="16"><title>{l.kind === "impact" ? impactTitle(l, t, s.seed) : ""}</title></rect>)}
        </svg>
        <input ref={input} type="range" min={DAY_START / 1000} max={DAY_CLOSE / 1000} step={60} defaultValue={44_400} aria-label={t.timeline} disabled={s.phase !== "ready"}
          onPointerDown={() => { holding.current = true; }} onPointerUp={() => { holding.current = false; }} onPointerCancel={() => { holding.current = false; }}
          onChange={(e) => city.goTo(Math.min(Number(e.target.value) * 1000, city.liveNow()))} />
        <div className="hours" aria-hidden="true">{[12, 14, 16, 18, 20].map((h) => <span key={h} data-h={h}>{hhmm(h * HOUR)}</span>)}</div>
      </div>
      <div className="rates" role="group" aria-label={t.speed}>
        {RATES.map((r) => <button key={r} aria-pressed={s.rate === r} disabled={s.phase !== "ready" || (s.live && s.dayOver)} onClick={() => city.setRate(r)}>{r}x</button>)}
      </div>
    </section>
  );
}
