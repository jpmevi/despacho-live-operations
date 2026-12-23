"use client";
import { courierState } from "@/client/derive.ts";
import { useCity, useUi } from "./context.ts";
import { Barrier, Rain, Rush, Signal } from "./icons.tsx";

/** Buttons that disturb the city. Yellow is reserved for the one that closes a street. */
export function Toolbar() {
  const { city, t } = useUi();
  const s = useCity();
  const off = s.phase !== "ready" || s.dayOver || s.searching;
  const lost = s.couriers.filter((c) => !c.online);

  const closeStreet = () => { if (s.picking) city.set({ picking: false }); else void city.closeBusiest(); };
  const dropCourier = () => {
    if (lost.length) return lost.forEach((c) => city.act({ type: "online", courier: c.id }));
    // The chosen courier, or the one whose absence matters most.
    const chosen = s.selection.courier ?? s.couriers.filter((c) => courierState(c) === "toShop").sort((a, b) => b.stops.length - a.stops.length || a.id - b.id)[0]?.id ?? 0;
    city.act({ type: "offline", courier: chosen });
  };

  return (
    <div className="toolbar" role="group" aria-label={t.situations}>
      <button className="sign" disabled={off} aria-busy={s.searching} onClick={closeStreet}><Barrier />{s.searching ? t.searching : s.picking ? t.cancel : t.close}</button>
      <button className="tool pick" disabled={off} aria-pressed={s.picking} onClick={() => city.set({ picking: !s.picking })}>{t.pickStreet}</button>
      <button className="tool" disabled={off} aria-pressed={s.rain} onClick={() => city.act({ type: "rain", on: !s.rain })}><Rain />{t.rain}</button>
      <button className="tool" disabled={off} aria-pressed={s.rush} onClick={() => city.act({ type: "rush", on: !s.rush })}><Rush />{t.rush}</button>
      <button className="tool" disabled={off} aria-pressed={lost.length > 0} onClick={dropCourier}><Signal />{lost.length ? t.bringBack : t.dropCourier}</button>
    </div>
  );
}
