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
    const early = restoreSimulation(serializeSimulation(advanceTicks({ ...initial, rng }, 6).state));
    expect(early.rng.state).toBe(0xda56f3eb);
    expect(sequence(early.rng)).toEqual(sequence(rng));
    const current = advanceTicks(early, 44).state;
    const save = serializeSimulation(current);
    const restored = restoreSimulation(save);
    expect(restored).toEqual(current);
    expect(restored.rng).not.toEqual(rng);
    expect(sequence(restored.rng)).toEqual(sequence(current.rng));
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
      { ...initial, simulationSchemaVersion: 4 }, { ...initial, engineVersion: 'future' },
      { ...initial, simulationSchemaVersion: 2 }, { ...initial, rulesetVersion: 'ruleset-v2' },
      { ...initial, engineVersion: 'engine-v2' }, { ...initial, ai: undefined },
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

describe('AI-06/34/36/52 · v3 saves', () => {
  const state = advanceTicks(createSimulation(42), 14).state;
  const { ai } = state;
  const row = ai.records[0]!;
  const others = ai.records.slice(1);

  function rejectRow(patch: object) {
    const records = [{ ...row, ...patch }, ...others];
    const json = JSON.stringify({ ...state, ai: { ...ai, records } });
    expect(() => restoreSimulation(json), JSON.stringify(patch)).toThrow();
  }

  it('keeps saved order, traits and historical decisions after display and goal changes', () => {
    const world = structuredClone(state.world);
    const country = world.countries[0]!;
    country.currentName = 'Renamed';
    country.flagRef = 'changed';
    country.codes.iso2 = 'ZZ';
    const profile = { aggression: 0, riskTolerance: 100, developmentPreference: 0 };
    expect(row.intent).toMatchObject({ createdTick: 7, expiresTick: 21, goalAtDecision: 'development' });
    const changed = { ...row, profile, goal: 'defense' as const, goalSinceTick: 14 };
    const edited = { ...state, world, ai: { ...ai, records: [changed, ...others].reverse() } };
    expect(restoreSimulation(serializeSimulation(edited))).toEqual(edited);
  });

  it('requires a valid AI version, clock and one record per actual country ID', () => {
    for (const invalid of [
      null, [], { ...ai, version: 'ai-v2' }, { ...ai, samples: [] }, { ...ai, aiStartTick: undefined },
      ...[-1, 0.5, 7, 15, '0'].map(aiStartTick => ({ ...ai, aiStartTick })),
      { ...ai, records: null }, { ...ai, records: others }, { ...ai, records: [null, ...others] },
    ]) expect(() => restoreSimulation(JSON.stringify({ ...state, ai: invalid }))).toThrow();
    for (const countryId of ['c-999', others[0]!.countryId, undefined]) rejectRow({ countryId });
  });

  it('validates profiles, goal and evaluation times before saving or restoring', () => {
    for (const patch of [
      { log: [] }, { lastDecision: undefined }, { profile: null }, { goal: 'unknown' },
      { goal: null }, { goalSinceTick: null }, { goalSinceTick: 0 }, { goalSinceTick: 8 },
      { goalSinceTick: 14, lastEvaluationTick: 7 }, { lastEvaluationTick: 21 },
      { lastEvaluationTick: 13 }, { lastEvaluationTick: null },
      { profile: { ...row.profile, riskTolerance: 0.5 } }, { profile: { ...row.profile, aggression: -1 } },
      { profile: { ...row.profile, developmentPreference: 101 } }, { profile: { ...row.profile, other: 1 } },
    ]) rejectRow(patch);
    const records = [{ ...row, profile: { ...row.profile, aggression: NaN } }, ...others];
    expect(() => serializeSimulation({ ...state, ai: { ...ai, records } })).toThrow();
  });

  it('checks the historical decision even after the active intent is gone', () => {
    const last = row.lastDecision!;
    for (const patch of [
      { action: 'unknown' }, { goalAtDecision: 'unknown' }, { targetCountryId: 'c-2' },
      { createdTick: 0 }, { createdTick: 8 }, { createdTick: 21 },
      { score: 49 }, { score: 50.5 }, { score: 101 }, { score: undefined }, { expiresTick: 21 },
      { reasonCodes: [] }, { reasonCodes: ['other'] }, { reasonCodes: ['weighted-choice', 'hold'] },
      { reasonCodes: ['sole-candidate', 'goal-match', 'goal-match'] },
    ]) rejectRow({ intent: null, lastDecision: { ...last, ...patch } });
    rejectRow({ intent: null, lastDecision: null });
  });

  it('requires the active intent, decision and deadlines to describe the same choice', () => {
    const intent = row.intent!;
    // Even matching fields cannot describe a sole 53-point action: hold also qualifies.
    rejectRow({ intent: { ...intent, score: 53 }, lastDecision: { ...row.lastDecision, score: 53 } });
    for (const patch of [
      { action: 'hold' }, { goalAtDecision: 'survival' }, { createdTick: 14 }, { expiresTick: 20 },
      { targetCountryId: 'c-2' }, { score: intent.score === 50 ? 51 : 50 },
      { reasonCodes: ['weighted-choice', 'goal-match'] }, { actorCountryId: 'c-2' },
    ]) rejectRow({ intent: { ...intent, ...patch } });
    rejectRow({ lastDecision: null });
    rejectRow({ nextActionTick: 20 });
    const waits = row.cooldownUntil;
    for (const patch of [
      { [intent.action]: 34 }, { stabilize: undefined }, { hold: 35 },
      { prepareDefense: 28 }, { prepareDefense: 36 }, { prepareDefense: 49 },
    ]) rejectRow({ cooldownUntil: { ...waits, ...patch } });
    const expired = advanceTicks(state, 7).state;
    const records = [row, ...expired.ai.records.slice(1)];
    expect(() => restoreSimulation(JSON.stringify({ ...expired, ai: { ...ai, records } }))).toThrow();
  });

  it('preserves past waits across a hold and rejects deadlines derived from that hold', () => {
    const next = advanceTicks(state, 7).state;
    const hold = next.ai.records.find(mind => mind.lastDecision?.action === 'hold')!;
    expect(hold).toMatchObject({ intent: null, nextActionTick: 21, lastDecision: { createdTick: 21, score: 45 } });
    expect(restoreSimulation(serializeSimulation(next))).toEqual(next);
    for (const patch of [
      { nextActionTick: 35 }, { lastDecision: null }, { lastDecision: { ...hold.lastDecision, score: 50 } },
    ]) {
      const records = next.ai.records.map(mind => mind === hold ? { ...mind, ...patch } : mind);
      expect(() => restoreSimulation(JSON.stringify({ ...next, ai: { ...ai, records } }))).toThrow();
    }
  });

  it('rejects active goals or intents on excluded countries and accepts their history', () => {
    const world = structuredClone(state.world);
    world.countries[0]!.participation = 'ineligible';
    const excluded = { ...state, world };
    expect(() => restoreSimulation(JSON.stringify(excluded))).toThrow();
    const records = [{ ...row, goal: null, goalSinceTick: null, intent: null }, ...others];
    const cleared = { ...excluded, ai: { ...ai, records } };
    expect(restoreSimulation(serializeSimulation(cleared))).toEqual(cleared);
    world.countries.find(country => country.sourceRef === 'SADR')!.status = 'extinct';
    expect(() => restoreSimulation(JSON.stringify(cleared))).toThrow();
  });
});
