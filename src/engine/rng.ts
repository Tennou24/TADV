/**
 * Deterministic seedable PRNG (Mulberry32).
 * Every roll advances the seed stored in GameState so runs are reproducible and undoable.
 */
export interface RngStep {
  value: number; // [0, 1)
  seed: number;
}

export function nextRandom(seed: number): RngStep {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return {
    value,
    seed: (seed + 0x6d2b79f5) | 0,
  };
}

export function randomInt(seed: number, minInclusive: number, maxInclusive: number): RngStep {
  const min = Math.ceil(Math.min(minInclusive, maxInclusive));
  const max = Math.floor(Math.max(minInclusive, maxInclusive));
  const step = nextRandom(seed);
  return {
    value: min + Math.floor(step.value * (max - min + 1)),
    seed: step.seed,
  };
}

export function weightedPick<T extends { weight: number }>(
  seed: number,
  items: T[],
): { item: T; seed: number } | null {
  if (items.length === 0) return null;
  const totalWeight = items.reduce((sum, entry) => sum + Math.max(0, entry.weight), 0);
  if (totalWeight <= 0) return { item: items[0], seed };
  const step = nextRandom(seed);
  let target = step.value * totalWeight;
  for (const entry of items) {
    target -= Math.max(0, entry.weight);
    if (target <= 0) {
      return { item: entry, seed: step.seed };
    }
  }
  return { item: items[items.length - 1], seed: step.seed };
}
