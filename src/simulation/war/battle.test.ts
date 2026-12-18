import { expect, it } from 'vitest';
import type { CountryId, Territory, TerritoryId } from '../../world/schema';
import { createInitialWorld } from '../../world/state';
import { advanceTick, advanceTicks } from '../engine';
import { growMonth } from '../growth';
import { createRandom, nextRandom } from '../random';
import { createSimulation, restoreSimulation, serializeSimulation, type SimulationState } from '../state';
import { limits, type CountryStats } from '../stats';
import { battleCost, battleRoutes, individualStops, progressAfter, resolveBattles, winBpsFor } from './battle';
import { firstOffset, type WarRecord } from './types';

// Synthetic snapshots use the official graph. The fixed first rolls of seeds
// 7 and 4 are below 10% and above 90%, independent of the chosen countries.
const initial = createSimulation(7);
const attacker = 'c-60', defender = 'c-13';
const war: WarRecord = {
  id: 'w-1', attackerId: attacker, defenderId: defender, startedTick: 49, startedDate: '2027-01-24',
  startingTerritories: { attacker: ['t-82'], defender: ['t-20', 't-21', 't-22'] },
  status: 'active', nextBattleTick: 56, battleCount: 0, attackerWins: 0, defenderWins: 0,
  lastCaptureTick: 49, fronts: [], occupations: [], lastBattle: null,
  awaitingSinceTick: null, stopReason: null, outcomeHint: null,
};

function withWar(state: SimulationState, record: WarRecord): SimulationState {
  if (state.war.mode !== 'enabled') throw new Error('Expected compatible world');
  return { ...state, war: { ...state.war, nextWarId: 2, wars: [record] } };
}

function day(changes: Partial<WarRecord> = {}, tickCount = 56) {
  return withWar({ ...initial, tickCount }, { ...war, ...changes });
}

function first(state: SimulationState) {
  if (state.war.mode !== 'enabled') throw new Error('Expected compatible world');
  return state.war.wars[0]!;
}

function stats(state: SimulationState, id: CountryId) {
  return state.countryStats.find(s => s.countryId === id)!;
}

function patchStats(state: SimulationState, id: CountryId, patch: Partial<CountryStats>) {
  return { ...state, countryStats: state.countryStats.map(s => s.countryId === id ? { ...s, ...patch } : s) };
}

function territories(state: SimulationState) {
  return new Map(state.world.territories.map(t => [t.id, t]));
}

it('WAR-25/26/28 alternates the acting side, counts original wins and consumes one draw per battle', () => {
  expect(Array.from({ length: 8 }, (_, i) => firstOffset(`w-${i + 1}`))).toEqual([7, 8, 9, 10, 11, 12, 13, 7]);
  const a = stats(initial, attacker);
  const tiny = { ...a, militaryMilli: 1 };
  const huge = { ...a, militaryMilli: limits.military };
  expect(winBpsFor(a, a, 'land')).toBe(4545);
  expect(winBpsFor(a, a, 'sea')).toBe(4000);
  expect(winBpsFor(tiny, huge, 'land')).toBe(1000);
  expect(winBpsFor(huge, tiny, 'sea')).toBe(9000);
  for (const militaryMilli of [0, null]) expect(() => winBpsFor(a, { ...a, militaryMilli }, 'land')).toThrow();
  const one = resolveBattles(day());
  expect(one.rng).toEqual(nextRandom(initial.rng).rng);
  expect(first(one)).toMatchObject({ nextBattleTick: 63, battleCount: 1, attackerWins: 1, defenderWins: 0,
    lastBattle: { actorId: attacker, winnerId: attacker, targetId: 't-21', progressAfter: 25 } });
  expect(resolveBattles({ ...one, tickCount: 62 })).toMatchObject({ rng: one.rng, war: one.war });
  const two = resolveBattles({ ...one, tickCount: 63, rng: createRandom(4) });
  expect(first(two)).toMatchObject({ nextBattleTick: 70, battleCount: 2, attackerWins: 2, defenderWins: 0,
    lastBattle: { actorId: defender, winnerId: attacker, progressAfter: 0 } });
});

it('WAR-11/63 permits connected occupied sources only within the war and never traverses excluded territory', () => {
  const map = territories(initial);
  const route = (id: TerritoryId, patch: Partial<Territory>) => map.set(id, { ...map.get(id)!, ...patch });
  route('t-20', { controllerId: attacker });
  expect(battleRoutes(war, attacker, map).map(r => r.sourceId)).toEqual(['t-82', 't-82']);
  route('t-20', { controllerId: defender });
  route('t-21', { controllerId: attacker });
  expect(battleRoutes(war, attacker, map)[0]).toEqual({ sourceId: 't-21', targetId: 't-20', type: 'land' });
  route('t-21', { protection: 'antarctic-treaty' });
  expect(battleRoutes(war, attacker, map).map(r => r.targetId)).toEqual(['t-22']);
  route('t-21', { protection: null, ownerId: 'c-1' });
  const outside = { ...war, startingTerritories: { attacker: ['t-82'], defender: ['t-20', 't-22'] } } as WarRecord;
  expect(battleRoutes(outside, attacker, map).map(r => r.targetId)).toEqual(['t-22']);
});

it('WAR-27/28 checks the other side before stopping when only an isolated occupation is reachable', () => {
  const state = day({ defenderId: 'c-20', startingTerritories: { attacker: ['t-82'], defender: ['t-29', 't-30'] } });
  const stopped = resolveBattles(state);
  expect(first(stopped)).toMatchObject({ status: 'awaitingPeace', stopReason: 'no_access', outcomeHint: 'undetermined',
    battleCount: 0, lastBattle: null, nextBattleTick: null });
  expect(stopped.rng).toBe(state.rng);
  expect(stopped.countryStats).toBe(state.countryStats);
  const world = structuredClone(state.world);
  world.territories.find(t => t.id === 't-29')!.controllerId = attacker;
  const occupied = withWar({ ...state, world }, { ...first(state),
    occupations: [{ territoryId: 't-29', controllerId: attacker, changedTick: 55 }] });
  const result = resolveBattles(occupied);
  expect(first(result).lastBattle).toMatchObject({ actorId: 'c-20', targetId: 't-29', progressAfter: 25 });
});

it('WAR-29/30/55 stores only positive unfinished fronts and does not change the world before 100', () => {
  expect([0, 15, 75, 99].map(p => progressAfter(p, true))).toEqual([25, 40, 100, 100]);
  expect([0, 15, 75, 99].map(p => progressAfter(p, false))).toEqual([0, 0, 60, 84]);
  const input = day({ fronts: [{ actorId: attacker, targetId: 't-22', progress: 74 }] });
  const result = resolveBattles(input);
  expect(first(result).fronts).toEqual([{ actorId: attacker, targetId: 't-22', progress: 99 }]);
  expect(result.world).toBe(input.world);
  const failed = resolveBattles({ ...day({ fronts: [{ actorId: attacker, targetId: 't-21', progress: 15 }] }),
    rng: createRandom(4) });
  expect(first(failed).fronts).toEqual([]);
  expect(failed.world).toBe(initial.world);
});

it('WAR-30–33/38/55/64 changes one controller, charges once, and removes a cut-off front on recapture', () => {
  const input = day({ fronts: [{ actorId: attacker, targetId: 't-21', progress: 75 }] });
  const captured = resolveBattles(input);
  expect(first(captured)).toMatchObject({ fronts: [], lastCaptureTick: 56,
    occupations: [{ territoryId: 't-21', controllerId: attacker, changedTick: 56 }] });
  expect(captured.world).not.toBe(initial.world);
  expect(captured.world.countries).toBe(initial.world.countries);
  const map = territories(captured);
  for (const t of initial.world.territories) {
    if (t.id === 't-21') expect(map.get(t.id)).toEqual({ ...t, controllerId: attacker });
    else expect(map.get(t.id)).toBe(t);
  }
  expect(stats(captured, attacker)).toEqual(battleCost(stats(input, attacker), true));
  expect(stats(captured, defender)).toEqual(battleCost(stats(input, defender), false));
  const fronts: WarRecord['fronts'] = [
    { actorId: attacker, targetId: 't-20', progress: 50 },
    { actorId: defender, targetId: 't-21', progress: 99 },
  ];
  const recapture = withWar({ ...captured, tickCount: 63, rng: createRandom(7) }, { ...first(captured), fronts });
  expect(battleRoutes(first(recapture), attacker, map)[0]?.targetId).toBe('t-20');
  const result = resolveBattles(recapture);
  expect(first(result)).toMatchObject({ status: 'active', occupations: [], fronts: [], lastCaptureTick: 63,
    lastBattle: { actorId: defender, targetId: 't-21', progressBefore: 99, progressAfter: 100 } });
  expect(result.world).toEqual(initial.world);
  expect(stats(result, defender)).toEqual(battleCost(stats(captured, defender), true));
  expect(map.get('t-21')!.controllerId).toBe(attacker);
});

it('WAR-28/63/64 keeps progress for a reachable target when its original source is lost', () => {
  const front = { actorId: defender, targetId: 't-82', progress: 50 } as const;
  const before = day({ fronts: [{ actorId: attacker, targetId: 't-21', progress: 75 }, front] });
  expect(battleRoutes(first(before), defender, territories(before))[0]?.sourceId).toBe('t-21');
  const after = resolveBattles(before);
  expect(first(after).fronts).toEqual([front]);
  const map = territories(after);
  expect(battleRoutes(first(after), defender, map)[0]).toMatchObject({ sourceId: 't-22', targetId: 't-82' });
  // Without that surviving front, retaking a home territory takes priority.
  expect(battleRoutes({ ...first(after), fronts: [] }, defender, map)[0]?.targetId).toBe('t-21');
  const next = resolveBattles({ ...after, tickCount: 63, rng: createRandom(7) });
  expect(first(next).lastBattle).toMatchObject({ actorId: defender, targetId: 't-82',
    progressBefore: 50, progressAfter: 75 });
});

it('WAR-10/12/33 allows the single approved sea link to mixed t-134, preserving its policy on capture', () => {
  const input = day({ attackerId: 'c-142', defenderId: 'c-88',
    startingTerritories: { attacker: ['t-196'], defender: ['t-134'] },
    fronts: [{ actorId: 'c-142', targetId: 't-134', progress: 75 }] });
  const target = territories(input).get('t-134')!;
  expect(target).toMatchObject({ ownerId: 'c-88', controllerId: 'c-88', ownershipStatus: 'mixed' });
  const result = resolveBattles(input);
  expect(first(result)).toMatchObject({ status: 'awaitingPeace', stopReason: 'no_owned_base',
    lastBattle: { accessType: 'sea', targetId: 't-134', progressAfter: 100 },
    occupations: [{ territoryId: 't-134', controllerId: 'c-142', changedTick: 56 }] });
  expect(territories(result).get('t-134')).toEqual({ ...target, controllerId: 'c-142' });
});

it('WAR-34–37/67 applies exact half-up losses to both sides including carry and clamps S/W', () => {
  const s = { ...stats(initial, attacker), populationCarry: 123, economyMilli: 1000, economyCarry: 500,
    militaryMilli: 1000, militaryCarry: -450 };
  expect(battleCost(s, true)).toEqual({ ...s, economyMilli: 999, economyCarry: 499,
    militaryMilli: 990, militaryCarry: -446, stability: 69, warFatigue: 2 });
  expect(battleCost(s, false)).toEqual({ ...s, economyMilli: 999, economyCarry: 499,
    militaryMilli: 970, militaryCarry: -437, stability: 68, warFatigue: 4 });
  expect(battleCost({ ...s, stability: 1, warFatigue: 99, economyMilli: limits.economy, economyCarry: -1,
    militaryMilli: 1, militaryCarry: -500_000_000_000_000 }, false)).toMatchObject({
    economyMilli: 999_000_000_000_000, economyCarry: -1, militaryMilli: 0, militaryCarry: 485_000_000_000_000,
    stability: 0, warFatigue: 100,
  });
  for (const patch of [{ militaryMilli: null, militaryCarry: 1 }, { militaryMilli: limits.military, militaryCarry: 1 }]) {
    expect(() => battleCost({ ...s, ...patch }, false)).toThrow();
  }
  const depleted = patchStats(day(), defender, { militaryMilli: 1, militaryCarry: -500_000_000_000_000 });
  const result = resolveBattles(depleted);
  expect(first(result)).toMatchObject({ battleCount: 1, stopReason: 'military_depleted', outcomeHint: 'attacker_advantage' });
});

it('WAR-39/43/44/56/59/65 grows first, then charges, stops before AI and keeps the waiting slots for 100 days', () => {
  const world = createInitialWorld();
  for (const c of world.countries) if (c.id === attacker || c.id === defender) c.participation = 'eligible';
  const state = advanceTicks(createSimulation(7, { world, startDate: '2027-01-04' }), 55).state;
  const input = patchStats(withWar(state, { ...war, startedDate: '2027-02-22' }), attacker, { warFatigue: 79 });
  const fresh = restoreSimulation(serializeSimulation(input));
  const grown = growMonth(fresh).find(s => s.countryId === attacker)!;
  const next = advanceTick(fresh).state;
  expect(next.currentDate).toBe('2027-03-01');
  expect(stats(next, attacker)).toEqual(battleCost(grown, first(next).lastBattle!.winnerId === attacker));
  expect(first(next)).toMatchObject({ status: 'awaitingPeace', stopReason: 'fatigue_limit', awaitingSinceTick: 56 });
  expect(next.ai.records.find(row => row.countryId === attacker)?.goal).toBe('survival');
  const later = advanceTicks(next, 100).state;
  expect(later.war).toEqual(next.war);
  expect(later.world).toBe(next.world);
  expect(stats(later, attacker).economyMilli).not.toBe(stats(next, attacker).economyMilli);
  expect(stats(later, attacker)).toMatchObject({ stability: stats(next, attacker).stability,
    warFatigue: stats(next, attacker).warFatigue });
  expect(restoreSimulation(serializeSimulation(later))).toEqual(later);
});

it('WAR-40/59 transitions immediately on loss of the last base without changing legal ownership or status', () => {
  const input = day({ battleCount: 1, attackerWins: 1, fronts: [{ actorId: defender, targetId: 't-82', progress: 75 }] });
  const result = resolveBattles(input);
  expect(first(result)).toMatchObject({ status: 'awaitingPeace', nextBattleTick: null, stopReason: 'no_owned_base',
    outcomeHint: 'defender_advantage', occupations: [{ territoryId: 't-82', controllerId: defender, changedTick: 56 }] });
  expect(territories(result).get('t-82')).toMatchObject({ ownerId: attacker, controllerId: defender });
  expect(result.world.countries).toBe(input.world.countries);
});

it.each([
  [112, 49, 'stalemate'], [182, 49 + 77, 'duration_limit'],
] as const)('WAR-41/42/71 stops before a due battle at day %i, but not the day before', (days, lastCaptureTick, reason) => {
  const due = 49 + days;
  const battles = days / 7 - 1;
  const state = day({ nextBattleTick: due, lastCaptureTick, battleCount: battles, attackerWins: battles }, due);
  const stopped = resolveBattles(state);
  expect(first(stopped)).toMatchObject({ stopReason: reason, status: 'awaitingPeace', outcomeHint: 'undetermined',
    awaitingSinceTick: due, battleCount: battles, attackerWins: battles, defenderWins: 0 });
  expect(stopped.rng).toBe(state.rng);
  expect(stopped.countryStats).toBe(state.countryStats);
  expect(stopped.world).toBe(state.world);
  const earlier = day({ ...first(state), id: 'w-7', nextBattleTick: due - 1,
    lastCaptureTick: days === 112 ? 49 : 49 + 76, battleCount: battles - 1, attackerWins: battles - 1 }, due - 1);
  expect(first(resolveBattles(earlier)).battleCount).toBe(battles);
});

it('WAR-67/68 uses stored milli, collects every cause and resolves priority across both sides', () => {
  const country = initial.world.countries.find(c => c.id === attacker)!;
  const row = stats(initial, attacker);
  expect(individualStops(country, { ...row, militaryMilli: null }, true)).toEqual(['eligibility_lost']);
  expect(individualStops(country, { ...row, militaryMilli: 0, militaryCarry: 1, stability: 25, warFatigue: 80 }, false))
    .toEqual(['no_owned_base', 'military_depleted', 'stability_limit', 'fatigue_limit']);
  const previous = resolveBattles(day());
  expect(first(previous).fronts).toHaveLength(1);
  const damaged = patchStats({ ...previous, tickCount: 57 }, attacker, { stability: 25 });
  const both = patchStats(damaged, defender, { militaryMilli: 0, militaryCarry: 1 });
  const stopped = resolveBattles(both);
  expect(first(stopped)).toMatchObject({ stopReason: 'military_depleted', outcomeHint: 'mutual_exhaustion',
    status: 'awaitingPeace', battleCount: 1, nextBattleTick: null, fronts: [], lastBattle: first(previous).lastBattle });
  expect(stopped.rng).toBe(both.rng);
});
