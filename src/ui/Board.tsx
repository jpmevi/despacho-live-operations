"use client";
import { memo, useRef } from "react";
import { courierState, filtering, isLate, lateMinutes, matches, orderState, type CourierState, type OrderState } from "@/client/derive.ts";
import type { OrderFilter } from "@/client/city.ts";
import type { Order } from "@/core/engine.ts";
import { courierName, orderCode, unit } from "@/core/people.ts";
import { hhmm } from "@/i18n.ts";
import { useCity, useUi } from "./context.ts";
import { Day } from "./Day.tsx";
import { Detail } from "./Detail.tsx";
import { Grip, Shape, type Mark } from "./icons.tsx";

export const ORDER_MARK: Record<OrderState, Mark> = { waiting: "none", toShop: "empty", atShop: "stop", queued: "none", onboard: "full", atDoor: "stop", delivered: "done", noRoute: "off", offline: "off" };
export const COURIER_MARK: Record<CourierState, Mark> = { idle: "none", patrol: "empty", toShop: "empty", toDoor: "full", atShop: "stop", atDoor: "stop", blocked: "off", offline: "off" };
const ROWS = 60;

interface RowProps { code: string; order: number; time: string; place: string; unit: string; state: OrderState; text: string; late: number; draggable: boolean; chosen: boolean }
const OrderRow = memo(function OrderRow(p: RowProps) {
  const { city, t, startDrag } = useUi();
  return (
    <li className="order" data-late={p.late > 0 || undefined} data-chosen={p.chosen || undefined}>
      <button className="open" onClick={() => city.select({ order: p.order })} id={`order-${p.order}`}>
        <span className="time">{p.time}</span>
        <span className="where"><b>{p.place}</b></span>
        <span className="state"><Shape mark={ORDER_MARK[p.state]} late={p.late > 0} />{p.text}{p.late > 0 && <em>+{p.late} {t.min}</em>}<i><span>{p.code}{p.unit && ", "}</span>{p.unit}</i></span>
      </button>
      {p.draggable && <span className="grip" title={t.reassignHint} onPointerDown={(e) => startDrag(p.order, e)}><Grip /></span>}
    </li>
  );
});

function Orders() {
  const { city, t } = useUi();
  const s = useCity();
  const open = (o: Order) => o.status !== "delivered";
  const pool = s.orders.filter((o) => matches(o, s.filter));
  const lists: Record<OrderFilter, Order[]> = {
    active: pool.filter(open).sort((a, b) => Number(b.noRoute) - Number(a.noRoute) || a.eta - b.eta),
    late: pool.filter((o) => isLate(o)).sort((a, b) => Number(open(b)) - Number(open(a)) || b.eta - a.eta),
    delivered: pool.filter((o) => !open(o)).sort((a, b) => b.deliveredAt - a.deliveredAt),
  };
  const list = lists[s.list];
  return (
    <>
      <div className="chips" role="group" aria-label={t.tabs.orders}>
        {(["active", "late", "delivered"] as const).map((k) => (
          <button key={k} aria-pressed={s.list === k} onClick={() => city.set({ list: k })}>{t.filters[k]} <b>{s.phase === "ready" ? lists[k].length : ""}</b></button>
        ))}
      </div>
      {s.phase === "loading" ? <ul className="orders" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <li className="order ghost" key={i} />)}</ul>
        : list.length === 0 ? <p className="empty">{!s.orders.length ? t.noOrders : filtering(s.filter) ? t.noneInZone : s.list === "late" ? t.allClear : t.noOrders}</p>
        : (
          <ul className="orders">
            {list.slice(0, ROWS).map((o) => {
              const state = orderState(o, s);
              return (
                <OrderRow key={o.id} order={o.id} code={orderCode(o.id)} state={state} text={t.status[state]} time={state === "noRoute" ? "--:--" : hhmm(o.status === "delivered" ? o.deliveredAt : o.eta)}
                  place={`${s.info!.merchants[o.merchant].name}, ${s.info!.zones[o.zone]}`} unit={o.courier >= 0 ? unit(o.courier) : ""}
                  late={isLate(o) ? Math.max(0, lateMinutes(o)) : 0} draggable={s.live && (o.status === "assigned" || o.status === "waiting")} chosen={s.selection.order === o.id} />
              );
            })}
          </ul>
        )}
    </>
  );
}

function Couriers() {
  const { city, t } = useUi();
  const s = useCity();
  const rank: Record<CourierState, number> = { offline: 0, blocked: 0, toDoor: 1, atDoor: 1, toShop: 2, atShop: 2, patrol: 3, idle: 3 };
  const list = s.couriers.map((c) => ({ c, state: courierState(c) })).sort((a, b) => rank[a.state] - rank[b.state] || a.c.id - b.c.id);
  return (
    <ul className="orders">
      {list.map(({ c, state }) => {
        const n = c.stops.filter((x) => x.kind === "drop").length;
        return (
          <li key={c.id} className="order courier" data-courier={c.id}>
            <button className="open" onClick={() => city.select({ courier: c.id })} id={`courier-${c.id}`}>
              <span className="time">{unit(c.id)}</span>
              <span className="where"><b>{courierName(s.seed, c.id)}</b><span>{t.load(n)}</span></span>
              <span className="state"><Shape mark={COURIER_MARK[state]} />{t.phase[state]}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const TABS = ["orders", "couriers", "day"] as const;

export function Board() {
  const { city, t } = useUi();
  const s = useCity();
  const tabs = useRef<HTMLDivElement>(null);
  const detail = s.selection.courier !== null || s.selection.order !== null;

  const keys = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const next = (TABS.indexOf(s.tab) + step + TABS.length) % TABS.length;
    city.set({ tab: TABS[next] });
    (tabs.current?.children[next] as HTMLElement | undefined)?.focus();
  };

  if (detail && s.phase === "ready") return <div className="board" id="lista"><Detail key={`${s.selection.courier}-${s.selection.order}`} /></div>;
  return (
    <div className="board" id="lista">
      <div className="tabs" role="tablist" aria-label={t.sheet} ref={tabs} onKeyDown={keys}>
        {TABS.map((k) => <button key={k} role="tab" id={`tab-${k}`} aria-selected={s.tab === k} aria-controls="tabpanel" tabIndex={s.tab === k ? 0 : -1} onClick={() => city.set({ tab: k })}>{t.tabs[k]}</button>)}
      </div>
      {filtering(s.filter) && (
        <p className="filtering">
          <span>{[s.filter.zone !== null && s.info?.zones[s.filter.zone], s.filter.slot !== null && hhmm(37_800_000 + s.filter.slot * 1_800_000), s.filter.late !== null && (s.filter.late ? t.day.late : t.day.onTime)].filter(Boolean).join(", ")}</span>
          <button className="link" onClick={() => city.set({ filter: { zone: null, slot: null, late: null } })}>{t.clearFilter}</button>
        </p>
      )}
      <div className="scroll" role="tabpanel" id="tabpanel" aria-labelledby={`tab-${s.tab}`} tabIndex={0}>
        {s.tab === "orders" ? <Orders /> : s.tab === "couriers" ? <Couriers /> : <Day />}
      </div>
    </div>
  );
}
