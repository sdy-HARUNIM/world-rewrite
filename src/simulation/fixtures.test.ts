import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { createProfile } from './ai/analysis';
import { advanceTick, advanceTicks } from './engine';
import baseline from './fixtures/v2-baseline.json';
import { restoreSimulation, serializeSimulation } from './state';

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
  expect(state).toMatchObject({ simulationSchemaVersion: 3, engineVersion: 'engine-v3', rulesetVersion: 'ruleset-v3' });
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
    { growthStartDate: '2028-03-01' }, { economyRatePpt: 1 }, { militaryCarry: 0.5 },
    { populationMilli: -1 }, { stability: 69 }, { warFatigue: 1 }, { extra: 1 },
  ]) {
    const countryStats = [{ ...first, ...patch }, ...rest];
    expect(() => restoreSimulation(JSON.stringify({ ...old, countryStats }))).toThrow();
  }
});
