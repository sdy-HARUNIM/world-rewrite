import { expect, it } from 'vitest';
import type { CountryId } from '../../world/schema';
import type { CountryMind } from '../ai/weekly';
import { advanceTicks } from '../engine';
import { createRandom, nextRandom } from '../random';
import { createSimulation, type SimulationState } from '../state';
import type { CountryStats } from '../stats';
import { chanceBps, resolveProposals, reviewDue, reviewWars, scoreRoute, selectTarget, startingBases } from './proposals';
import { firstOffset, type WarMetrics, type WarRecord } from './types';

// Synthetic post-AI snapshot on real approved links. Only c-1 has an expansion
// goal. At a 6:1 military ratio the land advantage rounds to 83 and reward to 50.
function snapshot(aggression = 80, seed = 7, ids: CountryId[] = ['c-1', 'c-81']) {
  const start = createSimulation(seed);
  const countries = start.world.countries.map(c => ids.includes(c.id) ? c : { ...c, participation: 'undecided' as const });
  const countryStats = start.countryStats.map(s => ids.includes(s.countryId)
    ? { ...s, economyMilli: 1_000, militaryMilli: s.countryId === ids[0] ? 600 : 100 } : s);
  const records = start.ai.records.map((m): CountryMind => m.countryId === ids[0]
    ? { ...m, goal: 'expansion', profile: { ...m.profile, aggression, riskTolerance: 100 } } : m);
  return {
    ...start, currentDate: '2027-01-03', tickCount: 28, world: { ...start.world, countries },
    countryStats, ai: { ...start.ai, records },
  };
}

function wars(state: SimulationState) {
  if (state.war.mode !== 'enabled') throw new Error('Expected enabled world');
  return state.war.wars;
}

function metrics(): WarMetrics {
  return { reviews: 0, attempts: 0, draws: 0, proposals: 0, rejected: 0, accepted: 0,
    battles: 0, captures: 0, recaptures: 0, battleMs: 0, warMs: 0 };
}

it('WAR-02..07, 67, 68 · both sides need eligibility, a base and positive milli before the draw', () => {
  const s = structuredClone(snapshot());
  expect(wars(reviewWars(s))).toHaveLength(1);
  for (const id of ['c-1', 'c-81'] as const) {
    const c = s.world.countries.find(c => c.id === id)!;
    for (const participation of ['undecided', 'ineligible'] as const) {
      c.participation = participation;
      expect(reviewWars(s)).toBe(s);
    }
    c.participation = 'eligible';
    c.status = 'extinct';
    expect(reviewWars(s)).toBe(s);
    c.status = 'active';
    for (const patch of [
      { populationMilli: null }, { economyMilli: null }, { militaryMilli: null },
      { populationMilli: 0 }, { economyMilli: 0 }, { militaryMilli: 0, militaryCarry: 1 },
      { stability: 25 }, { warFatigue: 80 },
    ]) {
      const state = { ...s, countryStats: s.countryStats.map(r => r.countryId === id ? { ...r, ...patch } : r) };
      expect(reviewWars(state)).toBe(state);
      expect(state.countryStats.find(r => r.countryId === id)).toMatchObject(patch);
    }
    const t = s.world.territories.find(t => t.ownerId === id)!;
    t.controllerId = null;
    expect(reviewWars(s)).toBe(s);
    t.controllerId = id;
    const base = s.war.controlBaseline.find(r => r.territoryId === t.id)!;
    base.controllerId = null;
    expect(reviewWars(s)).toBe(s);
    base.controllerId = id;
  }
  const weaker = { ...s, countryStats: s.countryStats.map(r => r.countryId === 'c-81'
    ? { ...r, stability: 26, warFatigue: 79 } : r) };
  expect(wars(reviewWars(weaker))).toHaveLength(1);
});

it('WAR-13/57 · an active intent adds five points but never bypasses attacker conditions or cadence', () => {
  const s = snapshot(0);
  const m = s.ai.records.find(r => r.countryId === 'c-1')!;
  const intent: CountryMind['intent'] = {
    action: 'exploreExpansion', createdTick: 21, expiresTick: 35, score: 70,
    goalAtDecision: 'expansion', targetCountryId: null, reasonCodes: ['sole-candidate', 'goal-match'],
  };
  const a = s.countryStats.find(r => r.countryId === 'c-1')!;
  const b = s.countryStats.find(r => r.countryId === 'c-81')!;
  expect(scoreRoute(a, b, m, 'land').score).toBe(64);
  expect(scoreRoute(a, b, { ...m, intent }, 'land').score).toBe(69);
  expect(reviewWars(s)).toBe(s);
  const withIntent = { ...s, ai: { ...s.ai, records: s.ai.records.map(r => r === m ? { ...r, intent } : r) } };
  expect(wars(reviewWars(withIntent))).toHaveLength(1);
  for (const patch of [{ stability: 59 }, { warFatigue: 50 }]) {
    const low = { ...withIntent, countryStats: s.countryStats.map(r => r === a ? { ...r, ...patch } : r) };
    expect(reviewWars(low)).toBe(low);
  }
  const later = { ...withIntent, tickCount: 35 };
  expect(reviewWars(later)).toBe(later);
  const development = { ...withIntent, ai: { ...s.ai, records: [{ ...m, goal: 'development' as const, intent }] } };
  expect(reviewWars(development)).toBe(development);
});

it('WAR-57 · a real 14/28-day intent cycle neither declares early nor frees an unresolved slot', () => {
  let state = createSimulation(42);
  for (const tick of [7, 14, 21, 28, 35, 42, 49, 56, 63]) {
    state = advanceTicks(state, 7).state;
    const mind = state.ai.records.find(m => m.countryId === 'c-2')!;
    const start = tick - (tick - 7) % 28;
    expect(mind.cooldownUntil.exploreExpansion).toBe(start + 28);
    if (tick < start + 14) {
      expect(mind.intent).toMatchObject({ action: 'exploreExpansion', createdTick: start, expiresTick: start + 14 });
    } else {
      expect(mind.intent).toBeNull();
    }
    const participating = wars(state).filter(w => w.attackerId === 'c-2' || w.defenderId === 'c-2');
    if (tick < 35) expect(participating).toHaveLength(0);
    else expect(participating).toMatchObject([{ id: 'w-1', attackerId: 'c-2', startedTick: 35 }]);
  }
});

it('WAR-14/62 · 28 days after introduction and absolute country phase, without catch-up', () => {
  for (const [start, expected] of [
    [0, [28, 35, 42, 49]], [448, [476, 483, 490, 497]], [450, [504, 483, 490, 497]],
  ] as const) {
    expected.forEach((first, i) => {
      const ticks = Array.from({ length: 90 }, (_, j) => start + j);
      expect(ticks.filter(t => reviewDue(`c-${i + 5}`, t, start)).slice(0, 2)).toEqual([first, first + 28]);
    });
  }
});

it('WAR-15/17 · exact integer land and sea scores, risk equality and one above, ignoring carry', () => {
  const s = snapshot();
  const mind = s.ai.records[0]!;
  const a: CountryStats = { ...s.countryStats[0]!, militaryMilli: 10 ** 13, militaryCarry: -1, economyMilli: 10 ** 15 };
  const b = { ...a, militaryCarry: 0 };
  const traits = (riskTolerance: number) => ({ ...mind, profile: { ...mind.profile, riskTolerance } });
  expect(scoreRoute(a, b, traits(40), 'land')).toEqual({ score: 60, risk: 55, acceptable: true });
  expect(scoreRoute(a, b, traits(39), 'land').acceptable).toBe(false);
  expect(scoreRoute(a, b, traits(40), 'sea')).toEqual({ score: 49, risk: 70, acceptable: false });
});

it('WAR-16/18 · first RNG draws at p−1 succeed and p fail, without a retry', () => {
  // First draws of the given Mulberry32 seeds are independent boundary vectors.
  for (const [aggression, score, p, winSeed, loseSeed] of [
    [5, 65, 25, 16771, 14071], [30, 70, 150, 289, 10656],
    [55, 75, 275, 11354, 6541], [80, 80, 400, 16398, 874],
  ] as const) {
    expect(chanceBps(score)).toBe(p);
    for (const [seed, draw] of [[winSeed, p - 1], [loseSeed, p]] as const) {
      const s = snapshot(aggression, seed);
      const expected = nextRandom(s.rng);
      expect(Math.floor(expected.value * 10_000)).toBe(draw);
      const result = reviewWars(s);
      expect(result.rng).toEqual(expected.rng);
      expect(wars(result)).toHaveLength(draw < p ? 1 : 0);
    }
  }
  expect(chanceBps(64)).toBe(0);
  expect(chanceBps(100)).toBe(400);
});

it('WAR-19/61 · reduce valid routes per country first, then use defender ID to break ties', () => {
  const route = { attackerId: 'c-1', defenderId: 'c-10', score: 75, risk: 20, type: 'land',
    sourceId: 't-2', targetId: 't-3', acceptable: true } as const;
  expect(selectTarget([
    { ...route, score: 80, acceptable: false }, { ...route, score: 74, risk: 19 },
    { ...route, risk: 21 }, { ...route, type: 'sea', sourceId: 't-1' },
    { ...route, sourceId: 't-10', targetId: 't-1' }, { ...route, targetId: 't-10' }, route,
  ])).toBe(route);
  const lowerId = { ...route, type: 'sea', defenderId: 'c-2' } as const;
  expect(selectTarget([route, lowerId])).toBe(lowerId);
  expect(selectTarget([route, { ...lowerId, risk: 21 }])).toBe(route);
  expect(selectTarget([route, { ...lowerId, score: 74, risk: 19 }])).toBe(route);
  expect(selectTarget([{ ...route, score: 64 }])).toBeUndefined();

  // Two approved routes to each opponent from the same real set of bases.
  const s = snapshot(80, 7, ['c-13', 'c-133', 'c-60']);
  const result = reviewWars(s);
  expect(result.rng).toEqual(nextRandom(s.rng).rng);
  expect(wars(result)[0]).toMatchObject({ defenderId: 'c-60',
    startingTerritories: { attacker: ['t-20', 't-21', 't-22'], defender: ['t-82'] } });
  const failed = { ...s, rng: createRandom(42) };
  expect(reviewWars(failed).rng).toEqual(nextRandom(failed.rng).rng);
});

it('WAR-20/21/23 · deterministic slot conflicts, rejected chain and caps', () => {
  const a = { attackerId: 'c-10', defenderId: 'c-8', score: 75, risk: 10 } as const;
  const b = { ...a, attackerId: 'c-2' } as const;
  const c = { ...a, defenderId: 'c-2' } as const;
  const d = { ...a, attackerId: 'c-12', defenderId: 'c-14' } as const;
  const e = { ...a, attackerId: 'c-16', defenderId: 'c-17' } as const;
  const list = [e, a, c, d, b];
  expect(resolveProposals(list, 0)).toEqual([b, d]);
  expect(resolveProposals(list, 11)).toEqual([b]);
  expect(resolveProposals([b, { ...a, score: 76 }], 0)).toEqual([{ ...a, score: 76 }]);
  expect(resolveProposals([b, { ...a, risk: 9 }], 0)).toEqual([{ ...a, risk: 9 }]);
});

it('WAR-22/25/44 · reciprocal success consumes both draws, issues one ID and reserves both sides', () => {
  const s = snapshot(100, 10060);
  const mutual = { ...s,
    countryStats: s.countryStats.map(r => r.countryId === 'c-1' ? { ...r, militaryMilli: 100 } : r),
    ai: { ...s.ai, records: s.ai.records.map((m): CountryMind => m.countryId === 'c-81'
      ? { ...s.ai.records[0]!, countryId: m.countryId } : m).reverse() },
  };
  const counts = metrics();
  const result = reviewWars(mutual, counts);
  expect(counts).toMatchObject({ reviews: 2, attempts: 2, draws: 2, proposals: 2, accepted: 1, rejected: 1 });
  expect(result.rng).toEqual(nextRandom(nextRandom(mutual.rng).rng).rng);
  expect(result.war).toMatchObject({ nextWarId: 2, wars: [{
    id: 'w-1', attackerId: 'c-1', defenderId: 'c-81', startedTick: 28, startedDate: '2027-01-03',
    startingTerritories: { attacker: ['t-1'], defender: ['t-125'] }, nextBattleTick: 35, lastCaptureTick: 28,
    status: 'active', battleCount: 0, attackerWins: 0, defenderWins: 0, fronts: [], occupations: [],
    lastBattle: null, awaitingSinceTick: null, stopReason: null, outcomeHint: null,
  }] });
  for (const status of ['active', 'awaitingPeace'] as const) {
    const occupied = structuredClone(result);
    wars(occupied)[0]!.status = status;
    expect(reviewWars({ ...occupied, tickCount: 56 }).rng).toBe(occupied.rng);
  }
  expect(Array.from({ length: 8 }, (_, i) => firstOffset(`w-${i + 1}`))).toEqual([7, 8, 9, 10, 11, 12, 13, 7]);
});

it('WAR-24 · twelve active slots suppress all draws even with a free eligible pair', () => {
  const s = snapshot();
  const bases = startingBases(s.world, s.war.controlBaseline);
  const template = wars(reviewWars(s))[0]!;
  const pairs = [[2, 37], [3, 70], [4, 55], [5, 138], [6, 23], [7, 11], [8, 94], [10, 31],
    [12, 153], [13, 60], [14, 15], [17, 116]] as const;
  const active = pairs.map(([a, b], i): WarRecord => ({
    ...template, id: `w-${i + 1}`, attackerId: `c-${a}`, defenderId: `c-${b}`,
    startingTerritories: { attacker: bases.get(`c-${a}`)!, defender: bases.get(`c-${b}`)! },
  }));
  if (s.war.mode !== 'enabled') throw new Error('Expected enabled world');
  const full = { ...s, war: { ...s.war, wars: active, nextWarId: 13 } };
  expect(reviewWars(full)).toBe(full);
});
