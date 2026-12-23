"use client";
import { useState } from "react";
import { bySlot, byZone, figures, matches } from "@/client/derive.ts";
import { DAY_START, MINUTE } from "@/core/time.ts";
import { hhmm, money } from "@/i18n.ts";
import { useCity, useUi } from "./context.ts";

/** The figures of the day. Every bar is a button that filters the map and the lists. */
export function Day() {
  const { city, t, lang } = useUi();
  const s = useCity();
  const [busy, setBusy] = useState<"xlsx" | "pdf" | null>(null);
  const [failed, setFailed] = useState(false);
  const f = figures(s.orders.filter((o) => matches(o, s.filter)));
  // Each chart ignores its own filter: the choice stays visible next to the rest.
  const slots = bySlot(s.orders.filter((o) => matches(o, { ...s.filter, slot: null }))).filter((x) => DAY_START + x.slot * 30 * MINUTE <= Math.max(city.now(), DAY_START + 1));
  const zones = byZone(s.orders.filter((o) => matches(o, { ...s.filter, zone: null })), s.info?.zones ?? []);
  const top = Math.max(1, ...slots.map((x) => x.onTime + x.late));
  const most = Math.max(1, ...zones.map((z) => z.n));

  const save = async (kind: "xlsx" | "pdf") => {
    setBusy(kind);
    setFailed(false);
    try {
      const { exportDay } = await import("@/client/export.ts");
      await exportDay(kind, s, city.now(), t, lang);
    } catch { setFailed(true); } finally { setBusy(null); }
  };

  return (
    <div className="day">
      <dl className="ledger">
        <div><dt>{t.deliveries} {t.onTime}</dt><dd>{f.onTime} {t.of} {f.delivered}{f.delivered > 0 && <small>{Math.round((f.onTime / f.delivered) * 100)} %</small>}</dd></div>
        <div data-late={f.late > 0 || undefined}><dt>{t.lateDone}</dt><dd>{f.late}</dd></div>
        <div><dt>{t.average}</dt><dd>{Math.round(f.averageMs / MINUTE)} {t.min}</dd></div>
        <div><dt>{t.sales}</dt><dd>{money(f.sales, lang)}</dd></div>
      </dl>
      <section>
        <h3 id="by-hour">{t.day.byHour}</h3>
        <div className="keys">
          {([false, true] as const).map((late) => (
            <button key={String(late)} data-late={late || undefined} aria-pressed={s.filter.late === late} onClick={() => city.set({ filter: { ...s.filter, late: s.filter.late === late ? null : late } })}><i />{late ? t.day.late : t.day.onTime}</button>
          ))}
        </div>
        <div className="bars" role="group" aria-labelledby="by-hour">
          {slots.map((x) => {
            const label = hhmm(DAY_START + x.slot * 30 * MINUTE);
            const chosen = s.filter.slot === x.slot;
            return (
              <button key={x.slot} aria-pressed={chosen} data-dim={(s.filter.slot !== null && !chosen) || undefined} aria-label={`${label}: ${x.onTime} ${t.day.onTime}, ${x.late} ${t.day.late}`}
                onClick={() => city.set({ filter: { ...s.filter, slot: chosen ? null : x.slot }, list: "delivered" })}>
                <svg viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true">
                  <rect className="ok" x="0" width="10" y={100 - (x.onTime / top) * 100} height={(x.onTime / top) * 100} />
                  <rect className="late" x="0" width="10" y={100 - ((x.onTime + x.late) / top) * 100} height={Math.max(0, (x.late / top) * 100 - (x.onTime ? 1.5 : 0))} />
                </svg>
                <span>{x.slot % 3 === 1 ? label : ""}</span>
              </button>
            );
          })}
        </div>
      </section>
      <section>
        <h3 id="by-zone">{t.day.byZone}</h3>
        <ul className="zones" aria-labelledby="by-zone">
          {zones.map((z) => {
            const chosen = s.filter.zone === z.zone;
            return (
              <li key={z.zone}>
                <button aria-pressed={chosen} data-dim={(s.filter.zone !== null && !chosen) || undefined} onClick={() => city.set({ filter: { ...s.filter, zone: chosen ? null : z.zone } })}>
                  <span>{s.info!.zones[z.zone]}</span>
                  <svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect className="ok" width={(z.n / most) * 100} height="8" /></svg>
                  <b>{z.n}</b>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <section>
        <h3>{t.day.export}</h3>
        <div className="row">
          <button className="tool" disabled={!!busy || s.phase !== "ready"} onClick={() => void save("xlsx")}>{busy === "xlsx" ? t.day.building : t.day.excel}</button>
          <button className="tool" disabled={!!busy || s.phase !== "ready"} onClick={() => void save("pdf")}>{busy === "pdf" ? t.day.building : t.day.pdf}</button>
        </div>
        {failed && <p className="note" role="alert">{t.day.failed}</p>}
      </section>
    </div>
  );
}
