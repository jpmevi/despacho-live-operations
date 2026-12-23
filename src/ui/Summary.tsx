"use client";
import { figures, isLate, matches } from "@/client/derive.ts";
import { INF, type LogEntry } from "@/core/engine.ts";
import { MINUTE } from "@/core/time.ts";
import { courierName, orderCode, unit } from "@/core/people.ts";
import { hhmm, type Dict } from "@/i18n.ts";
import { useCity, useUi } from "./context.ts";

type Impact = Extract<LogEntry, { kind: "impact" }>;

export function impactTitle(l: Impact, t: Dict, seed: number): string {
  const street = l.name || t.unnamed;
  const who = l.courier >= 0 ? courierName(seed, l.courier) : t.courier;
  switch (l.cause) {
    case "close": return t.impact.close(street);
    case "reopen": return t.impact.reopen(street);
    case "rain": return l.on ? t.impact.rainOn : t.impact.rainOff;
    case "rush": return l.on ? t.impact.rushOn : t.impact.rushOff;
    case "offline": return t.impact.offline(who);
    default: return t.impact.online(who);
  }
}

/** How the day is going, or what the last change caused. */
export function Summary() {
  const { city, t } = useUi();
  const s = useCity();
  const l = s.impact?.kind === "impact" ? s.impact : null;

  if (l) {
    const shifts = l.rerouted.filter((r) => Math.abs(r.after - r.before) >= MINUTE).sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before));
    const closure = s.closures.find((c) => c.seq === l.seq);
    return (
      <section className="summary impact" aria-live="polite">
        <h2>{impactTitle(l, t, s.seed)}</h2>
        <p>{l.rerouted.length || l.moved.length ? <>{t.impact.routes(new Set(l.rerouted.map((r) => r.courier)).size)}, {t.impact.rerouted(shifts.length)} {t.impact.and} {t.impact.moved(l.moved.length)}.</> : t.impact.none}</p>
        <ul className="shifts">
          {shifts.slice(0, 3).map((r) => (
            <li key={r.order}>
              <button onClick={() => city.select({ order: r.order })}>
                <span>{orderCode(r.order)}</span>
                <s aria-label={t.impact.was}>{r.before >= INF ? "--:--" : hhmm(r.before)}</s>
                <b data-late={r.after > (s.orders[r.order]?.promisedAt ?? INF) || undefined}>{r.after >= INF ? t.status.noRoute : hhmm(r.after)}</b>
                <span className="dim">{r.courier >= 0 ? unit(r.courier) : t.status.waiting}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="row">
          {closure && s.live && <button className="link" onClick={() => city.act({ type: "reopen", ref: closure.seq })}>{t.reopen}</button>}
          <button className="link" onClick={() => city.set({ impact: null })}>{t.impact.dismiss}</button>
        </div>
      </section>
    );
  }

  const f = figures(s.orders.filter((o) => o && matches(o, s.filter)));
  const pool = s.orders.filter((o) => matches(o, s.filter));
  const active = pool.filter((o) => o.status !== "delivered").length;
  // Counts orders on the road as well, like the list of the same name.
  const late = pool.filter(isLate).length;
  const ready = s.phase === "ready";
  return (
    <section className="summary">
      <p className="lead"><strong>{ready ? f.onTime : "00"}</strong> {t.of} <strong>{ready ? f.delivered : "00"}</strong> <span>{t.deliveries} {t.onTime}</span></p>
      <dl>
        <div><dt>{t.active}</dt><dd>{ready ? active : "00"}</dd></div>
        <div data-late={late > 0 || undefined}><dt>{t.late}</dt><dd>{ready ? late : "0"}</dd></div>
        <div><dt>{t.average}</dt><dd>{ready ? Math.round(f.averageMs / MINUTE) : "00"} {t.min}</dd></div>
      </dl>
    </section>
  );
}
