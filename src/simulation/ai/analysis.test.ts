import { describe, expect, it } from 'vitest';
import { createInitialWorld, ownedTerritories } from '../../world/state';
import { createRandom, nextRandom } from '../random';
import { createCountryStats } from '../stats';
import { buildSituations, canEvaluate, createProfile, profileSeed, relativeStrength } from './analysis';

const world = createInitialWorld();
const stats = createCountryStats(world, '2026-12-06');

describe('country profiles', () => {
  it.each([
    [42, 'c-1', 2254659376, 57, 53, 79],
    [42, 'c-2', 2304992233, 59, 60, 37],
    [0, 'c-1', 305130380, 52, 39, 65],
    [4294967295, 'c-202', 60049546, 49, 75, 34],
  ] as const)('matches the FNV-1a seed and three draws for %i / %s', (seed, id, hash, a, r, d) => {
    expect(profileSeed(seed, id)).toBe(hash);
    expect(createProfile(seed, id)).toEqual({ aggression: a, riskTolerance: r, developmentPreference: d });
  });

  it('reproduces all profiles after renaming, reordering and advancing the simulation RNG', () => {
    const rng = createRandom(42);
    const profiles = new Map(world.countries.map(c => [c.id, createProfile(rng.initialSeed, c.id)]));
    expect(profiles.size).toBe(202);
    const advanced = nextRandom(rng).rng;
    const renamed = world.countries.map(c => ({ ...c, currentName: 'Same name' })).reverse();
    for (const country of renamed) {
      const profile = createProfile(advanced.initialSeed, country.id);
      expect(profile).toEqual(profiles.get(country.id));
      expect(Object.values(profile).every(x => Number.isInteger(x) && x >= 20 && x <= 80)).toBe(true);
    }
    expect(advanced).toEqual(nextRandom(createRandom(42)).rng);
  });
});

describe('country situations', () => {
  it('includes territoryless active countries and checks participation separately', () => {
    const situations = buildSituations(world, stats);
    expect(situations.size).toBe(202);
    const country = world.countries.find(c => !ownedTerritories(world, c.id).length)!;
    expect(situations.has(country.id)).toBe(true);
    expect(canEvaluate(country)).toBe(true);
    expect(canEvaluate({ ...country, participation: 'eligible' })).toBe(true);
    expect(canEvaluate({ ...country, participation: 'ineligible' })).toBe(false);
    expect(canEvaluate({ ...country, status: 'extinct', participation: 'eligible' })).toBe(false);
  });

  it('joins by ID and uses separate positive active medians of 2.5 and 5 without carries', () => {
    const countries = structuredClone(world.countries.slice(0, 5));
    countries[1]!.participation = 'ineligible';
    countries[4]!.status = 'extinct';
    const values = [[2, 1], [3, 10], [0, 5], [null, null], [100, 100]] as const;
    const rows = values.map(([economyMilli, militaryMilli], i) => ({
      ...stats[i]!, economyMilli, militaryMilli,
      initialEconomyMilli: economyMilli === null ? null : stats[i]!.initialEconomyMilli,
      initialMilitaryMilli: militaryMilli === null ? null : stats[i]!.initialMilitaryMilli,
      economyCarry: economyMilli === null ? null : 400_000_000_000_000,
      militaryCarry: militaryMilli === null ? null : -400_000_000_000_000,
    })).reverse();
    const before = structuredClone({ countries, rows });
    const situations = buildSituations({ ...world, countries }, rows);
    expect(situations.get('c-1')).toEqual({
      populationMilli: stats[0]!.populationMilli, economyMilli: 2, militaryMilli: 1,
      stability: 70, warFatigue: 0, e: 44, m: 17,
    });
    expect(situations.get('c-2')).toMatchObject({ e: 55, m: 67 });
    expect(situations.get('c-3')).toMatchObject({ e: 0, m: 50 });
    expect(situations.get('c-4')).toMatchObject({ e: null, m: null });
    expect(situations.has('c-5')).toBe(false);
    expect({ countries, rows }).toEqual(before);
  });

  it('distinguishes unknown, actual zero and a small positive quantity rounded to zero', () => {
    const countries = world.countries.slice(0, 3);
    const rows = stats.slice(0, 3).map((row, i) => ({
      ...row, economyMilli: i ? 1000 : 1, militaryMilli: i ? null : 0,
      initialMilitaryMilli: i ? null : 0, militaryCarry: i ? null : 0,
    }));
    const situations = buildSituations({ ...world, countries }, rows);
    expect(situations.get('c-1')).toMatchObject({ economyMilli: 1, e: 0, militaryMilli: 0, m: 0 });
    expect(situations.get('c-2')).toMatchObject({ e: 50, militaryMilli: null, m: null });
    expect(relativeStrength(1, null)).toBeNull();
  });

  it('rounds exact halves up and stays below the threshold even near the economy limit', () => {
    const n = 9_000_000_000_000;
    expect(relativeStrength(99 * n, 101 * n)).toBe(50);
    expect(relativeStrength(99 * n - 1, 101 * n - 1)).toBe(49);
  });

  it('rejects missing, duplicate and unknown IDs', () => {
    const others = stats.slice(1);
    expect(() => buildSituations(world, others)).toThrow();
    expect(() => buildSituations(world, [others[0]!, ...others])).toThrow();
    expect(() => buildSituations(world, [{ ...stats[0]!, countryId: 'c-999' }, ...others])).toThrow();
    const countries = [world.countries[1]!, ...world.countries.slice(1)];
    expect(() => buildSituations({ ...world, countries }, stats)).toThrow();
  });
});
