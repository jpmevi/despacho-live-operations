"use client";
import { useEffect, useRef } from "react";
import { courierState, isLate, lateMinutes, orderState, wholeMinutes } from "@/client/derive.ts";
import type { Order } from "@/core/engine.ts";
import { MINUTE } from "@/core/time.ts";
import { clientName, courierName, orderCode, phone, unit } from "@/core/people.ts";
import { hhmm, money } from "@/i18n.ts";
import { COURIER_MARK, ORDER_MARK } from "./Board.tsx";
import { useCity, useUi } from "./context.ts";
import { Back, Grip, Shape } from "./icons.tsx";

const km = (m: number) => (m < 950 ? `${Math.round(m / 50) * 50} m` : `${(m / 1000).toFixed(1)} km`);

/** Why the engine picked this courier, with the numbers it compared. */
function Why({ o }: { o: Order }) {
  const { t } = useUi();
  const s = useCity();
  if (!o.choice || o.courier < 0) return null;
  const { candidates, reason, at } = o.choice;
  return (
    <section className="why">
      <h3>{t.why(courierName(s.seed, o.courier))}</h3>
      <p>{t.reason[reason]}</p>
      {candidates.length > 1 && (
        <table>
          <thead><tr><th scope="col">{t.compare.courier}</th><th scope="col">{t.compare.pickup}</th><th scope="col">{t.compare.load}</th><th scope="col">{t.compare.eta}</th></tr></thead>
          <tbody>
            {candidates.map((c, i) => (
              <tr key={c.courier} data-win={i === 0 || undefined}>
                <th scope="row">{unit(c.courier)}</th>
                <td>{Math.max(1, Math.round(c.pickupMs / MINUTE))} {t.min}<small>{km(c.metres)}</small></td>
                <td>{c.load}</td>
                <td data-late={c.lateMs > 0 || undefined}>{hhmm(c.etaMs)}{c.lateMs > 0 && <small>+{wholeMinutes(c.lateMs)} {t.min}</small>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="dim">{hhmm(at)}</p>
    </section>
  );
}

function Reassign({ order }: { order: number }) {
  const { city, t } = useUi();
  const s = useCity();
  const list = s.reassign?.order === order ? s.reassign.candidates : null;
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus(); }, [list]);
  if (s.reassign?.order !== order) return null;
  return (
    <section className="reassign" aria-label={t.reassignTo(orderCode(order))} onKeyDown={(e) => { if (e.key === "Escape") city.set({ reassign: null }); }}>
      <h3>{t.reassignTo(orderCode(order))}</h3>
      {!list ? <p className="dim">…</p> : !list.length ? <p>{t.noOption}</p> : (
        <ul>
          {list.slice(0, 8).map((c, i) => (
            <li key={c.courier}>
              <button ref={i === 0 ? first : undefined} onClick={() => city.assign(order, c.courier)}>
                <b>{unit(c.courier)}</b><span>{courierName(s.seed, c.courier)}<small>{t.load(c.load)}</small></span>
                <span data-late={c.lateMs > 0 || undefined}>{hhmm(c.etaMs)}{c.lateMs > 0 && <small>+{wholeMinutes(c.lateMs)} {t.min}</small>}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button className="link" onClick={() => city.set({ reassign: null })}>{t.cancel}</button>
    </section>
  );
}

function OrderBlock({ o }: { o: Order }) {
  const { city, t, lang, startDrag } = useUi();
  const s = useCity();
  const state = orderState(o, s);
  const late = isLate(o) ? lateMinutes(o) : 0;
  const movable = s.live && (o.status === "assigned" || o.status === "waiting");
  return (
    <section className="ticket" data-late={late > 0 || undefined}>
      <header>
        <h3>{orderCode(o.id)}</h3>
        <span className="state"><Shape mark={ORDER_MARK[state]} late={late > 0} />{t.status[state]}</span>
        {movable && <span className="grip" title={t.reassignHint} onPointerDown={(e) => startDrag(o.id, e)}><Grip /></span>}
      </header>
      <dl>
        <div><dt>{o.status === "delivered" ? t.arrived : t.arrives}</dt><dd className="big">{state === "noRoute" ? "--:--" : hhmm(o.status === "delivered" ? o.deliveredAt : o.eta)}{late > 0 && state !== "noRoute" && <em>+{late} {t.min}</em>}</dd></div>
        <div><dt>{t.promised}</dt><dd className="big">{hhmm(o.promisedAt)}</dd></div>
        <div><dt>{t.from}</dt><dd>{s.info!.merchants[o.merchant].name}</dd></div>
        <div><dt>{t.to}</dt><dd>{clientName(s.seed, o.id)}, {s.info!.zones[o.zone]}<small>{phone(s.seed, o.id)}</small></dd></div>
        <div><dt>{t.items(o.items)}</dt><dd>{money(o.total, lang, 2)}</dd></div>
      </dl>
      {state === "noRoute" && <p className="note">{t.noRouteNote}</p>}
      <div className="row">
        {movable && <button className="tool" onClick={() => void city.openReassign(o.id)} aria-expanded={s.reassign?.order === o.id}>{t.reassign}</button>}
        {o.status !== "delivered" && <button className="tool" onClick={() => void city.openShare(o.id)}>{t.share}</button>}
      </div>
      <Reassign order={o.id} />
      <Why o={o} />
    </section>
  );
}

export function Detail() {
  const { city, t } = useUi();
  const s = useCity();
  const title = useRef<HTMLHeadingElement>(null);
  const { courier, order } = s.selection;
  const opened = useRef({ courier, order });
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  const back = () => {
    const { courier: c, order: o } = opened.current;
    city.select({});
    requestAnimationFrame(() => document.getElementById(o !== null ? `order-${o}` : `courier-${c}`)?.focus());
  };
  const c = courier !== null ? s.couriers[courier] : undefined;
  const o = order !== null ? s.orders[order] : undefined;
  const state = c && courierState(c);
  const next = c ? [...new Set(c.stops.map((x) => x.order))].filter((id) => id !== order) : [];

  return (
    <div className="detail" onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) back(); }}>
      <div className="bar">
        <button className="link" onClick={back}><Back />{t.back}</button>
        {c && !s.following && <button className="link" onClick={() => city.set({ following: true })}>{t.follow}</button>}
        {c && s.following && <span className="dim">{t.following}</span>}
      </div>
      <div className="scroll" tabIndex={0} role="region" aria-label={c ? courierName(s.seed, c.id) : o ? orderCode(o.id) : t.order}>
        <h2 ref={title} tabIndex={-1}>{c ? courierName(s.seed, c.id) : o ? `${t.order} ${orderCode(o.id)}` : ""}</h2>
        {c && state && <p className="who"><b>{unit(c.id)}</b><span className="state"><Shape mark={COURIER_MARK[state]} />{t.phase[state]}</span><span>{t.delivered(c.delivered)}</span></p>}
        {c && !c.online && <p className="note">{t.offlineNote}</p>}
        {o && <OrderBlock o={o} />}
        {c && !o && (
          <>
            {!c.stops.length && c.online && <p className="empty">{t.noStops}</p>}
            {c.stops.length > 0 && (
              <section className="stops">
                <h3>{t.stops}</h3>
                <ol>
                  {c.stops.map((x) => {
                    const ord = s.orders[x.order];
                    if (!ord) return null;
                    return (
                      <li key={`${x.order}${x.kind}`} data-kind={x.kind}>
                        <button onClick={() => city.select({ courier: c.id, order: x.order })}>
                          <span>{x.kind === "pickup" ? t.pickup : t.drop} <b>{orderCode(x.order)}</b></span>
                          <span className="dim">{x.kind === "pickup" ? s.info!.merchants[ord.merchant].name : s.info!.zones[ord.zone]}</span>
                          <time data-late={(x.kind === "drop" && isLate(ord)) || undefined}>{x.kind === "drop" ? (ord.noRoute ? "--:--" : hhmm(ord.eta)) : ""}</time>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}
            {s.live && !s.dayOver && <div className="row"><button className="tool" onClick={() => city.act({ type: c.online ? "offline" : "online", courier: c.id })}>{c.online ? t.dropCourier : t.bringBack}</button></div>}
          </>
        )}
        {o && next.length > 0 && c && (
          <p className="dim also">{courierName(s.seed, c.id)}: {next.map((id) => <button key={id} className="link" onClick={() => city.select({ courier: c.id, order: id })}>{orderCode(id)}</button>)}</p>
        )}
      </div>
    </div>
  );
}
