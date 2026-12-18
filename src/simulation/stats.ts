import { dataVersion, initialStats, type StatSeed } from '../data/stats/initial';
import type { Country, CountryId, WorldState } from '../world/schema';
import { elapsedDays } from './calendar';

export const limits = {
  population: 100_000_000_000_000,
  economy: 1_000_000_000_000_000,
  military: 10_000_000_000_000,
} as const;

// Rates are signed parts per trillion. Carries are signed fractions of a milli.
export const rateScale = 1_000_000_000_000;
export const carryScale = 1_000_000_000_000_000;
type Milli = number | null;

export interface CountryStats {
  readonly countryId: CountryId;
  readonly sourceRef: string | null;
  readonly dataVersion: string | null;
  readonly growthStartDate: string;
  readonly initialPopulationMilli: Milli;
  readonly initialEconomyMilli: Milli;
  readonly initialMilitaryMilli: Milli;
  readonly populationRatePpt: number;
  readonly economyRatePpt: number;
  readonly populationMilli: Milli;
  readonly economyMilli: Milli;
  readonly militaryMilli: Milli;
  readonly populationCarry: Milli;
  readonly economyCarry: Milli;
  readonly militaryCarry: Milli;
  readonly stability: number;
  readonly warFatigue: number;
}

const seeds = new Map<CountryId, StatSeed>();
for (const seed of initialStats) {
  if (seeds.has(seed.countryId)) throw new Error('Duplicate statistic seed ' + seed.countryId);
  seeds.set(seed.countryId, seed);
}

export function statSource(id: CountryId, ref: string | null) {
  const row = seeds.get(id);
  return row && row.sourceRef === ref ? row : undefined;
}

function baseline(country: Country, growthStartDate: string) {
  const seed = statSource(country.id, country.sourceRef);
  return {
    countryId: country.id, growthStartDate,
    sourceRef: seed?.sourceRef ?? null,
    dataVersion: seed ? dataVersion : null,
    initialPopulationMilli: seed?.populationMilli ?? null,
    initialEconomyMilli: seed?.economyMilli ?? null,
    initialMilitaryMilli: seed?.militaryMilli ?? null,
    populationRatePpt: seed?.populationRatePpt ?? 0,
    economyRatePpt: seed?.economyRatePpt ?? 20_000_000_000,
  };
}

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

function validQuantity(initial: Milli, current: Milli, carry: Milli, max: number) {
  if (initial === null) return current === null && carry === null;
  return integer(initial, 0, max) && integer(current, 0, max) &&
    integer(carry, -carryScale / 2, carryScale / 2 - 1) &&
    (current > 0 || carry >= 0) && (current < max || carry <= 0);
}

export type StatsMode = 'legacy' | 'disabled' | 'enabled';

export function validateValues(s: CountryStats, mode: StatsMode = 'legacy') {
  if (!validQuantity(s.initialPopulationMilli, s.populationMilli, s.populationCarry, limits.population) ||
      !validQuantity(s.initialEconomyMilli, s.economyMilli, s.economyCarry, limits.economy) ||
      !validQuantity(s.initialMilitaryMilli, s.militaryMilli, s.militaryCarry, limits.military) ||
      (s.initialPopulationMilli === 0 && (s.populationMilli !== 0 || s.populationCarry !== 0)) ||
      (s.initialEconomyMilli === 0 && (s.economyMilli !== 0 || s.economyCarry !== 0)) ||
      (s.militaryMilli !== null && (s.populationMilli === null || s.economyMilli === null)) ||
      !integer(s.populationRatePpt, -20_000_000_000, 30_000_000_000) ||
      !integer(s.economyRatePpt, -20_000_000_000, 40_000_000_000) ||
      !integer(s.stability, 0, 100) || !integer(s.warFatigue, 0, 100) ||
      (mode !== 'enabled' && (s.stability !== 70 || s.warFatigue !== 0))) {
    throw new RangeError('Invalid country statistics for ' + s.countryId);
  }
}

function initialRecord(country: Country, date: string): CountryStats {
  const base = baseline(country, date);
  const { initialPopulationMilli: populationMilli, initialEconomyMilli: economyMilli,
    initialMilitaryMilli: militaryMilli } = base;
  const stats = {
    ...base, populationMilli, economyMilli, militaryMilli,
    populationCarry: populationMilli === null ? null : 0,
    economyCarry: economyMilli === null ? null : 0,
    militaryCarry: militaryMilli === null ? null : 0,
    stability: 70, warFatigue: 0,
  };
  validateValues(stats);
  return Object.freeze(stats);
}

export function createCountryStats(world: WorldState, date: string) {
  return Object.freeze(world.countries.map(country => initialRecord(country, date)));
}

// Check membership independently of the order in either array. The save decoder
// also checks field names and the immutable baseline against the matching source.
export function checkRoster(rows: readonly CountryStats[], world: WorldState) {
  if (!Array.isArray(rows) || rows.length !== world.countries.length) throw new Error('Missing country statistics');
  const countries = new Map(world.countries.map(c => [c.id, c]));
  const seen = new Set<CountryId>();
  for (const row of rows) {
    if (!row || !countries.has(row.countryId) || seen.has(row.countryId)) {
      throw new Error('Unknown or duplicate statistics ID');
    }
    const country = countries.get(row.countryId)!;
    const source = statSource(country.id, country.sourceRef);
    if (row.sourceRef !== (source?.sourceRef ?? null) || row.dataVersion !== (source ? dataVersion : null)) {
      throw new Error('Incompatible statistic source for ' + country.id);
    }
    seen.add(row.countryId);
  }
  return countries;
}

export function readCountryStats(input: unknown, world: WorldState, start: string, current: string,
  mode: StatsMode = 'legacy') {
  if (!Array.isArray(input)) throw new Error('Expected country statistics array');
  const rows: CountryStats[] = input;
  const countries = checkRoster(rows, world);
  return Object.freeze(rows.map(row => {
    const date = row.growthStartDate;
    if (elapsedDays(start, date) < 0 || date > current) throw new RangeError('Invalid statistics date');
    const country = countries.get(row.countryId)!;
    const expected = baseline(country, date);
    const keys = Object.keys(expected) as (keyof typeof expected)[];
    if (keys.some(key => row[key] !== expected[key])) throw new Error('Invalid statistic baseline for ' + country.id);
    validateValues(row, mode);
    const result: CountryStats = {
      ...expected, populationMilli: row.populationMilli, economyMilli: row.economyMilli, militaryMilli: row.militaryMilli,
      populationCarry: row.populationCarry, economyCarry: row.economyCarry, militaryCarry: row.militaryCarry,
      stability: row.stability, warFatigue: row.warFatigue,
    };
    if (Object.keys(row).length !== Object.keys(result).length ||
        !Object.keys(result).every(key => Object.hasOwn(row, key))) throw new Error('Invalid statistic fields');
    return Object.freeze(result);
  }));
}
