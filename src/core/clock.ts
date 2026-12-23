import type { CityEvent } from "./events.ts";
import { DAY_CLOSE, DEFAULT_RATE, ENTRY_TIME, type Rate } from "./time.ts";

export interface Clock {
  wall: number;
  at: number;
  rate: Rate;
}

/** The shared clock: city start plus every speed change since. */
export function clockFrom(startedAt: number, events: readonly CityEvent[]): Clock {
  let clock: Clock = { wall: startedAt, at: ENTRY_TIME, rate: DEFAULT_RATE };
  for (const e of events) if (e.type === "speed") clock = { wall: e.wall, at: e.at, rate: e.rate };
  return clock;
}

export const readClock = (c: Clock, wall: number) =>
  Math.min(DAY_CLOSE, Math.round(c.at + Math.max(0, wall - c.wall) * c.rate));
