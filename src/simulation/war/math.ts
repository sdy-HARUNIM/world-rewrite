import type { CountryStats } from '../stats';
import type { AccessType } from './types';

export function halfUp(n: bigint, d: bigint) {
  if (n < 0n || d <= 0n) throw new RangeError('Invalid ratio');
  return (2n * n + d) / (2n * d);
}

function strength(s: CountryStats) {
  if (s.militaryMilli === null || s.militaryMilli <= 0) throw new RangeError('Missing combat strength');
  return BigInt(s.militaryMilli) * BigInt(100 + s.stability) * BigInt(200 - s.warFatigue);
}

// Both decisions use the same ratio, with different precision before rounding.
export function powerShare(a: CountryStats, b: CountryStats, type: AccessType, scale: 10000n | 1000000n) {
  const attack = strength(a);
  const defense = type === 'land' ? 120n : 150n;
  return Number(halfUp(scale * attack, 100n * attack + defense * strength(b)));
}
