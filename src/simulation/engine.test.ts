import { createInitialWorld } from '../world/state';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildSituations } from './ai/analysis';
import { goals } from './ai/decision';
import { elapsedDays, nextDate } from './calendar';
import { advanceTick, advanceTicks } from './engine';
import baseline from './fixtures/v2-baseline.json';
import { nextRandom } from './random';
import { createSimulation, restoreSimulation, serializeSimulation } from './state';

describe('Gregorian calendar', () => {
  it.each([
    ['0001-01-01', '0001-01-02'],
    ['0099-12-31', '0100-01-01'],
    ['2026-02-28', '2026-03-01'],
    ['2026-12-31', '2027-01-01'],
    ['2028-02-28', '2028-02-29'],
    ['2028-02-29', '2028-03-01'],
    ['2100-02-28', '2100-03-01'],
    ['2400-02-28', '2400-02-29'],
    ['9999-12-30', '9999-12-31'],
  ])('advances %s to %s', (from, to) => {
    expect(nextDate(from)).toBe(to);
    expect(elapsedDays(from, to)).toBe(1);
  });

  it('counts days across the entire supported range', () => {
    expect(elapsedDays('0001-01-01', '9999-12-31')).toBe(3652058);
  });

  it('rejects noncanonical dates and impossible calendar days without rollover', () => {
    for (const date of ['0000-01-01', '10000-01-01', '2026-00-01', '2026-13-01', '2026-01-00',
      '2026-04-31', '2100-02-29', '2026-2-01', ' 2026-01-01', '2026-01-01 ', '2026-01-01\n']) {
      expect(() => createSimulation(1, { startDate: date })).toThrow();
    }
  });
});

describe('requested daily ticks', () => {
  const initial = createSimulation(0, { world: createInitialWorld(), startDate: '2026-12-06' });

  it('starts at tick zero and preserves all references on a zero-day request', () => {
    expect(initial).toMatchObject({
      startDate: '2026-12-06', currentDate: '2026-12-06', tickCount: 0,
      rng: { algorithm: 'mulberry32-v1', initialSeed: 0, state: 0 },
    });
    const result = advanceTicks(initial, 0);
    expect(result.state).toBe(initial);
    expect(result.counts).toEqual({ daily: 0, weekly: 0, monthly: 0 });
  });

  it('checks weekly cycles on completed ticks and retains all intermediate cycles', () => {
    let current = initial;
    const weekly = [];
    for (let i = 0; i < 27; i++) {
      const { state, cycles } = advanceTick(current);
      expect(cycles.daily).toBe(true);
      expect(cycles.monthly).toBe(state.currentDate === '2027-01-01');
      if (cycles.weekly) weekly.push(state.tickCount);
      if (i === 0) expect(state.currentDate).toBe('2026-12-07');
      if (i === 6) expect(state.currentDate).toBe('2026-12-13');
      current = state;
    }
    expect(weekly).toEqual([7, 14, 21]);
    const batch = advanceTicks(initial, 27);
    expect(batch.counts).toEqual({ daily: 27, weekly: 3, monthly: 1 });
    expect(batch.state).toEqual(current);
    expect(initial.tickCount).toBe(0);
    expect(initial.currentDate).toBe(initial.startDate);
  });

  it('allows simultaneous weekly and monthly cycles after leap day', () => {
    const start = createSimulation(42, { startDate: '2028-02-23' });
    const leapDay = advanceTicks(start, 6).state;
    expect(leapDay.currentDate).toBe('2028-02-29');
    expect(advanceTick(leapDay).cycles).toEqual({ daily: true, weekly: true, monthly: true });
  });

  it('rejects inconsistent clocks and invalid requests before advancing', () => {
    for (const count of [-1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1, Number.MAX_SAFE_INTEGER]) {
      expect(() => advanceTicks(initial, count)).toThrow();
    }
    const inconsistent = { ...initial, tickCount: 1 };
    expect(() => advanceTick(inconsistent)).toThrow();
    expect(() => advanceTicks(inconsistent, 0)).toThrow();
  });

  it('leaves both inputs intact when single and batch requests exceed the last day', () => {
    const start = createSimulation(1, { startDate: '9999-12-30' });
    const before = serializeSimulation(start);
    expect(() => advanceTicks(start, 2)).toThrow();
    expect(serializeSimulation(start)).toBe(before);
    const end = advanceTick(start).state;
    const finalSave = serializeSimulation(end);
    expect(() => advanceTick(end)).toThrow();
    expect(serializeSimulation(end)).toBe(finalSave);
    expect(advanceTicks(end, 0).state).toBe(end);
  });

  it.each([
    [365, '2027-12-06', 52, 12],
    [3653, '2036-12-06', 521, 120],
    [18263, '2076-12-06', 2609, 600],
    [36524, '2126-12-06', 5217, 1200],
  ] as const)('executes %i days with a shared world through %s', (days, date, weeks, months) => {
    const { state, counts } = advanceTicks(initial, days);
    expect(counts).toEqual({ daily: days, weekly: weeks, monthly: months });
    expect(state.currentDate).toBe(date);
    expect(state.tickCount).toBe(days);
    expect(state.world).toBe(initial.world);
    const reference = baseline.growth.find(row => row.tick === days)!;
    expect(reference).toMatchObject({ date, weekly: weeks, monthly: months });
    expect(createHash('sha256').update(JSON.stringify(state.world)).digest('hex')).toBe(baseline.worldSha256);
    expect(createHash('sha256').update(JSON.stringify(state.countryStats)).digest('hex')).toBe(reference.statsSha256);
    expect(state.rng.initialSeed).toBe(initial.rng.initialSeed);
    expect(state.ai.records.every(row => row.lastEvaluationTick === weeks * 7)).toBe(true);
    expect(state.world.countries).toHaveLength(202);
    expect(state.world.countries.every(country => country.participation === 'undecided')).toBe(true);
    expect(state.world.territories).toHaveLength(265);
    expect(state.countryStats.filter(s => s.populationMilli === null)).toHaveLength(3);
    expect(state.countryStats.filter(s => s.economyMilli === null)).toHaveLength(6);
    expect(state.countryStats.filter(s => s.militaryMilli === null)).toHaveLength(6);
    const restored = restoreSimulation(serializeSimulation(state));
    expect(restored.rng).toEqual(state.rng);
    expect(restored.ai).toEqual(state.ai);
    expect(restored.countryStats).toEqual(state.countryStats);
    expect(restored.world).toEqual(initial.world);
    expect(advanceTick(restored)).toEqual(advanceTick(state));
  }, 120_000);
});

describe('weekly country decisions in the daily engine', () => {
  it.each([
    [0, [6, 47, 81, 68]], [42, [7, 64, 70, 61]], [4294967295, [6, 59, 80, 57]],
  ] as const)('AI-01–07 / 25 · shares daily references and makes the first decisions at 7 for seed %i', (seed, expected) => {
    const initial = createSimulation(seed);
    const six = advanceTicks(initial, 6).state;
    expect(six.ai).toBe(initial.ai);
    expect(six.ai.records.every(row => row.lastEvaluationTick === null && row.lastDecision === null)).toBe(true);
    const { state, weekly } = advanceTick(six, () => 1);
    expect(weekly).toEqual({ aiMs: 0, multiple: 0, draws: 0 });
    expect(state.rng).toBe(initial.rng);
    expect(state.world).toBe(initial.world);
    expect(state.countryStats).toBe(initial.countryStats);
    expect(goals.map(goal => state.ai.records.filter(row => row.goal === goal).length)).toEqual(expected);
    expect(state.ai.records.every(row => row.intent?.createdTick === 7 &&
      row.lastDecision?.reasonCodes.includes('goal-match'))).toBe(true);
  });

  it('AI-23–28 / 47 / 50 · keeps decisions until expiry, then replays actual weighted draws in numeric ID order', () => {
    const start = createSimulation(42);
    const first = advanceTicks(start, 7).state;
    const before = advanceTicks(first, 13).state;
    expect(before.ai.records.every((row, i) => row.lastEvaluationTick === 14 &&
      row.lastDecision === first.ai.records[i]!.lastDecision && row.intent === first.ai.records[i]!.intent)).toBe(true);
    const { state, weekly } = advanceTick(before, () => 12);
    const draws = state.ai.records.filter(row => row.lastDecision?.reasonCodes.includes('weighted-choice')).length;
    expect(draws).toBeGreaterThan(0);
    expect(weekly).toEqual({ multiple: draws, draws, aiMs: 0 });
    let rng = start.rng;
    for (let i = 0; i < draws; i++) rng = nextRandom(rng).rng;
    expect(state.rng).toEqual(rng);
    expect(state.world).toBe(start.world);
    expect(state.countryStats).toBe(start.countryStats);
    expect(state.ai.records.every((row, i) => row.lastDecision?.createdTick === 21 &&
      row.lastDecision.action !== first.ai.records[i]!.intent!.action)).toBe(true);
    const shuffled = {
      ...start, world: { ...start.world, countries: [...start.world.countries].reverse() },
      countryStats: [...start.countryStats].reverse(), ai: { ...start.ai, records: [...start.ai.records].reverse() },
    };
    const reordered = advanceTicks(shuffled, 21).state;
    expect(reordered.rng).toEqual(rng);
    expect(reordered.ai.records).toEqual([...state.ai.records].reverse());
    expect(shuffled.world.countries[0]!.id).toBe('c-202');
    expect(shuffled.countryStats[0]!.countryId).toBe('c-202');
    expect(advanceTicks(start, 21).state).toEqual(state);
  });

  it('AI-26 · uses the newly grown economy on a shared leap-month and weekly boundary', () => {
    const before = advanceTicks(createSimulation(42, { startDate: '2028-02-23' }), 6).state;
    // Synthetic economy just below the rounding boundary for relative score 33.
    const stats = before.countryStats.map(row => row.countryId === 'c-1'
      ? { ...row, economyMilli: 21_245_000, economyRatePpt: 40_000_000_000 } : row);
    const { state } = advanceTick({ ...before, countryStats: stats });
    expect(buildSituations(before.world, stats).get('c-1')!.e).toBe(32);
    expect(buildSituations(state.world, state.countryStats).get('c-1')!.e).toBe(33);
    expect(state.ai.records[0]!.lastDecision).toMatchObject({ action: 'develop', score: 89 });
  });

  it('AI-08–12 / 45 · keeps excluded records and distinguishes zero, unknown and tiny values for a year', () => {
    const first = advanceTicks(createSimulation(42), 7).state;
    const world = structuredClone(first.world);
    const extinct = world.countries.find(row => row.sourceRef === 'SADR')!;
    extinct.status = 'extinct';
    world.countries[1]!.participation = 'ineligible';
    const countryStats = first.countryStats.map(row => row.countryId === 'c-1'
      ? { ...row, populationMilli: 0, economyMilli: 0, militaryMilli: 0 } : row);
    const { state } = advanceTicks({ ...first, world, countryStats }, 358);
    const minds = new Map(state.ai.records.map(row => [row.countryId, row]));
    for (const id of [extinct.id, world.countries[1]!.id]) {
      const old = first.ai.records.find(row => row.countryId === id)!;
      expect(old.intent).not.toBeNull();
      expect(minds.get(id)).toEqual({ ...old, goal: null, goalSinceTick: null, intent: null });
    }
    expect(state.countryStats[0]).toMatchObject({ populationMilli: 0, economyMilli: 0, militaryMilli: 0 });
    expect(minds.get('c-1')!.goal).toBe('development');
    for (const ref of ['NRU', 'TUV', 'VAT', 'SML']) {
      const id = world.countries.find(row => row.sourceRef === ref)!.id;
      expect(minds.get(id)!.lastEvaluationTick).toBe(364);
      if (ref === 'SML' || ref === 'VAT') expect(minds.get(id)!.goal).toBe('survival');
    }
    expect(restoreSimulation(serializeSimulation(state))).toEqual(state);
  });

  it('AI-29 · discards growth and pending draws if the final country is invalid', () => {
    const start = createSimulation(42, { startDate: '2026-12-11' });
    const before = advanceTicks(start, 20).state;
    const success = advanceTick(before, () => 0);
    expect(success.cycles).toMatchObject({ monthly: true, weekly: true });
    expect(success.weekly!.draws).toBeGreaterThan(0);
    const records = [...before.ai.records];
    records[201] = { ...records[201]!, nextActionTick: -1 };
    const bad = { ...before, ai: { ...before.ai, records } };
    const snapshot = structuredClone(bad);
    expect(() => advanceTick(bad)).toThrow();
    expect(() => advanceTicks(bad, 2)).toThrow();
    expect(bad).toEqual(snapshot);
    expect(bad.rng).toBe(start.rng);
    expect(bad.countryStats).toBe(start.countryStats);
  });
});
