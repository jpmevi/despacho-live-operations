"use client";
import { createContext, useContext, useSyncExternalStore } from "react";
import type { City } from "@/client/city.ts";
import type { Dict, Lang } from "@/i18n.ts";

export interface Ui {
  city: City;
  t: Dict;
  lang: Lang;
  startDrag: (order: number, e: React.PointerEvent) => void;
  frame: (points: { lon: number; lat: number }[], maxZoom?: number) => void;
}
export const UiContext = createContext<Ui | null>(null);
export const useUi = () => useContext(UiContext)!;
export function useCity() {
  const { city } = useUi();
  return useSyncExternalStore(city.subscribe, city.get, () => city.get());
}
