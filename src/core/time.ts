export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
/** Simulation times are milliseconds since local midnight of the simulated day. */
export const DAY_START = 10.5 * HOUR;
export const DAY_CLOSE = 22 * HOUR;
/** Clock reading when a visitor arrives: the city already has a morning behind it. */
export const ENTRY_TIME = 12 * HOUR + 20 * MINUTE;
export const RATES = [1, 10, 60] as const;
export type Rate = (typeof RATES)[number];
export const DEFAULT_RATE: Rate = 10;
