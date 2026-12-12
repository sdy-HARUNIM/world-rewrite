import { describe, expect, it } from 'vitest';
import { allocateCountryId, allocateTerritoryId } from '../world/ids';
import { createInitialWorld, restoreWorld, serializeWorld } from '../world/state';
import { advanceTicks } from './engine';
import { createRandom, nextRandom, type RandomState } from './random';
import { createSimulation, restoreSimulation, serializeSimulation } from './state';

function sequence(rng: RandomState) {
  const values = [];
  for (let i = 0; i < 5; i++) {
    const draw = nextRandom(rng);
    values.push(draw.value * 4294967296);
    rng = draw.rng;
  }
  return values;
}

describe('mulberry32-v1', () => {
  it.each([
    [0, [1144304738, 1416247, 958946056, 627933444, 2007157716]],
    [1, [2693262067, 11749833, 2265367787, 4213581821, 4159151403]],
    [4294967295, [3850105811, 813802916, 3073704848, 4054706436, 3630262831]],
  ] as const)('matches the fixed uint32 vector for seed %i', (seed, expected) => {
    const rng = createRandom(seed);
    expect(sequence(rng)).toEqual(expected);
    expect(sequence(rng)).toEqual(expected);
    expect(rng.state).toBe(seed);
  });

  it('wraps the internal counter independently of the mixed output', () => {
    const { rng, value } = nextRandom(createRandom(0xffffffff));
    expect(rng).toEqual({ algorithm: 'mulberry32-v1', initialSeed: 0xffffffff, state: 0x6d2b79f4 });
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(1);
    expect(sequence({ ...rng, initialSeed: 0 })).toEqual(sequence(rng));
  });

  it('rejects invalid seeds and counters before uint32 coercion', () => {
    for (const value of [-1, 0.5, NaN, Infinity, -Infinity, 4294967296]) {
      expect(() => createSimulation(value)).toThrow();
      expect(() => nextRandom({ ...createRandom(0), state: value })).toThrow();
    }
    // @ts-expect-error Exercise untyped callers.
    expect(() => createSimulation('1')).toThrow();
  });
});

describe('simulation save boundaries', () => {
  const initial = createSimulation(1);

  it('continues the exact sequence and calendar from a midstream save', () => {
    const rng = nextRandom(nextRandom(initial.rng).rng).rng;
    const current = advanceTicks({ ...initial, rng }, 50).state;
    const save = serializeSimulation(current);
    const restored = restoreSimulation(save);
    expect(restored).toEqual(current);
    expect(restored.rng.state).toBe(0xda56f3eb);
    expect(sequence(restored.rng)).toEqual(sequence(rng));
    expect(advanceTicks(restored, 365)).toEqual(advanceTicks(current, 365));
    expect(serializeSimulation(restored)).toBe(save);
  });

  it('starts a separate simulation from a legacy save with explicit date and seed', () => {
    const world = createInitialWorld();
    allocateCountryId(world);
    allocateTerritoryId(world);
    const legacy = serializeWorld(world);
    const source = restoreWorld(legacy);
    expect(source).not.toHaveProperty('rng');
    expect(source).not.toHaveProperty('currentDate');
    const state = createSimulation(98, { world: source, startDate: '0001-01-01' });
    expect(state.rng.state).toBe(98);
    expect(state.currentDate).toBe('0001-01-01');
    expect(state.world).not.toBe(source);
    expect(Object.isFrozen(state.world.countries[0]!.identity)).toBe(true);
    source.countries[0]!.currentName = 'Changed';
    allocateCountryId(source);
    expect(serializeWorld(state.world)).toBe(legacy);
    expect(restoreSimulation(serializeSimulation(state)).world).toEqual(world);
    expect(() => restoreSimulation(legacy)).toThrow();
    expect(() => restoreWorld(serializeSimulation(state))).toThrow();
    // @ts-expect-error Legacy worlds require an explicit start date.
    expect(() => createSimulation(98, { world })).toThrow();
  });

  it('rejects malformed JSON, missing or extra fields, incompatible versions and clocks', () => {
    expect(() => restoreSimulation('{')).toThrow();
    for (const input of [null, [], {}, { ...initial, world: undefined }, { ...initial, camera: {} },
      { ...initial, simulationSchemaVersion: 2 }, { ...initial, engineVersion: 'future' },
      { ...initial, rulesetVersion: 2 }, { ...initial, tickCount: '0' },
      { ...initial, tickCount: -1 }, { ...initial, tickCount: 1 },
      { ...initial, currentDate: '2026-12-05' }, { ...initial, startDate: '2026-02-29' }]) {
      expect(() => restoreSimulation(JSON.stringify(input))).toThrow();
    }
    expect(() => serializeSimulation({ ...initial, tickCount: 0.5 })).toThrow();
  });

  it('validates every RNG field on restore', () => {
    const rng = initial.rng;
    for (const bad of [null, [], { ...rng, algorithm: 'unknown' }, { ...rng, initialSeed: undefined },
      { ...rng, initialSeed: '1' }, { ...rng, state: -1 }, { ...rng, state: 4294967296 }, { ...rng, extra: 1 }]) {
      expect(() => restoreSimulation(JSON.stringify({ ...initial, rng: bad }))).toThrow();
    }
  });

  it('enforces the world decoder at creation, save and restore boundaries', () => {
    const world = initial.world;
    for (const bad of [
      { ...world, schemaVersion: 2 },
      { ...world, mapVersion: { ...world.mapVersion, source: 'other' } },
      { ...world, mapVersion: { ...world.mapVersion, geometrySha256: 'invalid' } },
      { ...world, nextCountryId: 1 },
      { ...world, issuedTerritoryIds: [] },
      { ...world, countries: world.countries.slice(1) },
      { ...world, territories: world.territories.slice(1) },
    ]) {
      expect(() => createSimulation(1, { world: bad, startDate: initial.startDate })).toThrow();
      expect(() => serializeSimulation({ ...initial, world: bad })).toThrow();
      expect(() => restoreSimulation(JSON.stringify({ ...initial, world: bad }))).toThrow();
    }
  });
});
