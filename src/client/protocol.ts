import type { Candidate, Courier, LogEntry, Order } from "@/core/engine.ts";
import type { CityEvent } from "@/core/events.ts";
import type { Clock } from "@/core/clock.ts";
import type { Path } from "@/core/path.ts";

export interface Place {
  lon: number;
  lat: number;
}
export interface CityInfo {
  zones: string[];
  merchants: { name: string; kind: string; lon: number; lat: number }[];
  extract: string;
}
export interface CourierView extends Omit<Courier, "leg"> {
  /** Changes identity only when the ride changes. */
  path: Path | null;
  lon: number;
  lat: number;
  /** Door or shop of each stop. */
  places: Place[];
}
export interface ClosureView {
  seq: number;
  name: string;
  lines: [number, number][][];
}
export interface Street {
  segments: number[];
  name: string;
  center: Place;
  riders: number;
}

export type ToWorker =
  | { type: "init"; seed: number; startedAt: number; offset: number; events: CityEvent[] }
  | { type: "events"; events: CityEvent[] }
  | { type: "past"; at: number; rate: number }
  | { type: "live" }
  | { type: "sleep"; on: boolean }
  | { type: "suggest"; id: number }
  | { type: "street"; id: number; at: Place }
  | { type: "preview"; id: number; order: number };

export type FromWorker =
  | { type: "ready"; info: CityInfo }
  | {
      type: "model"; now: number; clock: Clock; live: boolean; reset: boolean; count: number;
      orders: Order[]; doors: [number, Place][]; couriers: CourierView[]; closures: ClosureView[]; rain: boolean; rush: boolean;
      /** Entries of the log from this position on. */
      logFrom: number; log: LogEntry[];
    }
  | { type: "street"; id: number; street: Street | null }
  | { type: "preview"; id: number; candidates: Candidate[] }
  | { type: "failed" };
