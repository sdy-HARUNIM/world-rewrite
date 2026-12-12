import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { createSimulation } from '../simulation/state';
import { StatsContext, CountryStatsDetails } from './CountryStats';

it('S31 · shows only the selected national values, separating milli, zero and missing data', () => {
  const { countryStats } = createSimulation(42);
  const first = { ...countryStats[0]!, populationMilli: 12345678, economyMilli: 12345, militaryMilli: 0 };
  const second = { ...countryStats[1]!, populationMilli: null, economyMilli: null, militaryMilli: null };
  const render = (id: typeof first.countryId) => renderToStaticMarkup(
    <StatsContext value={[second, first]}><CountryStatsDetails id={id} /></StatsContext>);
  const html = render(first.countryId);
  expect(html).toContain('국가 전체 능력치');
  expect(html).toContain('12,346명');
  expect(html).toContain('12.345점');
  expect(html).toContain('게임용 추정');
  expect(html).toContain('>0점<');
  expect(render(second.countryId)).toContain('>미확정<');
  expect(render(second.countryId)).not.toContain('12,346명');
  expect(render('c-9999')).toBe('');
});

it.each([
  [12345499, '12,345명'],
  [12345500, '12,346명'],
  [1000, '1명'],
  [0, '0명'],
  [null, '미확정'],
] as const)('formats populationMilli %s without changing the record', (populationMilli, expected) => {
  const stats = { ...createSimulation(42).countryStats[0]!, populationMilli,
    populationCarry: populationMilli === null ? null : 123 };
  const before = { ...stats };
  const html = renderToStaticMarkup(
    <StatsContext value={[stats]}><CountryStatsDetails id={stats.countryId} /></StatsContext>);
  expect(html).toContain(`<dt>인구</dt><dd>${expected}</dd>`);
  expect(stats).toEqual(before);
});
