import { expect, it } from 'vitest';
import { planWeek } from '../ai/weekly';
import { advanceTick, advanceTicks } from '../engine';
import { growMonth } from '../growth';
import { nextRandom } from '../random';
import { createSimulation, restoreSimulation, serializeSimulation, type SimulationState } from '../state';
import { battleCost, resolveBattles } from './battle';
import { reviewWars } from './proposals';
import { loadScenario, recaptureScenario } from './scenario.fixture';
import { numeric } from './types';

function enabled(state: SimulationState) {
  if (state.war.mode !== 'enabled') throw new Error('Expected compatible world');
  return state.war;
}

const before = loadScenario();
const tick = before.tickCount + 1;
const measured = () => advanceTick(before, () => performance.now());

it('WAR-38/39/45/54/55/65/72 · growth, two simultaneous battles, capture, AI and proposals in order', () => {
  const { state, cycles, weekly, warMetrics } = measured();
  expect(cycles).toEqual({ daily: true, weekly: true, monthly: true });
  expect(enabled(before).wars.filter(w => w.status === 'active')).toHaveLength(12);
  expect(enabled(before).wars.filter(w => w.nextBattleTick === tick).map(w => w.id)).toEqual(['w-1', 'w-8']);
  expect(weekly).toMatchObject({ multiple: 9, draws: 9 });
  expect(warMetrics).toMatchObject({ attempts: 9, battles: 2, captures: 1, draws: 11, proposals: 1, accepted: 1 });
  const grown = growMonth(before);
  const fought = resolveBattles({ ...before, countryStats: grown, tickCount: tick, currentDate: '2027-08-01' });
  expect(fought.rng).toEqual(nextRandom(nextRandom(before.rng).rng).rng);
  const changed = enabled(fought).wars.filter(w => w.lastBattle?.tick === tick);
  expect(changed).toHaveLength(2);
  for (const w of changed) {
    for (const id of [w.attackerId, w.defenderId]) {
      expect(state.countryStats.find(s => s.countryId === id)).toEqual(
        battleCost(grown.find(s => s.countryId === id)!, w.lastBattle!.winnerId === id));
    }
  }
  const { plans, rng } = planWeek(fought.world, fought.countryStats, before.ai.records, tick, fought.rng, true, 0, 'enabled');
  const ai = { ...before.ai, records: plans.map(plan => plan.mind) };
  expect(state).toEqual(reviewWars({ ...fought, ai, rng }));
  expect(enabled(state).wars.at(-1)).toMatchObject({ id: 'w-13', startedTick: tick,
    attackerId: 'c-51', defenderId: 'c-123', battleCount: 0, nextBattleTick: 250 });
  let stream = before.rng;
  for (let i = 0; i < 20; i++) stream = nextRandom(stream).rng;
  expect(state.rng).toEqual(stream);
  expect(state).toEqual(advanceTick(before).state);
  expect(state.world.countries).toBe(before.world.countries);
  expect(state.world.territories.filter((t, i) => t !== before.world.territories[i]).map(t => t.id)).toEqual(['t-1']);
  expect(state.world.territories[0]).toEqual({ ...before.world.territories[0], controllerId: 'c-192' });
  expect(restoreSimulation(serializeSimulation(state))).toEqual(state);
});

it('WAR-46 · reverse all input rosters, including the simultaneous battle list, without changing results by ID', () => {
  const input: SimulationState = { ...before,
    world: { ...before.world, countries: [...before.world.countries].reverse(),
      territories: [...before.world.territories].reverse() },
    countryStats: [...before.countryStats].reverse(), ai: { ...before.ai, records: [...before.ai.records].reverse() },
    war: { ...enabled(before), wars: [...enabled(before).wars].reverse(),
      controlBaseline: [...before.war.controlBaseline].reverse() } };
  const original = JSON.stringify(input);
  const next = advanceTick(input).state;
  expect(JSON.stringify(input)).toBe(original);
  const compare = (a: { id: string }, b: { id: string }) => numeric(a.id) - numeric(b.id);
  const expected = advanceTick(before).state;
  expect({ ...next, world: { ...next.world, countries: [...next.world.countries].reverse(),
    territories: [...next.world.territories].reverse() }, countryStats: [...next.countryStats].reverse(),
    ai: { ...next.ai, records: [...next.ai.records].reverse() },
    war: { ...enabled(next), wars: [...enabled(next).wars].sort(compare),
      controlBaseline: [...next.war.controlBaseline].reverse() } }).toEqual(expected);
});

it('WAR-47/72 · reject a late publication error without committing any changes', () => {
  const broken = { ...before, war: { ...enabled(before), nextWarId: 99 } };
  const original = structuredClone(broken);
  expect(() => advanceTick(broken)).toThrow(/Invalid war/);
  expect(() => advanceTicks(broken, 2)).toThrow(/Invalid war/);
  expect(broken).toEqual(original);
});

it('WAR-48/52/59/65 · replay across the monthly capture and retain the waiting slot', () => {
  const first = advanceTick(before).state;
  const waiting = enabled(first).wars[0]!;
  expect(waiting).toMatchObject({ status: 'awaitingPeace', stopReason: 'no_owned_base',
    occupations: [{ territoryId: 't-1', controllerId: 'c-192', changedTick: tick }] });
  let current = restoreSimulation(serializeSimulation(first));
  for (let i = 0; i < 100; i++) current = advanceTick(current).state;
  expect(current).toEqual(advanceTicks(before, 101).state);
  expect(enabled(current).wars[0]).toEqual(waiting);
  expect(current.world.territories.map(t => t.ownerId)).toEqual(before.world.territories.map(t => t.ownerId));
  expect(current.world.countries).toEqual(before.world.countries);
});

it('WAR-31/32/55/64 · restore real occupation and remove it on recapture with neighboring roots intact', () => {
  const start = recaptureScenario();
  const target = start.world.territories.find(t => t.id === 't-21')!;
  const { state, warMetrics } = advanceTick(start, () => 0);
  expect(warMetrics).toMatchObject({ captures: 0, recaptures: 1 });
  expect(state.world.territories.find(t => t.id === 't-21')).toEqual({ ...target, controllerId: target.ownerId });
  expect(enabled(state).wars[0]).toMatchObject({ status: 'active', occupations: [], fronts: [], lastCaptureTick: 147 });
  expect(restoreSimulation(serializeSimulation(state))).toEqual(state);
});

it('WAR-56/65 · on a weekly battle the AI sees damage before reevaluating expansion and emergencies', () => {
  const input: SimulationState = { ...before, countryStats: before.countryStats.map(s =>
    s.countryId === 'c-192' ? { ...s, stability: 60 } :
    s.countryId === 'c-1' ? { ...s, stability: 40 } : s),
    ai: { ...before.ai, records: before.ai.records.map(r => r.countryId === 'c-192'
      ? { ...r, goal: 'expansion', goalSinceTick: 231 } : r) } };
  const { state } = advanceTick(input);
  expect(state.countryStats.find(s => s.countryId === 'c-192')!.stability).toBe(59);
  expect(state.ai.records.find(m => m.countryId === 'c-192')!.goal).not.toBe('expansion');
  expect(state.ai.records.find(m => m.countryId === 'c-1')!.goal).toBe('survival');
});

it('WAR-66 · v4 damage values are bounded integers and never change founding statistics', () => {
  const saved = JSON.parse(serializeSimulation(before));
  const current = saved.countryStats.find((r: { countryId: string }) => r.countryId === 'c-127');
  for (const [s, w] of [[0, 100], [100, 0], [69, 1]]) {
    Object.assign(current, { stability: s, warFatigue: w });
    expect(restoreSimulation(JSON.stringify(saved)).countryStats).toEqual(saved.countryStats);
  }
  for (const key of ['stability', 'warFatigue']) {
    const original = current[key];
    for (const invalid of [-1, 101, 0.5, null, '50']) {
      current[key] = invalid;
      expect(() => restoreSimulation(JSON.stringify(saved))).toThrow();
    }
    current[key] = original;
  }
  current.initialEconomyMilli++;
  expect(() => restoreSimulation(JSON.stringify(saved))).toThrow();
});

it('WAR-47/53 · rejects a broken ID counter or digest on a quiet tick too', () => {
  const initial = createSimulation(42);
  const war = enabled(initial);
  expect(() => advanceTick({ ...initial, war: { ...war, nextWarId: 99 } })).toThrow(/Invalid war/);
  expect(() => advanceTick({ ...initial, war: { ...war, accessDataSha256: 'stale' } })).toThrow(/Invalid war/);
});
