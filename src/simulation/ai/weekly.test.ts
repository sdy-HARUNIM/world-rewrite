import { createInitialWorld } from '../../world/state';
import { expect, it } from 'vitest';
import { nextRandom } from '../random';
import { createSimulation } from '../state';
import { createMind, nextEvaluationTick, planWeek, validateMind, type CountryMind } from './weekly';

const { world, countryStats, rng } = createSimulation(42, { world: createInitialWorld(), startDate: '2026-12-06' });
const previous = world.countries.map(({ id }) => createMind(id, 42, 0));

it('initializes all waiting periods at the actual AI start tick', () => {
  const mind = createMind('c-1', 42, 450);
  expect(mind).toEqual({
    countryId: 'c-1', profile: { aggression: 57, riskTolerance: 53, developmentPreference: 79 },
    goal: null, goalSinceTick: null, lastEvaluationTick: null, lastDecision: null, intent: null,
    nextActionTick: 450, cooldownUntil: { develop: 450, prepareDefense: 450, stabilize: 450, exploreExpansion: 450 },
  });
  expect(() => validateMind(mind, 450, 450, true)).not.toThrow();
  expect(() => validateMind(mind, 450, 449, true)).toThrow();
  expect(() => validateMind(mind, 450, 451, false)).not.toThrow();
});

it('schedules strictly after initialization and the current completed tick', () => {
  expect(nextEvaluationTick(0, 0)).toBe(7);
  expect(nextEvaluationTick(6, 0)).toBe(7);
  expect(nextEvaluationTick(448, 448)).toBe(455);
  expect(nextEvaluationTick(450, 450)).toBe(455);
  expect(nextEvaluationTick(455, 450)).toBe(462);
  for (const tick of [0, 6, 8]) expect(() => planWeek(world, countryStats, previous, tick, rng)).toThrow();
});

it('plans from one snapshot in numeric ID order regardless of input order', () => {
  const normal = planWeek(world, countryStats, previous, 7, rng);
  const reversed = { ...world, countries: [...world.countries].reverse() };
  const shuffled = planWeek(reversed, [...countryStats].reverse(), [...previous].reverse(), 7, rng);
  expect(shuffled).toEqual(normal);
  expect(normal.plans.map(p => p.mind.countryId)).toEqual(Array.from({ length: 202 }, (_, i) => 'c-' + (i + 1)));
  expect(normal.plans.every(p => p.mind.goalSinceTick === 7 && p.mind.lastEvaluationTick === 7)).toBe(true);
  const territoryless = world.countries.find(c => c.sourceRef === 'SADR')!;
  expect(normal.plans.find(p => p.mind.countryId === territoryless.id)?.mind.goal).toBe('survival');
  expect(previous.every(mind => mind.goal === null && mind.lastEvaluationTick === null)).toBe(true);
  expect(reversed.countries[0]!.id).toBe('c-202');
  expect(world.countries.every(c => c.participation === 'undecided')).toBe(true);
});

it('clears active goals and intents on exclusion without losing profiles or resetting waits', () => {
  const first = planWeek(world, countryStats, previous, 7, rng);
  const records = first.plans.map(p => p.mind);
  const changed = structuredClone(world);
  changed.countries[0]!.participation = 'ineligible';
  changed.countries[1]!.status = 'extinct';
  const { plans } = planWeek(changed, countryStats, records, 14, first.rng);
  for (const i of [0, 1]) {
    expect(records[i]!.intent).not.toBeNull();
    expect(plans[i]).toEqual({ mind: { ...records[i], goal: null, goalSinceTick: null, intent: null }, selected: null });
  }
  expect(plans[2]!.mind.goalSinceTick).toBe(7);
});

it('changes an impossible goal while deferring a new action until the global wait ends', () => {
  const one = { ...world, countries: [world.countries[0]!] };
  const stats = countryStats[0]!;
  const initial = planWeek(one, [stats], [previous[0]!], 7, rng);
  const active = initial.plans[0]!.mind;
  expect(active.lastDecision).toMatchObject({ action: 'develop', goalAtDecision: 'development' });
  const missing = {
    ...stats, initialPopulationMilli: null, populationMilli: null, populationCarry: null,
    initialEconomyMilli: null, economyMilli: null, economyCarry: null,
    initialMilitaryMilli: null, militaryMilli: null, militaryCarry: null,
  };
  const deferred = planWeek(one, [missing], [active], 14, rng, true);
  const waiting = deferred.plans[0]!.mind;
  expect(deferred.plans[0]!.selected).toBeNull();
  expect(waiting).toEqual({
    ...active, goal: 'survival', goalSinceTick: 14, lastEvaluationTick: 14, intent: null,
  });
  expect(deferred.rng).toBe(rng);
  expect(deferred.counts).toEqual({ multiple: 0, draws: 0 });
  const resumed = planWeek(one, [missing], [waiting], 21, rng);
  expect(resumed.plans[0]).toMatchObject({
    selected: 'stabilize',
    mind: {
      goal: 'survival', goalSinceTick: 14, lastEvaluationTick: 21,
      lastDecision: { action: 'stabilize', createdTick: 21, score: 59 },
      cooldownUntil: { develop: 35, stabilize: 49 },
    },
  });
});

it('does not publish partial plans or consume the caller RNG if a late evaluation fails', () => {
  const first = planWeek(world, countryStats, previous, 7, rng);
  const later = first.plans.map(p => p.mind);
  const corrupt = later.map(row => row.countryId === 'c-202'
    ? { ...row, profile: { ...row.profile, aggression: NaN } } : row);
  const before = structuredClone({ corrupt, rng, countryStats, world });
  expect(() => planWeek(world, countryStats, corrupt, 21, rng)).toThrow('c-202');
  expect({ corrupt, rng, countryStats, world }).toEqual(before);
  expect(() => planWeek(world, countryStats, [...previous.slice(1), previous[1]!], 7, rng)).toThrow();
});

it('counts only real multi-candidate draws without interfering with plans or RNG', () => {
  const on = planWeek(world, countryStats, previous, 7, rng, true);
  const off = planWeek(world, countryStats, previous, 7, rng);
  expect(on.plans).toEqual(off.plans);
  expect(on.rng).toEqual(off.rng);
  expect(off.counts).toBeUndefined();
  expect(on.counts!.multiple).toBe(on.counts!.draws);
  const blocked = planWeek(world, countryStats, on.plans.map(plan => plan.mind), 14, rng, true);
  expect(blocked.plans.every(plan => plan.selected === null)).toBe(true);
  expect(blocked.counts).toEqual({ multiple: 0, draws: 0 });
  expect(blocked.rng).toBe(rng);
});

it('validates the full profile domain and the live intent timeline independently of past waits', () => {
  const { plans } = planWeek(world, countryStats, previous, 7, rng);
  const active = plans.find(p => p.mind.intent !== null)!.mind;
  const intent = active.intent!;
  const check = (patch: Partial<CountryMind>) => validateMind({ ...active, ...patch }, 0, 14, true);
  expect(() => check({ profile: { aggression: 0, riskTolerance: 100, developmentPreference: 0 } })).not.toThrow();
  for (const aggression of [-1, 0.5, 101, NaN]) {
    expect(() => check({ profile: { ...active.profile, aggression } })).toThrow();
  }
  for (const patch of [
    { goal: null }, { goalSinceTick: null }, { goalSinceTick: 14 }, { lastEvaluationTick: 8 },
    { nextActionTick: 20 }, { cooldownUntil: { ...active.cooldownUntil, [intent.action]: 34 } },
    { intent: { ...intent, expiresTick: 22 } }, { intent: { ...intent, createdTick: 6 } },
  ]) expect(() => check(patch)).toThrow();
  expect(() => validateMind(active, 7, 14, true)).toThrow();
  expect(() => validateMind(active, 0, 14, false)).toThrow();
  expect(() => validateMind(active, 0, 21, true)).toThrow();
  expect(() => validateMind({ ...active, intent: null }, 0, 42, true)).not.toThrow();
});

it('rejects impossible historical cooldowns even when no intent is active', () => {
  const row: CountryMind = {
    ...previous[0]!, goal: 'development', goalSinceTick: 7, lastEvaluationTick: 35,
    lastDecision: {
      action: 'hold', goalAtDecision: 'development', score: 45, createdTick: 35,
      targetCountryId: null, reasonCodes: ['sole-candidate', 'hold'],
    },
    cooldownUntil: { develop: 35, prepareDefense: 49, stabilize: 0, exploreExpansion: 0 }, nextActionTick: 35,
  };
  expect(() => validateMind(row, 0, 42, true)).not.toThrow();
  for (const develop of [27, 28, 34, 42, 49, 56, 70, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    const cooldownUntil = { ...row.cooldownUntil, develop };
    expect(() => validateMind({ ...row, cooldownUntil }, 0, 42, true)).toThrow();
  }
  const lastDecision = { ...row.lastDecision!, createdTick: 28 };
  expect(() => validateMind({ ...row, lastDecision }, 0, 42, true)).toThrow();
});

it('replays real draws at the third weekly boundary in numeric ID order', () => {
  const first = planWeek(world, countryStats, previous, 7, rng);
  const second = planWeek(world, countryStats, first.plans.map(p => p.mind), 14, first.rng);
  const minds = second.plans.map(p => p.mind);
  const measured = planWeek(world, countryStats, minds, 21, second.rng, true);
  const plain = planWeek(world, countryStats, minds, 21, second.rng);
  const reversed = planWeek({ ...world, countries: [...world.countries].reverse() },
    [...countryStats].reverse(), [...minds].reverse(), 21, second.rng, true);
  expect(reversed).toEqual(measured);
  expect(measured.counts).toEqual({ multiple: 42, draws: 42 });
  expect(measured.plans.filter(p => p.mind.lastDecision?.reasonCodes[0] === 'weighted-choice')).toHaveLength(42);
  let expected = second.rng;
  for (let i = 0; i < 42; i++) expected = nextRandom(expected).rng;
  expect(measured.rng).toEqual(expected);
  expect(plain.rng).toEqual(expected);
  expect(plain.plans).toEqual(measured.plans);
  for (const [index, plan] of measured.plans.entries()) {
    const original = first.plans[index]!.mind.intent;
    if (original) expect(plan.selected).not.toBe(original.action);
  }
});

it('rejects hold disguised as an active intent even with a matching fabricated deadline', () => {
  const { plans } = planWeek(world, countryStats, previous, 7, rng);
  const active = plans.find(p => p.mind.intent !== null)!.mind;
  const forged = JSON.parse(JSON.stringify(active));
  forged.intent.action = 'hold';
  forged.cooldownUntil.hold = 35;
  expect(() => validateMind(forged, 0, 7, true)).toThrow();
});

it('rejects unknown profile fields and an active intent without any goal', () => {
  const { plans } = planWeek(world, countryStats, previous, 7, rng);
  const active = plans.find(p => p.mind.intent !== null)!.mind;
  const extra = { ...active.profile, unknownTrait: 42 };
  expect(() => validateMind({ ...active, profile: extra }, 0, 7, true)).toThrow();
  expect(() => validateMind({ ...active, goal: null, goalSinceTick: null }, 0, 7, true)).toThrow();
});
