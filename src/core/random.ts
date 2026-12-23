/**
 * Counter-based random numbers. Every draw depends only on (seed, stream, index),
 * so replaying a city with extra events never shifts the numbers of unrelated orders.
 * Integer math only: results are identical on every device.
 */
export function hash(seed: number, stream: number, index: number): number {
  let h = (seed ^ Math.imul(stream + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = (h ^ Math.imul(index + 1, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

/** Integer in [0, n). */
export function pick(seed: number, stream: number, index: number, n: number): number {
  return hash(seed, stream, index) % n;
}

/** Integer in [min, max]. */
export function between(seed: number, stream: number, index: number, min: number, max: number): number {
  return min + (hash(seed, stream, index) % (max - min + 1));
}
