import { expect, it } from 'vitest';
import { createRandom, nextRandom } from '../random';
import { decideAction, type ActionTiming } from './intent';

const ready: ActionTiming = {
  intent: null, lastDecision: null, nextActionTick: 0,
  cooldownUntil: { develop: 0, prepareDefense: 0, stabilize: 0, exploreExpansion: 0 },
};
const profile = { aggression: 80, riskTolerance: 50, developmentPreference: 80 };
const situation = { populationMilli: 1, economyMilli: 1, militaryMilli: 1, e: 0, m: 0, stability: 70, warFatigue: 0 };
const missingMilitary = { ...situation, militaryMilli: null, m: null };
const rng = createRandom(42);
const develop = (previous: ActionTiming, tick: number) =>
  decideAction(previous, profile, missingMilitary, 'development', tick, rng);
const first = develop(ready, 7);

it('retains the original decision through a goal change and score drop, then expires it after 14 days', () => {
  expect(first.lastDecision).toEqual({
    action: 'develop', goalAtDecision: 'development', createdTick: 7, score: 98,
    targetCountryId: null, reasonCodes: ['sole-candidate', 'goal-match'],
  });
  expect(first.intent).toEqual({ ...first.lastDecision, expiresTick: 21 });
  expect(first.nextActionTick).toBe(21);
  expect(first.cooldownUntil).toEqual({ ...ready.cooldownUntil, develop: 35 });
  expect(first.rng).toBe(rng);
  // Without the bonus and at e=100, a fresh develop would score only 48.
  const kept = decideAction(first, profile, { ...situation, e: 100 }, 'defense', 14, rng);
  expect(kept.intent).toBe(first.intent);
  expect(kept.lastDecision).toBe(first.lastDecision);
  expect(kept.selected).toBeNull();
  expect(kept.rng).toBe(rng);
  expect(develop(kept, 20).intent).toBe(first.intent);
  const hold = develop(kept, 21);
  expect(hold.selected).toBe('hold');
  expect(hold.lastDecision).toEqual({
    action: 'hold', goalAtDecision: 'development', createdTick: 21, score: 45,
    targetCountryId: null, reasonCodes: ['sole-candidate', 'hold'],
  });
  expect(hold.intent).toBeNull();
  expect(hold.rng).toBe(rng);
  expect(hold.nextActionTick).toBe(21);
  expect(hold.cooldownUntil).toBe(first.cooldownUntil);
  expect(develop(hold, 34).selected).toBe('hold');
  expect(develop(hold, 35).selected).toBe('develop');
});

it('allows a different choice at expiry without clearing the original cooldown', () => {
  const second = decideAction(first, profile, { ...situation, populationMilli: null }, 'defense', 21, rng);
  expect(second.intent).toMatchObject({ action: 'prepareDefense', createdTick: 21, expiresTick: 35 });
  expect(second.lastDecision).toMatchObject({ action: 'prepareDefense', score: 93, goalAtDecision: 'defense' });
  expect(second.nextActionTick).toBe(35);
  expect(second.cooldownUntil).toMatchObject({ develop: 35, prepareDefense: 49 });
  expect(develop(second, 35).intent?.action).toBe('develop');
});

it('clears impossible or emergency-incompatible intents without bypassing the wait', () => {
  const impossible = decideAction(first, profile, { ...situation, populationMilli: null }, 'defense', 14, rng);
  const crisis = { ...situation, stability: 39 };
  const canceled = decideAction(first, profile, crisis, 'survival', 14, rng);
  for (const result of [impossible, canceled]) {
    expect(result).toMatchObject({ intent: null, selected: null, nextActionTick: 21 });
    expect(result.lastDecision).toBe(first.lastDecision);
    expect(result.cooldownUntil).toBe(first.cooldownUntil);
    expect(result.rng).toBe(rng);
  }
  const stable = decideAction(canceled, profile, crisis, 'survival', 21, rng);
  expect(stable.selected).toBe('stabilize');
  expect(stable.rng).toBe(rng);
  expect(decideAction(stable, profile, crisis, 'survival', 28, rng).intent).toBe(stable.intent);
  const waiting = decideAction(stable, profile, { ...situation, warFatigue: 70 }, 'survival', 35, rng);
  expect(waiting.selected).toBe('hold');
  expect(waiting.cooldownUntil).toBe(stable.cooldownUntil);
  expect(waiting.rng).toBe(rng);
  expect(first.intent?.action).toBe('develop');
});

it('records a non-matching choice when the goal action is on cooldown', () => {
  const second = decideAction(first, profile, situation, 'development', 21, rng);
  expect(second.lastDecision).toEqual({
    action: 'prepareDefense', goalAtDecision: 'development', createdTick: 21, score: 68,
    targetCountryId: null, reasonCodes: ['sole-candidate'],
  });
  expect(second.intent).toEqual({ ...second.lastDecision, expiresTick: 35 });
});

it('keeps expansion at relative zero but releases it when a raw value or a stability condition fails', () => {
  const bold = { aggression: 100, riskTolerance: 100, developmentPreference: 0 };
  const boundary = { ...situation, stability: 60, warFatigue: 49 };
  const start = decideAction(ready, bold, boundary, 'expansion', 7, rng);
  expect(start.intent).toMatchObject({ action: 'exploreExpansion', score: 85 });
  expect(decideAction(start, bold, boundary, 'expansion', 14, rng).intent).toBe(start.intent);
  for (const patch of [{ populationMilli: 0 }, { economyMilli: 0 }, { militaryMilli: 0 },
    { stability: 59 }, { warFatigue: 50 }]) {
    const released = decideAction(start, bold, { ...boundary, ...patch }, 'survival', 14, rng);
    expect(released).toMatchObject({ intent: null, selected: null, nextActionTick: 21 });
    expect(released.lastDecision).toBe(start.lastDecision);
    expect(released.cooldownUntil).toBe(start.cooldownUntil);
    expect(released.rng).toBe(rng);
  }
});

it('distinguishes weighted hold and develop decisions and consumes exactly one draw for each', () => {
  const counts = { multiple: 0, draws: 0 };
  const draw = (seed: number) => decideAction(ready, { ...profile, developmentPreference: 20 },
    { ...missingMilitary, e: 96 }, 'development', 7, createRandom(seed), counts);
  const hold = draw(7);
  expect(hold.lastDecision).toMatchObject({ action: 'hold', score: 45, reasonCodes: ['weighted-choice', 'hold'] });
  expect(hold.intent).toBeNull();
  expect(hold.nextActionTick).toBe(ready.nextActionTick);
  expect(hold.cooldownUntil).toBe(ready.cooldownUntil);
  expect(hold.rng).toEqual(nextRandom(createRandom(7)).rng);
  const selected = draw(42);
  expect(selected.lastDecision).toMatchObject({
    action: 'develop', score: 53, reasonCodes: ['weighted-choice', 'goal-match'],
  });
  expect(selected.intent).toEqual({ ...selected.lastDecision, expiresTick: 21 });
  expect(selected.rng).toEqual(nextRandom(rng).rng);
  expect(counts).toEqual({ multiple: 2, draws: 2 });
});
