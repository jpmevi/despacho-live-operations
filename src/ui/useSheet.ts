"use client";
import { useEffect, type RefObject } from "react";

export type Snap = "peek" | "half" | "full";
const NARROW = "(max-width: 899px)";

/**
 * Bottom sheet for narrow screens. While a finger is down the sheet is the
 * finger; on release it settles with the speed it had. Writes transform on the
 * sheet itself, so its children are never restyled while it moves.
 */
export function useSheet(sheet: RefObject<HTMLElement | null>, handle: RefObject<HTMLElement | null>, snap: Snap, setSnap: (s: Snap) => void, onMove: (visible: number) => void, onGrab: (held: boolean) => void) {
  useEffect(() => {
    const el = sheet.current;
    const grab = handle.current;
    if (!el || !grab) return;
    const media = matchMedia(NARROW);
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const peek = () => parseFloat(getComputedStyle(el).getPropertyValue("--peek")) || 200;
    const stops = (): Record<Snap, number> => {
      const h = el.offsetHeight;
      return { full: 0, half: Math.max(0, h - Math.max(peek() + 160, innerHeight * 0.56)), peek: h - peek() };
    };
    let y = 0;
    let drag: { id: number; from: number; y: number; v: number; t: number; last: number; moved: boolean; tap: boolean } | null = null;
    const place = (next: number, ms: number) => {
      y = next;
      el.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.32, 0.72, 0, 1)` : "none";
      el.style.transform = media.matches ? `translateY(${next}px)` : "";
      onMove(media.matches ? el.offsetHeight - next : 0);
    };
    const settle = () => { if (media.matches) place(stops()[snap], calm.matches ? 0 : 420); else place(0, 0); };
    settle();

    const down = (e: PointerEvent) => {
      if (drag || !media.matches || (e.target as Element).closest("button:not(.handle), a, input")) return;
      // Catch the sheet where it is now, even halfway through a transition.
      y = new DOMMatrix(getComputedStyle(el).transform).m42;
      place(y, 0);
      drag = { id: e.pointerId, from: e.clientY, y, v: 0, t: e.timeStamp, last: e.clientY, moved: false, tap: !!(e.target as Element).closest(".handle") };
      grab.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = e.clientY - drag.from;
      if (Math.abs(dy) > 4) { if (!drag.moved) onGrab(true); drag.moved = true; }
      const dt = Math.max(1, e.timeStamp - drag.t);
      drag.v = 0.7 * ((e.clientY - drag.last) / dt) + 0.3 * drag.v;
      drag.t = e.timeStamp;
      drag.last = e.clientY;
      const low = stops().peek;
      let next = drag.y + dy;
      if (next < 0) next *= 0.2;
      if (next > low) next = low + (next - low) * 0.2;
      place(next, 0);
    };
    const up = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { v, moved, tap } = drag;
      drag = null;
      const all = stops();
      if (!moved) { if (tap) setSnap(snap === "peek" ? "half" : "peek"); else settle(); return; }
      const goal = y + v * 180;
      const next = (Object.keys(all) as Snap[]).sort((a, b) => Math.abs(all[a] - goal) - Math.abs(all[b] - goal))[0];
      const ms = calm.matches ? 0 : Math.round(Math.max(220, Math.min(480, Math.abs(all[next] - y) / Math.max(0.6, Math.abs(v)))));
      place(all[next], ms);
      setSnap(next);
      onGrab(false);
    };
    grab.addEventListener("pointerdown", down);
    grab.addEventListener("pointermove", move);
    grab.addEventListener("pointerup", up);
    grab.addEventListener("pointercancel", up);
    addEventListener("resize", settle);
    return () => {
      grab.removeEventListener("pointerdown", down);
      grab.removeEventListener("pointermove", move);
      grab.removeEventListener("pointerup", up);
      grab.removeEventListener("pointercancel", up);
      removeEventListener("resize", settle);
    };
  }, [sheet, handle, snap, setSnap, onMove, onGrab]);
}
