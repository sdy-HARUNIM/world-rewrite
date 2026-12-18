import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { deriveStats } from '../../scripts/derive-stats';
import { dataVersion, initialStats, providers, scopeNotes } from '../data/stats/initial';
import { allocateCountryId } from '../world/ids';
import { createInitialWorld, restoreWorld } from '../world/state';
import { Playback } from '../time/playback';
import { advanceTick, advanceTicks } from './engine';
import { createSimulation, restoreSimulation, serializeSimulation } from './state';
import { carryScale, limits, statSource, validateValues } from './stats';

// Decimal test inputs are synthetic and independent of source statistics.
describe('S03–05 / S11–13 / S17–18 / S20 · offline conversion', () => {
  const example = {
    population: '10.0005', nominalUsd: '24999.99', population2021: '1000000', population2024: '1030301',
    realGrowthPercent: ['10', '-2', '1.5'],
  } as const;

  it('rounds raw population, GDP and military independently and uses the median real growth', () => {
    expect(deriveStats(example)).toEqual({
      populationMilli: 10001, economyMilli: 25, militaryMilli: 0,
      populationRatePpt: 10_000_000_000, economyRatePpt: 17_500_000_000,
      populationTrend: true, economyTrend: true,
    });
    expect(deriveStats({ ...example, nominalUsd: '25000' }).militaryMilli).toBe(1);
    expect(deriveStats({ ...example, population: '0.5', nominalUsd: '1000500' }))
      .toMatchObject({ populationMilli: 500, economyMilli: 1001, militaryMilli: 1 });
    expect(deriveStats({ ...example, population: '0', nominalUsd: '0' }))
      .toMatchObject({ populationMilli: 0, economyMilli: 0, militaryMilli: 0 });
  });

  it('discards dependent metrics only, distinguishing fallback rates from measured zero', () => {
    expect(deriveStats({ ...example, population: null, population2021: '0', realGrowthPercent: ['1', null, '3'] }))
      .toMatchObject({ populationMilli: null, economyMilli: 25, militaryMilli: null,
        populationRatePpt: 0, economyRatePpt: 20_000_000_000, populationTrend: false, economyTrend: false });
    expect(deriveStats({ ...example, nominalUsd: null, population2021: example.population2024 }))
      .toMatchObject({ populationMilli: 10001, economyMilli: null, militaryMilli: null,
        populationRatePpt: 0, populationTrend: true, economyTrend: true });
    expect(deriveStats({ ...example, population2024: null })).toMatchObject({ populationTrend: false, populationRatePpt: 0 });
  });

  it('clamps both trends and handles large values and invalid input without imprecise products', () => {
    expect(deriveStats({ ...example, population2024: '1', realGrowthPercent: ['-99', '-10', '3'] }))
      .toMatchObject({ populationRatePpt: -20_000_000_000, economyRatePpt: -20_000_000_000 });
    expect(deriveStats({ ...example, population: '100000000000', nominalUsd: '1000000000000000000',
      population2024: '1500000', realGrowthPercent: ['10', '5', '8'] }))
      .toMatchObject({ populationRatePpt: 30_000_000_000, economyRatePpt: 40_000_000_000,
        populationMilli: limits.population, economyMilli: limits.economy, militaryMilli: 100_000_000_000 });
    for (const population of ['-1', '100000000001', 'NaN', 'Infinity', '12abc', ' 0', 10 as unknown as string]) {
      expect(() => deriveStats({ ...example, population })).toThrow();
    }
  });
});

describe('S01–03 / S06–07 / S17 / S20 / S26 · country roster', () => {
  const initial = createSimulation(42);
  it('maps the whole founding roster by ID and source, not by position', () => {
    const { world, countryStats } = initial;
    expect(countryStats).toHaveLength(202);
    expect(dataVersion).toBe('dev008-stat-review-2026-12-12-r2');
    expect(initialStats).toHaveLength(202);
    expect(new Set(initialStats.map(s => s.sourceRef)).size).toBe(202);
    expect(Object.keys(scopeNotes)).toHaveLength(33);
    expect(initialStats.filter(s => s.modelCaution)).toHaveLength(24);
    expect(new Set(countryStats.map(s => s.countryId))).toEqual(new Set(world.countries.map(c => c.id)));
    for (const country of world.countries) {
      const row = countryStats.find(s => s.countryId === country.id)!;
      const seed = statSource(country.id, country.sourceRef);
      expect(row).toMatchObject({ stability: 70, warFatigue: 0, growthStartDate: initial.startDate,
        populationMilli: seed?.populationMilli ?? null, economyMilli: seed?.economyMilli ?? null,
        militaryMilli: seed?.militaryMilli ?? null });
      expect(statSource(country.id, 'unknown')).toBeUndefined();
    }
    for (const seed of initialStats) {
      expect(world.countries.find(c => c.id === seed.countryId)?.sourceRef).toBe(seed.sourceRef);
      expect(seed.population === null).toBe(seed.populationMilli === null);
      expect(seed.economy === null).toBe(seed.economyMilli === null);
      expect(seed.militaryMilli === null).toBe(seed.populationMilli === null || seed.economyMilli === null);
      for (const observation of [seed.population, seed.economy]) {
        if (!observation) continue;
        expect(providers[observation.source].url).toMatch(/^https:\/\//);
        expect(observation.code).toBeTruthy();
        expect([2020, 2022, 2024]).toContain(observation.year);
      }
      if (!seed.populationTrend) expect(seed.populationRatePpt).toBe(0);
      if (!seed.economyTrend) expect(seed.economyRatePpt).toBe(20_000_000_000);
    }
  });

  it('keeps r2 coverage, geographic exceptions, vintages and the Taiwan revision', () => {
    const find = (ref: string) => initialStats.find(s => s.sourceRef === ref)!;
    expect(initialStats.filter(s => !s.population).map(s => s.sourceRef).sort()).toEqual(['NCY', 'SADR', 'SML']);
    expect(initialStats.filter(s => !s.economy).map(s => s.sourceRef).sort())
      .toEqual(['NCY', 'NIU', 'SADR', 'SML', 'VAT', 'YEM']);
    expect(initialStats.filter(s => s.populationTrend)).toHaveLength(199);
    expect(initialStats.filter(s => s.economyTrend)).toHaveLength(183);
    expect(initialStats.filter(s => s.militaryMilli !== null)).toHaveLength(196);
    expect(find('KOS').population?.code).toBe('XKX');
    expect(find('CUB').economy?.year).toBe(2020);
    expect(find('SYR').economy?.year).toBe(2022);
    expect(find('TWN')).toMatchObject({ economyMilli: 801249000, economyRatePpt: 23_400_000_000,
      economyTrend: 'dgbas', economy: { source: 'dgbas' } });
    for (const ref of ['COK', 'NIU', 'VAT', 'TWN']) {
      expect(find(ref)).toMatchObject({ population: { source: 'wpp_proj', year: 2024 }, populationTrend: 'wpp_est' });
      expect(find(ref).populationMilli!).toBeGreaterThan(0);
    }
    const month = advanceTick(createSimulation(42, { startDate: '2027-01-31' })).state;
    const vatican = month.countryStats.find(s => s.countryId === find('VAT').countryId)!;
    expect(vatican.populationMilli!).toBeGreaterThan(0);
    expect(vatican.populationMilli!).toBeLessThan(find('VAT').populationMilli!);
    expect(vatican.economyMilli).toBeNull();
    expect(vatican.militaryMilli).toBeNull();
  });

  it('gives a new ID with a copied name and codes no source statistics', () => {
    const world = createInitialWorld();
    const id = allocateCountryId(world);
    world.countries.push({ ...world.countries[0]!, id, sourceRef: null });
    const source = createSimulation(42, { world, startDate: '2028-01-31' });
    const next = advanceTick(source).state;
    expect(next.countryStats.at(-1)).toMatchObject({ countryId: id, sourceRef: null, populationMilli: null,
      economyMilli: null, militaryMilli: null, populationCarry: null, economyCarry: null, militaryCarry: null,
      populationRatePpt: 0, economyRatePpt: 20_000_000_000 });
    expect(restoreSimulation(serializeSimulation(next))).toEqual(next);
  });

  it('rejects invalid numbers without JSON coercion', () => {
    for (const bad of [NaN, -Infinity, Infinity, -1, 0.1, Number.MAX_SAFE_INTEGER + 1, '1']) {
      expect(() => validateValues({ ...initial.countryStats[0]!, populationMilli: bad as number })).toThrow();
    }
  });
});

// Actual DEV-007 serializeSimulation() output, before any changes. Check uncompressed bytes.
function fixture(date: string, hash: string) {
  const saved = gunzipSync(readFileSync(new URL('./fixtures/' + date + '.json.gz', import.meta.url))).toString();
  expect(createHash('sha256').update(saved).digest('hex')).toBe(hash);
  return saved;
}

describe('S27–30 / AI-32 · v1 migration and statistics compatibility', () => {
  const first = fixture('2026-12-06', '6ccb11a8d46a3c6f9d086841d32388e98cb2a6cd28898b4c64260a731761b95c');
  const leap = fixture('2028-02-29', 'fec34dccea2082c346b344995277acc30e010eebcfe1d0023adf043bc2fd7a1f');

  it('keeps saved names in world v1 and simulation v4 while new worlds use the corrected names', () => {
    const saved = JSON.parse(first).world;
    const world = restoreWorld(JSON.stringify(saved));
    expect(world).toEqual(saved);
    const migrated = restoreSimulation(first);
    expect(migrated.world).toEqual(saved);
    expect(restoreSimulation(serializeSimulation(migrated))).toEqual(migrated);
    const fresh = createInitialWorld();
    for (const [id, sourceRef, currentName] of [
      ['c-9', 'AUS', '호주'], ['c-48', 'DMA', '도미니카 연방'], ['c-61', 'FSM', '미크로네시아 연방'],
      ['c-149', 'PSE', '팔레스타인'], ['c-200', 'ZAF', '남아프리카 공화국'],
    ]) {
      expect(fresh.countries.find(c => c.id === id)).toMatchObject({ sourceRef, currentName });
    }
  });

  it('migrates both actual saves without replaying past months or consuming random numbers', () => {
    // The frozen DEV-007 save predates the five Korean display name corrections.
    const expected = createSimulation(42, { world: createInitialWorld(), startDate: '2026-12-06' });
    const world = structuredClone(expected.world);
    const oldNames = new Map([
      ['c-9', '오스트레일리아'], ['c-48', '도미니카'], ['c-61', '미크로네시아'],
      ['c-149', '팔레스타인국'], ['c-200', '남아프리카'],
    ]);
    for (const c of world.countries) c.currentName = oldNames.get(c.id) ?? c.currentName;
    expect(restoreSimulation(first)).toEqual({ ...expected, world });
    const old = JSON.parse(leap);
    const playback = new Playback(createSimulation(1));
    playback.setSpeed(5);
    playback.restore(leap);
    const { simulation: state, playing, speed } = playback.snapshot();
    expect(state.war).toMatchObject({ mode: 'enabled', warStartTick: 450, nextWarId: 1, wars: [] });
    expect([playing, speed]).toEqual([false, 1]);
    expect(state).toMatchObject({ simulationSchemaVersion: 4, engineVersion: 'engine-v4', rulesetVersion: 'ruleset-v4',
      startDate: '2026-12-06', currentDate: '2028-02-29', tickCount: 450, rng: old.rng, world: old.world });
    expect(state.countryStats).toEqual(createSimulation(42, { startDate: old.currentDate }).countryStats);
    expect(state.ai).toEqual({
      version: 'ai-v1', aiStartTick: 450,
      records: expected.ai.records.map(row => ({ ...row, nextActionTick: 450,
        cooldownUntil: { develop: 450, prepareDefense: 450, stabilize: 450, exploreExpansion: 450 } })),
    });
    const restored = restoreSimulation(serializeSimulation(state));
    expect(restored).toEqual(state);
    expect(advanceTick(restored)).toEqual(advanceTick(state));
    expect(advanceTick(state).state.currentDate).toBe('2028-03-01');
    const beforeWeek = advanceTicks(restored, 4).state;
    expect(beforeWeek.ai).toBe(restored.ai);
    expect(advanceTick(beforeWeek).state.ai.records.every(row => row.lastEvaluationTick === 455)).toBe(true);
  });

  it('migrates an added ID and an extinct country without assigning statistics by name', () => {
    const old = JSON.parse(first);
    const world = old.world;
    const id = allocateCountryId(world);
    world.countries.push({ ...world.countries[0], id, sourceRef: 'NEW' });
    const extinct = world.countries.find((c: { sourceRef: string }) => c.sourceRef === 'SADR');
    extinct.status = 'extinct';
    const next = restoreSimulation(JSON.stringify(old));
    expect(next.countryStats.at(-1)).toMatchObject({ countryId: id, sourceRef: null, populationMilli: null,
      economyMilli: null, militaryMilli: null, populationRatePpt: 0, economyRatePpt: 20_000_000_000 });
    expect(next.world).toEqual(world);
    expect(next.ai.records).toHaveLength(203);
    expect(next.ai.records.at(-1)?.countryId).toBe(id);
    const week = advanceTicks(next, 7).state;
    expect(week.ai.records.at(-1)?.lastEvaluationTick).toBe(7);
    expect(week.ai.records.find(row => row.countryId === extinct.id)?.lastEvaluationTick).toBeNull();
    expect(restoreSimulation(serializeSimulation(week))).toEqual(week);
    world.countries[0].sourceRef = 'REASSIGNED';
    expect(() => restoreSimulation(JSON.stringify(old))).toThrow();
  });

  it('rejects malformed legacy versions, IDs, clocks, RNG and fields before migration', () => {
    const old = JSON.parse(leap);
    for (const change of [{ simulationSchemaVersion: 2 }, { engineVersion: 'engine-v2' }, { rulesetVersion: 'ruleset-v2' },
      { countryStats: [] }, { tickCount: 0 }, { rng: { ...old.rng, state: '0' } }, { rng: undefined },
      { world: { ...old.world, nextCountryId: 1 } }, { world: { ...old.world, mapVersion: { ...old.world.mapVersion, geometrySha256: '?' } } }]) {
      expect(() => restoreSimulation(JSON.stringify({ ...old, ...change }))).toThrow();
    }
  });

  it('rejects unknown, missing or duplicate rows, inconsistent sources, dates, carries and values', () => {
    const state = restoreSimulation(leap);
    const [row, ...others] = state.countryStats;
    const reject = (countryStats: unknown) => expect(() => restoreSimulation(JSON.stringify({ ...state, countryStats }))).toThrow();
    reject(null);
    reject(others);
    reject([null, ...others]);
    for (const change of [{ countryId: others[0]!.countryId }, { countryId: 'c-999' }, { extra: 0 },
      { sourceRef: 'other' }, { dataVersion: 'bad' }, { stability: undefined }, { warFatigue: 101 },
      { growthStartDate: '2028-03-01' }, { growthStartDate: '2020-01-01' }, { growthStartDate: '2027-02-29' },
      { populationRatePpt: -20_000_000_001 }, { economyRatePpt: 40_000_000_001 }, { populationMilli: 0.8 },
      { initialPopulationMilli: -1 }, { initialPopulationMilli: row!.initialPopulationMilli! + 1 },
      { initialEconomyMilli: null }, { economyRatePpt: 1 }, { populationCarry: 0.1 }, { economyMilli: limits.economy + 1 }, { militaryMilli: -1 },
      { militaryCarry: carryScale / 2 }, { populationCarry: -carryScale }, { economyCarry: '0' }]) {
      reject([{ ...row, ...change }, ...others]);
    }
  });
});
