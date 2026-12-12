import { describe, expect, it } from 'vitest';
import { elapsedDays, nextDate } from './calendar';
import { advanceTick, advanceTicks } from './engine';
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
  const initial = createSimulation(0);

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
  ] as const)('executes %i days with a shared world and RNG through %s', (days, date, weeks, months) => {
    const { state, counts } = advanceTicks(initial, days);
    expect(counts).toEqual({ daily: days, weekly: weeks, monthly: months });
    expect(state.currentDate).toBe(date);
    expect(state.tickCount).toBe(days);
    expect(state.world).toBe(initial.world);
    expect(state.rng).toBe(initial.rng);
    expect(state.world.countries).toHaveLength(202);
    expect(state.world.countries.every(country => country.participation === 'undecided')).toBe(true);
    expect(state.world.territories).toHaveLength(265);
    expect(state.countryStats.filter(s => s.populationMilli === null)).toHaveLength(3);
    expect(state.countryStats.filter(s => s.economyMilli === null)).toHaveLength(6);
    expect(state.countryStats.filter(s => s.militaryMilli === null)).toHaveLength(6);
    const restored = restoreSimulation(serializeSimulation(state));
    expect(restored.countryStats).toEqual(state.countryStats);
    expect(restored.world).toEqual(initial.world);
    expect(advanceTick(restored)).toEqual(advanceTick(state));
  });
});
