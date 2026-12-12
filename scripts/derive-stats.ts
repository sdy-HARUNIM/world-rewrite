// Offline conversion only. Supply decimal strings after rights and coverage
// checks. A null input means no reusable observation, including excluded data.
interface Inputs {
  population: string | null;
  nominalUsd: string | null;
  population2021: string | null;
  population2024: string | null;
  realGrowthPercent: readonly [string | null, string | null, string | null];
}

const scale = 10n ** 18n;
const ppt = 10n ** 12n;

function decimal(input: string | null, signed = false) {
  if (input === null) return null;
  if (typeof input !== 'string' || !/^-?\d{1,20}(?:\.\d{1,18})?$/.test(input) || (!signed && input.startsWith('-'))) {
    throw new Error('Invalid decimal statistic');
  }
  const [whole, fraction = ''] = input.replace('-', '').split('.');
  return (input.startsWith('-') ? -1n : 1n) * BigInt(whole + fraction.padEnd(18, '0'));
}

function round(value: bigint, divisor: bigint) {
  const magnitude = value < 0n ? -value : value;
  return Number((value < 0n ? -1n : 1n) * ((magnitude + divisor / 2n) / divisor));
}

// Compare cubes of the half-way points to round the CAGR at 12 decimal
// places, without losing precision in a floating-point cube root.
function populationRate(before: bigint, after: bigint) {
  let low = -20_000_000_000n;
  let high = 30_000_000_000n;
  const target = after * (2n * ppt) ** 3n;
  while (low < high) {
    const mid = low + (high - low) / 2n;
    const threshold = before * (2n * (ppt + mid) + 1n) ** 3n;
    if (target > threshold || (target === threshold && mid >= 0n)) low = mid + 1n;
    else high = mid;
  }
  return Number(low);
}

export function deriveStats(input: Inputs) {
  const p = decimal(input.population);
  const usd = decimal(input.nominalUsd);
  if ((p !== null && p > 100_000_000_000n * scale) || (usd !== null && usd > 10n ** 18n * scale)) {
    throw new RangeError('Statistic outside supported range');
  }
  const before = decimal(input.population2021);
  const after = decimal(input.population2024);
  const populationTrend = before !== null && before > 0n && after !== null;
  const growth = input.realGrowthPercent.map(value => decimal(value, true));
  if (growth.length !== 3) throw new Error('Expected 2022–24 growth observations');
  const economyTrend = growth.every(value => value !== null);
  let economyRatePpt = 20_000_000_000;
  if (economyTrend) {
    const median = growth.sort((a, b) => a < b ? -1 : a > b ? 1 : 0)[1]!;
    const numerator = 2n * scale + median;
    economyRatePpt = numerator <= -4n * scale ? -20_000_000_000 :
      numerator >= 8n * scale ? 40_000_000_000 : round(numerator * ppt, 200n * scale);
  }
  // M in milli = min(USD / 50,000, population). Round only the final result.
  const cap = p === null ? null : p * 50_000n;
  return {
    populationMilli: p === null ? null : round(p * 1000n, scale),
    economyMilli: usd === null ? null : round(usd, 1000n * scale),
    militaryMilli: usd === null || cap === null ? null : round(usd < cap ? usd : cap, 50_000n * scale),
    populationRatePpt: populationTrend ? populationRate(before, after) : 0,
    economyRatePpt, populationTrend, economyTrend,
  };
}
