import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { allocateCountryId } from '../world/ids';
import { createProfile } from './ai/analysis';
import { createMind } from './ai/weekly';
import { advanceTick, advanceTicks } from './engine';
import baseline from './fixtures/v2-baseline.json';
import v3 from './fixtures/v3-baseline.json';
import { restoreSimulation, serializeSimulation } from './state';
import { createCountryStats } from './stats';
import { accessDataSha256 } from './war/access';
import { reviewDue } from './war/proposals';

function sha256(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

// DEV-008, seed 42. At tick 450 the starting world reserved one ID of each
// kind and nextRandom ran once before advancing. No draws in the other saves.
it.each(baseline.fixtures)('AI-33/35/46 · preserves DEV-008 data and starts AI after $file', fixture => {
  const bytes = readFileSync(new URL('./fixtures/' + fixture.file, import.meta.url));
  expect(sha256(bytes)).toBe(fixture.gzipSha256);
  const json = gunzipSync(bytes);
  expect(sha256(json)).toBe(fixture.sha256);
  const raw = json.toString();
  const old = JSON.parse(raw);
  expect(old).toMatchObject({
    simulationSchemaVersion: 2, engineVersion: 'engine-v2', rulesetVersion: 'ruleset-v2',
    currentDate: fixture.date, tickCount: fixture.tick,
    rng: { initialSeed: baseline.seed, state: fixture.rngState },
  });

  const state = restoreSimulation(raw);
  expect(state).toMatchObject({ simulationSchemaVersion: 4, engineVersion: 'engine-v4', rulesetVersion: 'ruleset-v4' });
  expect(state.world).toEqual(old.world);
  expect(state.countryStats).toEqual(old.countryStats);
  expect(state.rng).toEqual(old.rng);
  expect(state.startDate).toBe(old.startDate);
  expect(state.currentDate).toBe(old.currentDate);
  expect(state.tickCount).toBe(old.tickCount);
  if (fixture.tick === 450) {
    expect(state.world.issuedCountryIds.at(-1)).toBe('c-203');
    expect(state.world.issuedTerritoryIds.at(-1)).toBe('t-266');
    expect(state.countryStats.some(s => s.populationCarry && s.populationMilli !== s.initialPopulationMilli)).toBe(true);
  }
  const t = fixture.tick;
  expect(state.war).toMatchObject({ mode: 'enabled', warStartTick: t, nextWarId: 1, wars: [] });
  expect(state.ai).toEqual({
    version: 'ai-v1', aiStartTick: t,
    records: state.world.countries.map(({ id }) => ({
      countryId: id, profile: createProfile(baseline.seed, id),
      goal: null, goalSinceTick: null, intent: null, lastEvaluationTick: null, lastDecision: null,
      nextActionTick: t, cooldownUntil: { develop: t, prepareDefense: t, stabilize: t, exploreExpansion: t },
    })),
  });
  const restored = restoreSimulation(serializeSimulation(state));
  expect(restored).toEqual(state);
  const firstWeek = t === 0 ? 7 : 455;
  const before = advanceTicks(restored, firstWeek - t - 1).state;
  expect(before.ai).toBe(restored.ai);
  expect(before.rng).toBe(restored.rng);
  const evaluated = advanceTick(before).state;
  expect(evaluated.ai.records.every(row => row.lastEvaluationTick === firstWeek &&
    row.goalSinceTick === firstWeek && row.lastDecision?.createdTick === firstWeek)).toBe(true);
  const resumed = restoreSimulation(serializeSimulation(evaluated));
  expect(resumed).toEqual(evaluated);
  expect(advanceTicks(resumed, 14).state).toEqual(advanceTicks(state, firstWeek - t + 14).state);
});

it('AI-36 · rejects malformed DEV-008 data before creating AI', () => {
  const old = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/v2-450.json.gz', import.meta.url))).toString());
  expect(() => serializeSimulation(old)).toThrow();
  for (const patch of [
    { simulationSchemaVersion: 3 }, { engineVersion: 'engine-v1' }, { rulesetVersion: 'ruleset-v3' },
    { ai: {} }, { countryStats: undefined }, { tickCount: 448 }, { rng: { ...old.rng, state: -1 } },
    { world: { ...old.world, issuedCountryIds: [] } }, { countryStats: old.countryStats.slice(1) },
  ]) expect(() => restoreSimulation(JSON.stringify({ ...old, ...patch }))).toThrow();
  const [first, ...rest] = old.countryStats;
  for (const patch of [
    { countryId: rest[0].countryId }, { dataVersion: 'bad' }, { initialPopulationMilli: 0 },
    { growthStartDate: '2028-03-01' }, { economyRatePpt: 1 }, { militaryCarry: 0.5 }, { stability: -1 }, { warFatigue: 101 },
    { populationMilli: -1 }, { stability: 69 }, { warFatigue: 1 }, { extra: 1 },
  ]) {
    const countryStats = [{ ...first, ...patch }, ...rest];
    expect(() => restoreSimulation(JSON.stringify({ ...old, countryStats }))).toThrow();
  }
});

it.each(v3.fixtures)('WAR-51/62/66 · preserves the full DEV-009 simulation $file', fixture => {
  const compressed = readFileSync(new URL('./fixtures/' + fixture.file, import.meta.url));
  expect(sha256(compressed)).toBe(fixture.gzipSha256);
  const bytes = gunzipSync(compressed);
  expect(sha256(bytes)).toBe(fixture.sha256);
  const raw = JSON.parse(bytes.toString());
  expect(raw).toMatchObject({ simulationSchemaVersion: 3, engineVersion: 'engine-v3', rulesetVersion: 'ruleset-v3',
    currentDate: fixture.date, tickCount: fixture.tick, rng: fixture.rng });
  const state = restoreSimulation(bytes.toString());
  expect(state).toEqual({ ...raw, simulationSchemaVersion: 4, engineVersion: 'engine-v4', rulesetVersion: 'ruleset-v4',
    war: {
      version: 'war-v1', mode: 'enabled', warStartTick: raw.tickCount, nextWarId: 1, wars: [],
      accessDataVersion: 'dev010-access-2026-12-15-r1', accessDataSha256,
      controlBaseline: state.world.territories.map(t => ({ territoryId: t.id, ownerId: t.ownerId, controllerId: t.controllerId })),
    } });
  expect(restoreSimulation(serializeSimulation(state))).toEqual(state);
  if (raw.tickCount === 448 || raw.tickCount === 450) {
    const first = (['c-1', 'c-2', 'c-3', 'c-4'] as const).map(id => {
      let tick = raw.tickCount;
      while (tick < raw.tickCount + 56 && !reviewDue(id, tick, state.war.warStartTick)) tick++;
      return tick;
    });
    expect(first).toEqual(raw.tickCount === 448 ? [476, 483, 490, 497] : [504, 483, 490, 497]);
  }
  for (const patch of [{ stability: 69 }, { warFatigue: 1 }, { stability: -1 }, { warFatigue: 101 }]) {
    const countryStats = [{ ...raw.countryStats[0], ...patch }, ...raw.countryStats.slice(1)];
    expect(() => restoreSimulation(JSON.stringify({ ...raw, countryStats }))).toThrow();
  }
});

it.each(['2026-12-06', 'v2-0', 'v3-0'])('WAR-50/51/53/66/70 · valid custom %s versus invalid legacy data', file => {
  const raw = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/' + file + '.json.gz', import.meta.url))).toString());
  const world = raw.world;
  for (const invalid of [{ ...world, schemaVersion: 99 }, { ...world, mapVersion: { ...world.mapVersion, geometrySha256: 'bad' } }]) {
    expect(() => restoreSimulation(JSON.stringify({ ...raw, world: invalid }))).toThrow();
  }
  if (raw.simulationSchemaVersion === 1) {
    expect(() => restoreSimulation(JSON.stringify({ ...raw, countryStats: [{ stability: 69, warFatigue: 1 }] }))).toThrow();
  }
  const id = allocateCountryId(world);
  world.countries.push({ ...world.countries[0], id, sourceRef: null });
  if (raw.countryStats) raw.countryStats.push(createCountryStats(world, raw.startDate).at(-1));
  if (raw.ai) raw.ai.records.push(createMind(id, raw.rng.initialSeed, 0));
  const state = restoreSimulation(JSON.stringify(raw));
  expect(state.war).toMatchObject({ mode: 'disabled', reason: 'incompatible_world_identity', warStartTick: 0 });
  expect(state.world).toEqual(world);
  expect(state.rng).toEqual(raw.rng);
  const next = advanceTicks(state, 35).state;
  expect(next.war).toBe(state.war);
  expect(next.ai.records.at(-1)?.lastEvaluationTick).toBe(35);
  expect(restoreSimulation(serializeSimulation(next))).toEqual(next);
});
