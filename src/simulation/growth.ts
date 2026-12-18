import { elapsedDays } from './calendar';
import { carryScale, checkRoster, limits, rateScale, validateValues, type CountryStats, type StatsMode } from './stats';
import type { SimulationState } from './state';

// BigInt is confined to arithmetic. Saves use safe integers for both components.
const unit = BigInt(carryScale);
const year = 12n * BigInt(rateScale);

export function split(value: bigint, limit: number) {
  const bounded = value < 0n ? 0n : value > BigInt(limit) * unit ? BigInt(limit) * unit : value;
  const milli = (bounded + unit / 2n) / unit;
  return { milli: Number(milli), carry: Number(bounded - milli * unit), exact: bounded };
}

function rounded(numerator: bigint, denominator: bigint) {
  const magnitude = numerator < 0n ? -numerator : numerator;
  const result = (magnitude + denominator / 2n) / denominator;
  return numerator < 0n ? -result : result;
}

function grow(current: number | null, carry: number | null, initial: number | null,
  rate: number, factor: 'population' | 'economy', days: bigint, month: bigint) {
  if (current === null || initial === null || carry === null) return null;
  const x = BigInt(current) * unit + BigInt(carry);
  if (!initial || !rate || !x) return split(x, limits[factor]);
  const base = BigInt(initial) * unit;
  // Double both terms for the half-integer bounds, avoiding early rounding.
  const distance = rate < 0 ? 2n * x - base : factor === 'population' ? 3n * base - 2n * x : 4n * base - x;
  const range = rate > 0 && factor === 'economy' ? 3n * base : base;
  const damped = distance < 0n ? 0n : distance > range ? range : distance;
  const delta = rounded(x * BigInt(rate) * damped * days, year * range * month);
  return split(x + delta, limits[factor]);
}

function growCountry(s: CountryStats, days: bigint, month: bigint, mode: StatsMode): CountryStats {
  const p = grow(s.populationMilli, s.populationCarry, s.initialPopulationMilli, s.populationRatePpt, 'population', days, month);
  const e = grow(s.economyMilli, s.economyCarry, s.initialEconomyMilli, s.economyRatePpt, 'economy', days, month);
  let military = null;
  if (p && e && s.militaryMilli !== null && s.militaryCarry !== null) {
    const m = BigInt(s.militaryMilli) * unit + BigInt(s.militaryCarry);
    // Target in thousandths of the working unit, using this month's updated P and E.
    const target = e.exact * 20n < p.exact ? e.exact * 20n : p.exact;
    military = split(m + rounded((target - 1000n * m) * days, 50_000n * month), limits.military);
  }
  const next = {
    ...s, populationMilli: p?.milli ?? null, populationCarry: p?.carry ?? null,
    economyMilli: e?.milli ?? null, economyCarry: e?.carry ?? null,
    militaryMilli: military?.milli ?? null, militaryCarry: military?.carry ?? null,
  };
  validateValues(next, mode);
  return Object.freeze(next);
}

// Called only on crossing a month boundary, so the previous day is the month length.
export function growMonth(state: SimulationState) {
  const { countryStats, world, currentDate, startDate } = state;
  const countries = checkRoster(countryStats, world);
  const month = BigInt(currentDate.slice(-2));
  const prefix = currentDate.slice(0, 7);
  const periods = new Map<string, bigint>();
  return Object.freeze(countryStats.map(s => {
    validateValues(s, state.war.mode);
    const from = s.growthStartDate;
    let days = periods.get(from);
    if (days === undefined) {
      if (elapsedDays(startDate, from) < 0 || from > currentDate) throw new RangeError('Invalid growth start');
      days = from.slice(0, 7) === prefix ? month - BigInt(from.slice(-2)) + 1n : month;
      periods.set(from, days);
    }
    if (countries.get(s.countryId)!.status === 'extinct') return s;
    return growCountry(s, days, month, state.war.mode);
  }));
}
