import { describe, expect, it } from 'vitest';
import { createRandom, nextRandom } from '../random';
import type { Profile, Situation } from './analysis';
import { actionScores, chooseGoal, goalScores, isEmergency, selectAction } from './decision';

const profile: Profile = { aggression: 45, riskTolerance: 20, developmentPreference: 40 };
const situation: Situation = {
  populationMilli: 1000, economyMilli: 650, militaryMilli: 19,
  e: 52, m: 95, stability: 60, warFatigue: 0,
};

describe('country goals', () => {
  it('rounds 56.50 up to 57, breaks ties in order and retains a tied current goal', () => {
    expect(goalScores(profile, situation)).toEqual({ survival: 57, development: 57, defense: 57, expansion: 57 });
    expect(chooseGoal(profile, situation, null, null, 7)).toBe('survival');
    expect(chooseGoal(profile, situation, 'expansion', 7, 70)).toBe('expansion');
    const stable = { ...situation, stability: 62 };
    expect(chooseGoal(profile, stable, null, null, 7)).toBe('development');
    expect(chooseGoal({ ...profile, developmentPreference: 38 }, stable, null, null, 7)).toBe('defense');
  });

  it('requires both 28 elapsed days and a 10 point lead unless the current goal is impossible', () => {
    const ten = { ...profile, developmentPreference: 60 };
    const nine = { ...profile, developmentPreference: 58 };
    expect(chooseGoal(ten, situation, 'expansion', 7, 34)).toBe('expansion');
    expect(chooseGoal(nine, situation, 'expansion', 7, 35)).toBe('expansion');
    expect(chooseGoal(ten, situation, 'expansion', 7, 35)).toBe('development');
    expect(chooseGoal(ten, { ...situation, stability: 59 }, 'expansion', 7, 8)).toBe('development');
  });

  it.each([
    [39, 0, true], [40, 0, false], [60, 69, false], [60, 70, true],
  ] as const)('checks emergency at stability %i, fatigue %i', (stability, warFatigue, emergency) => {
    const row = { ...situation, stability, warFatigue };
    expect(isEmergency(row)).toBe(emergency);
    expect(chooseGoal(profile, row, 'development', 7, 14)).toBe(emergency ? 'survival' : 'development');
  });

  it('requires stability >= 60, fatigue < 50 and positive raw values for expansion', () => {
    const row = { ...situation, warFatigue: 49, m: 0 };
    expect(goalScores(profile, row).expansion).toBe(33);
    for (const patch of [{ stability: 59 }, { warFatigue: 50 }, { populationMilli: 0 },
      { economyMilli: 0 }, { militaryMilli: 0 }, { m: null }]) {
      expect(goalScores(profile, { ...row, ...patch })).not.toHaveProperty('expansion');
    }
  });

  it('distinguishes known zeros, missing country data and missing relative values', () => {
    const zero = { ...situation, populationMilli: 0, economyMilli: 0, militaryMilli: 0, e: 0, m: 0 };
    expect(goalScores(profile, zero)).toEqual({ survival: 57, development: 70, defense: 90 });
    expect(goalScores(profile, { ...zero, populationMilli: null })).toEqual({ survival: 57, defense: 90 });
    expect(goalScores(profile, { ...zero, militaryMilli: null })).toEqual({ survival: 57, development: 70 });
    expect(goalScores(profile, { ...zero, economyMilli: null })).toEqual({ survival: 57 });
    expect(goalScores(profile, { ...situation, e: null, m: null })).toEqual({ survival: 57 });
  });
});

describe('country actions', () => {
  it('calculates the development tie-break and the r2 seed 42 / c-1 example', () => {
    const rng = createRandom(42);
    const tied = { aggression: 60, riskTolerance: 40, developmentPreference: 70 };
    const input = { ...situation, e: 40, m: 30, stability: 70 };
    expect(goalScores(tied, input)).toEqual({ survival: 49, development: 75, defense: 75, expansion: 52 });
    const goal = chooseGoal(tied, input, null, null, 7);
    expect(goal).toBe('development');
    const scores = actionScores(tied, input, goal);
    expect(scores).toEqual({ hold: 45, develop: 85, prepareDefense: 62, stabilize: 34, exploreExpansion: 44 });
    expect(selectAction(scores, rng)).toEqual({ action: 'develop', rng, method: 'sole-candidate' });

    const c1 = { aggression: 57, riskTolerance: 53, developmentPreference: 79 };
    const stats = { ...input, e: 29, m: 29 };
    expect(goalScores(c1, stats)).toEqual({ survival: 47, development: 82, defense: 70, expansion: 53 });
    expect(actionScores(c1, stats, 'development')).toEqual({
      hold: 45, develop: 90, prepareDefense: 58, stabilize: 34, exploreExpansion: 45,
    });
  });

  it('uses the same basic requirements as goals independently of action scores', () => {
    const scores = (patch: Partial<Situation>) => actionScores(profile, { ...situation, ...patch }, 'development');
    const unavailable = { hold: 45, stabilize: 38 };
    expect(scores({ economyMilli: null })).toEqual(unavailable);
    expect(scores({ e: null, m: null })).toEqual(unavailable);
    expect(scores({ populationMilli: null })).toEqual({ ...unavailable, prepareDefense: 50 });
    expect(scores({ militaryMilli: null })).toEqual({ ...unavailable, develop: 71 });
    expect(scores({ populationMilli: 0, economyMilli: 0, militaryMilli: 0, e: 0, m: 0 }))
      .toEqual({ ...unavailable, develop: 84, prepareDefense: 74 });
    expect(scores({ e: null, m: 0 })).toHaveProperty('exploreExpansion', 28);
    expect(scores({ stability: 39 })).toEqual({ hold: 45, stabilize: 47 });
    expect(scores({ warFatigue: 70 })).toEqual({ hold: 45, stabilize: 52 });
  });

  it('rejects malformed scores before the draw', () => {
    const counts = { multiple: 0, draws: 0 };
    for (const develop of [-1, 50.1, 101, Infinity, NaN]) {
      expect(() => selectAction({ develop, stabilize: 100 }, createRandom(42), counts)).toThrow();
    }
    expect(counts).toEqual({ multiple: 0, draws: 0 });
  });

  it('rounds each full score once with a 25 point bonus for the matching goal alone', () => {
    const p = { aggression: 37, riskTolerance: 62, developmentPreference: 47 };
    const row = { ...situation, e: 37, m: 45, stability: 64, warFatigue: 12 };
    expect(goalScores(p, row)).toEqual({ survival: 53, development: 64, defense: 58, expansion: 52 });
    const base = { hold: 45, develop: 52, prepareDefense: 49, stabilize: 39, exploreExpansion: 45 };
    expect(actionScores(p, row, 'survival')).toEqual({ ...base, stabilize: 64 });
    expect(actionScores(p, row, 'development')).toEqual({ ...base, develop: 77 });
    expect(actionScores(p, row, 'defense')).toEqual({ ...base, prepareDefense: 74 });
    expect(actionScores(p, row, 'expansion')).toEqual({ ...base, exploreExpansion: 70 });
  });

  it('caps scores and omits actions with missing operands', () => {
    const row = { ...situation, stability: 0, warFatigue: 100, e: null, m: null };
    expect(goalScores(profile, row)).toEqual({ survival: 100 });
    expect(actionScores(profile, row, 'survival')).toEqual({ hold: 45, stabilize: 100 });
    const zero = { ...situation, stability: 70, e: 0, m: 0 };
    expect(actionScores(profile, zero, 'survival')).toEqual({
      hold: 45, develop: 59, prepareDefense: 74, stabilize: 59, exploreExpansion: 28,
    });
  });

  it('always considers hold, admits scores from 50 and includes hold through 53 only', () => {
    const rng = createRandom(7);
    const next = nextRandom(rng).rng;
    expect(selectAction({}, rng)).toEqual({ action: 'hold', rng, method: 'sole-candidate' });
    expect(selectAction({ develop: 49 }, rng)).toEqual({ action: 'hold', rng, method: 'sole-candidate' });
    expect(selectAction({ develop: 50 }, rng)).toEqual({ action: 'hold', method: 'weighted-choice', rng: next });
    expect(selectAction({ develop: 53 }, rng)).toEqual({ action: 'hold', method: 'weighted-choice', rng: next });
    expect(selectAction({ develop: 54, stabilize: 49 }, rng))
      .toEqual({ action: 'develop', rng, method: 'sole-candidate' });
  });

  it('includes a score 8 behind, excludes 9 behind and preserves RNG for one candidate', () => {
    const rng = createRandom(4);
    expect(selectAction({ develop: 80, stabilize: 72 }, rng))
      .toEqual({ action: 'stabilize', method: 'weighted-choice', rng: nextRandom(rng).rng });
    expect(selectAction({ develop: 80, stabilize: 71 }, rng).rng).toBe(rng);
  });

  it('assigns k = 8 and k = 9 to adjacent buckets of weights 9 and 5 in action order', () => {
    const scores = Object.freeze({ prepareDefense: 76, develop: 80 });
    const rng = createRandom(42);
    expect(nextRandom(rng).value * 2 ** 32).toBe(2581720956);
    expect(selectAction(scores, rng))
      .toEqual({ action: 'develop', method: 'weighted-choice', rng: nextRandom(rng).rng });
    const other = createRandom(5);
    expect(selectAction(scores, other))
      .toEqual({ action: 'prepareDefense', method: 'weighted-choice', rng: nextRandom(other).rng });
  });

  it('uses a fixed bucket order even when the caller supplies equal scores in reverse', () => {
    const scores = { exploreExpansion: 75, stabilize: 75, prepareDefense: 75, develop: 75 };
    expect([7, 0, 1, 4].map(seed => selectAction(scores, createRandom(seed)).action))
      .toEqual(['develop', 'prepareDefense', 'stabilize', 'exploreExpansion']);
  });
});

it('records one draw per multiple-candidate selection and none for a single choice', () => {
  const counts = { multiple: 0, draws: 0 };
  const rng = createRandom(42);
  selectAction({ develop: 80 }, rng, counts);
  expect(counts).toEqual({ multiple: 0, draws: 0 });
  const measured = selectAction({ develop: 80, prepareDefense: 76 }, rng, counts);
  expect(counts).toEqual({ multiple: 1, draws: 1 });
  expect(measured).toEqual(selectAction({ develop: 80, prepareDefense: 76 }, rng));
});
