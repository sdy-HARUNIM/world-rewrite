import type { Country, CountryId, WorldState } from '../../world/schema';
import { createRandom, nextRandom } from '../random';
import { checkRoster, type CountryStats } from '../stats';

export interface Profile {
  readonly aggression: number;
  readonly riskTolerance: number;
  readonly developmentPreference: number;
}

export interface Situation {
  readonly populationMilli: number | null;
  readonly economyMilli: number | null;
  readonly militaryMilli: number | null;
  readonly stability: number;
  readonly warFatigue: number;
  readonly e: number | null;
  readonly m: number | null;
}

const utf8 = new TextEncoder();

export function profileSeed(initialSeed: number, countryId: CountryId): number {
  const key = `ai-profile-v1|${initialSeed}|${countryId}`;
  let hash = 2166136261;
  for (const byte of utf8.encode(key)) hash = Math.imul(hash ^ byte, 16777619) >>> 0;
  return hash;
}

export function createProfile(initialSeed: number, countryId: CountryId): Profile {
  const a = nextRandom(createRandom(profileSeed(initialSeed, countryId)));
  const r = nextRandom(a.rng);
  const d = nextRandom(r.rng);
  return Object.freeze({
    aggression: 20 + Math.floor(61 * a.value),
    riskTolerance: 20 + Math.floor(61 * r.value),
    developmentPreference: 20 + Math.floor(61 * d.value),
  });
}

export function canEvaluate(country: Country): boolean {
  return country.status === 'active' &&
    (country.participation === 'undecided' || country.participation === 'eligible');
}

function positiveMedian(rows: readonly CountryStats[], key: 'economyMilli' | 'militaryMilli') {
  const values = rows.map(row => row[key]).filter((x): x is number => x !== null && x > 0);
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid]! : (values[mid - 1]! + values[mid]!) / 2;
}

export function relativeStrength(value: number | null, median: number | null): number | null {
  if (value === null || value === 0) return value;
  if (median === null) return null;
  // Doubling preserves half-milli medians. The product by 100 can exceed safe integers.
  const x = BigInt(2 * value);
  const denominator = x + BigInt(2 * median);
  return Number((100n * x + denominator / 2n) / denominator);
}

export function buildSituations(world: WorldState, stats: readonly CountryStats[]): Map<CountryId, Situation> {
  const countries = checkRoster(stats, world);
  // Ineligible active countries still contribute to both reference populations.
  const active = stats.filter(row => countries.get(row.countryId)!.status === 'active');
  const economyMedian = positiveMedian(active, 'economyMilli');
  const militaryMedian = positiveMedian(active, 'militaryMilli');
  const situations = new Map<CountryId, Situation>();
  for (const { countryId, populationMilli, economyMilli, militaryMilli, stability, warFatigue } of active) {
    situations.set(countryId, {
      populationMilli, economyMilli, militaryMilli, stability, warFatigue,
      e: relativeStrength(economyMilli, economyMedian),
      m: relativeStrength(militaryMilli, militaryMedian),
    });
  }
  return situations;
}
