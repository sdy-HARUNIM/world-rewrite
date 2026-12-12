export const algorithm = 'mulberry32-v1';

export interface RandomState {
  readonly algorithm: typeof algorithm;
  readonly initialSeed: number;
  readonly state: number;
}

function uint32(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError('Expected uint32');
  }
  return value;
}

export function createRandom(seed: number): RandomState {
  return { algorithm, initialSeed: uint32(seed), state: seed };
}

export function readRandom(value: unknown): RandomState {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== 3 || !Object.hasOwn(value, 'algorithm') ||
      !Object.hasOwn(value, 'initialSeed') || !Object.hasOwn(value, 'state')) {
    throw new Error('Invalid RNG fields');
  }
  const rng = value as Record<string, unknown>;
  if (rng.algorithm !== algorithm) throw new Error('Unsupported RNG algorithm');
  return { algorithm, initialSeed: uint32(rng.initialSeed), state: uint32(rng.state) };
}

export function nextRandom(rng: RandomState) {
  const { initialSeed, state } = readRandom(rng);
  const next = (state + 0x6d2b79f5) >>> 0;
  let mixed = Math.imul(next ^ (next >>> 15), next | 1);
  mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
  const output = (mixed ^ (mixed >>> 14)) >>> 0;
  const nextRng: RandomState = { algorithm, initialSeed, state: next };
  return { value: output / 0x100000000, rng: nextRng };
}
