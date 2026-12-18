import { createInitialWorld } from '../world/state';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { advanceTick, advanceTicks } from './engine';
import { createSimulation, restoreSimulation, serializeSimulation, type SimulationState } from './state';
import { limits, validateValues, type CountryStats } from './stats';

// Test-only values chosen for simple fractions. No provider data or exceptions.
vi.mock('../data/stats/initial', async () => {
  const { default: countries } = await import('../data/world/countries.json');
  return {
    dataVersion: 'synthetic',
    initialStats: countries.map(({ id, sourceRef }) => ({
      countryId: id, sourceRef, populationMilli: 372_000_000, economyMilli: 18_600_000, militaryMilli: 372_000,
      populationRatePpt: 12_000_000_000, economyRatePpt: 24_000_000_000,
    })),
  };
});

function replaceFirst(state: SimulationState, patch: Partial<CountryStats>): SimulationState {
  return { ...state, countryStats: [{ ...state.countryStats[0]!, ...patch }, ...state.countryStats.slice(1)] };
}

function exact(s: CountryStats, key: 'population' | 'economy' | 'military') {
  return s[`${key}Milli`]! + s[`${key}Carry`]! / 1e15;
}

describe('monthly statistics with synthetic inputs', () => {
  const initial = createSimulation(42, { world: createInitialWorld(), startDate: '2026-12-06' });
  const january = createSimulation(42, { startDate: '2027-01-01' });
  function month(patch: Partial<CountryStats>) {
    return advanceTicks(replaceFirst(january, patch), 31).state.countryStats[0]!;
  }

  it('S08–11 / S13–14 · applies 26/31 once and targets the newly updated population and economy', () => {
    const last = advanceTicks(initial, 25).state;
    expect(last.countryStats).toBe(initial.countryStats);
    const next = advanceTick(last).state;
    expect(next.rng).toBe(last.rng);
    expect(next.ai).toBe(last.ai);
    expect(next.countryStats).not.toBe(last.countryStats);
    expect(next.currentDate).toBe('2027-01-01');
    const stats = next.countryStats[0]!;
    expect(stats).toMatchObject({ populationMilli: 372_312_000, economyMilli: 18_631_200, militaryMilli: 372_005 });
    expect(exact(stats, 'military')).toBeCloseTo(372000 + 312 * 0.02 * 26 / 31, 8);
    expect(advanceTick(next).state.countryStats).toBe(next.countryStats);
    expect(advanceTicks(next, 31).state.countryStats[0]!.populationMilli).toBe(
      Math.round(372_312_000 * (1 + 0.001 * (558_000_000 - 372_312_000) / 186_000_000)));
    expect(initial.countryStats[0]!.populationMilli).toBe(372_000_000);
  });

  it.each([
    ['2027-02-01', 28, 28], ['2028-02-23', 7, 29], ['2027-04-30', 1, 30], ['2027-07-31', 1, 31],
  ] as const)('S10 · prorates from %s by actual calendar days', (startDate, days, denominator) => {
    const state = createSimulation(42, { startDate });
    const { state: next, counts } = advanceTicks(state, days);
    expect(counts.monthly).toBe(1);
    expect(counts.weekly).toBe(Math.floor(days / 7));
    expect(exact(next.countryStats[0]!, 'population')).toBeCloseTo(372_000_000 + 372_000 * days / denominator, 6);
  });

  it('S12–14 / S16 · damps both signs, including a falling military target', () => {
    const falling = month({ populationRatePpt: -12_000_000_000, economyRatePpt: -12_000_000_000,
      populationMilli: 279_000_000, economyMilli: 13_950_000 });
    expect(falling.populationMilli).toBe(278_860_500);
    expect(falling.economyMilli).toBe(13_943_025);
    expect(exact(falling, 'military')).toBeCloseTo(372000 + (278860.5 - 372000) * 0.02, 7);
    const rising = month({ economyMilli: 46_500_000, populationMilli: 465_000_000 });
    expect(rising.economyMilli).toBe(46_546_500);
    expect(rising.populationMilli).toBe(465_232_500);
    expect(rising.populationMilli! - 465_000_000).toBeLessThan(month({}).populationMilli! - 372_000_000);
    for (const delta of [0, 99]) {
      const upper = { populationMilli: 558_000_000 + delta, economyMilli: 74_400_000 + delta };
      const lower = { populationMilli: 186_000_000 - delta, economyMilli: 9_300_000 - delta };
      expect(month(upper)).toMatchObject(upper);
      expect(month({ ...lower, populationRatePpt: -1e10, economyRatePpt: -1e10 })).toMatchObject(lower);
    }
  });

  it('S15 / S18 · accumulates sub-milli gains and losses, including after a month boundary', () => {
    for (const sign of [-1, 1]) {
      const start = replaceFirst(january, { populationMilli: 100, initialPopulationMilli: 100,
        populationRatePpt: sign * 12_000_000_000 });
      const first = advanceTicks(start, 31).state.countryStats[0]!;
      expect(first.populationMilli).toBe(100);
      expect(first.populationCarry).toBe(sign * 100_000_000_000_000);
      expect(advanceTicks(start, 365).state.countryStats[0]!.populationMilli).toBe(100 + sign);
    }
    expect(month({ populationRatePpt: 1, initialPopulationMilli: 1, populationMilli: 1 }).populationCarry).toBe(83);
  });

  it('S17 / S20 · handles zero, null, rate zero and technical limits without manufacturing values', () => {
    expect(month({ populationMilli: 0, initialPopulationMilli: 0, economyMilli: 0, initialEconomyMilli: 0,
      militaryMilli: 0, initialMilitaryMilli: 0 })).toMatchObject({ populationMilli: 0, economyMilli: 0, militaryMilli: 0 });
    expect(month({ economyMilli: null, initialEconomyMilli: null, economyCarry: null,
      militaryMilli: null, initialMilitaryMilli: null, militaryCarry: null }))
      .toMatchObject({ populationMilli: 372_372_000, economyMilli: null, militaryMilli: null, militaryCarry: null });
    expect(month({ populationRatePpt: 0, populationCarry: -123 })).toMatchObject({ populationMilli: 372_000_000, populationCarry: -123 });
    const upper = month({ initialPopulationMilli: limits.population, populationMilli: limits.population,
      initialEconomyMilli: limits.economy, economyMilli: limits.economy,
      initialMilitaryMilli: limits.military, militaryMilli: limits.military });
    expect(upper).toMatchObject({ populationMilli: limits.population, economyMilli: limits.economy,
      populationCarry: 0, economyCarry: 0, militaryMilli: 9_802_000_000_000 });
    expect(() => validateValues({ ...upper, economyCarry: 1 })).toThrow();
    expect(() => validateValues({ ...upper, populationMilli: 0, populationCarry: -1 })).toThrow();
  });

  it('S19 · keeps extinct records and grows undecided active countries', () => {
    const world = structuredClone(initial.world);
    world.countries[0]!.status = 'extinct';
    const next = advanceTicks({ ...initial, world }, 26).state;
    expect(next.countryStats[0]).toBe(initial.countryStats[0]);
    expect(next.countryStats[1]!.economyMilli).toBeGreaterThan(initial.countryStats[1]!.economyMilli!);
    expect(world.countries[1]!.participation).toBe('undecided');
  });

  it('S21 · rejects a bad last record atomically for single and batch ticks', () => {
    const last = advanceTicks(initial, 25).state;
    const rng = { ...last.rng };
    for (const invalid of [{ populationMilli: Infinity }, { countryId: 'c-999' as const }, { sourceRef: 'unknown' }, { militaryCarry: -1e15 }]) {
      const rows = [...last.countryStats];
      rows[rows.length - 1] = { ...rows.at(-1)!, ...invalid };
      const before = structuredClone(rows);
      expect(() => advanceTick({ ...last, countryStats: rows })).toThrow();
      expect(() => advanceTicks({ ...initial, countryStats: rows }, 40)).toThrow();
      expect(rows).toEqual(before);
      expect(last).toMatchObject({ tickCount: 25, currentDate: '2026-12-31' });
      expect(last.world).toBe(initial.world);
      expect(last.rng).toEqual(rng);
    }
  });

  it('S22–23 / S25–26 · matches sequential ticks and shuffled inputs by ID', () => {
    const world = { ...initial.world, countries: [...initial.world.countries].reverse() };
    const shuffled = createSimulation(42, { world, startDate: initial.startDate });
    let daily = initial;
    for (let i = 0; i < 90; i++) {
      const { state, cycles } = advanceTick(daily);
      if (!cycles.weekly) expect(state.rng).toBe(daily.rng);
      daily = state;
    }
    const batch = advanceTicks(initial, 90).state;
    expect(batch).toEqual(daily);
    expect(batch.countryStats).toEqual([...advanceTicks(shuffled, 90).state.countryStats].reverse());
    expect(advanceTicks({ ...initial, world }, 90).state.countryStats).toEqual(batch.countryStats);
    expect(batch.world).toBe(initial.world);
    expect(advanceTicks(shuffled, 90).state.rng).toEqual(batch.rng);
  });

  it('S16 / S25–29 · retains checked values across 1, 10, 50 and 100 years and resumes identically', () => {
    let current = initial;
    let previous = current.countryStats[0]!;
    let monthly = 0;
    for (const [year, ticks] of [[1, 365], [10, 3653], [50, 18263], [100, 36524]] as const) {
      const result = advanceTicks(current, ticks - current.tickCount);
      current = result.state;
      monthly += result.counts.monthly;
      expect([current.currentDate, current.tickCount, monthly]).toEqual([(2026 + year) + '-12-06', ticks, 12 * year]);
      const first = current.countryStats[0]!;
      expect(first.populationMilli!).toBeGreaterThan(previous.populationMilli!);
      expect(first.populationMilli!).toBeLessThan(558_000_000);
      expect(first.economyMilli!).toBeLessThan(74_400_000);
      expect(current.rng.initialSeed).toBe(initial.rng.initialSeed);
      expect(current.world).toBe(initial.world);
      const restored = restoreSimulation(serializeSimulation(current));
      expect(restored.rng).toEqual(current.rng);
      expect(advanceTicks(restored, 31)).toEqual(advanceTicks(current, 31));
      previous = first;
    }
    const gain = (s: SimulationState) => advanceTicks(s, 31).state.countryStats[0]!.populationMilli! -
      s.countryStats[0]!.populationMilli!;
    expect(gain(current)).toBeLessThan(gain(initial));
  }, 120_000);

  it('S27–29 · grows one leap day after migration and retains carries across saves on month end', () => {
    const raw = gunzipSync(readFileSync(new URL('./fixtures/2028-02-29.json.gz', import.meta.url))).toString();
    const legacy = restoreSimulation(raw);
    const first = advanceTick(legacy).state;
    expect(exact(first.countryStats[0]!, 'population')).toBeCloseTo(372_000_000 + 372_000 / 29, 6);
    expect(first.countryStats[0]!.populationCarry).not.toBe(0);
    const last = advanceTicks(first, 30).state;
    const restored = restoreSimulation(serializeSimulation(last));
    expect(restored).toEqual(last);
    expect(advanceTick(restored)).toEqual(advanceTick(last));
    expect(advanceTicks(restored, 365)).toEqual(advanceTicks(last, 365));
  });
});
