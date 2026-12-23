import type { Rate } from "./time.ts";

/** Everything a visitor can do to a city. The server stores only this list. */
export type Action =
  | { type: "close"; segments: number[]; name: string }
  | { type: "reopen"; ref: number }
  | { type: "rain"; on: boolean }
  | { type: "rush"; on: boolean }
  | { type: "offline"; courier: number }
  | { type: "online"; courier: number }
  | { type: "assign"; order: number; courier: number }
  | { type: "speed"; rate: Rate };

export type CityEvent = Action & {
  seq: number;
  /** Simulated time, ms since midnight. */
  at: number;
  /** Real time when it was accepted, epoch ms. */
  wall: number;
};
