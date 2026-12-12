// Node 24. The argument is the verified, privately extracted review folder.
// Pin both inputs so a later revision requires a new redistribution review.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deriveStats } from './derive-stats.ts';

const dataVersion = 'dev008-stat-review-2026-12-12-r2';
const input = process.argv[2];
if (!input) throw new Error('Expected a private review folder');
function load(name, digest) {
  const bytes = readFileSync(join(input, name));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, name);
  const data = JSON.parse(bytes);
  assert.equal(data.dataVersion, dataVersion);
  assert.equal(data.baselineMainSha, 'c6daf66782712f9d315c7ca05855dd61079d2f47');
  const rows = new Map(data.countries.map(row => [row.countryId, row]));
  assert.equal(rows.size, 202);
  assert.equal(data.countries.length, rows.size);
  return rows;
}

const candidates = load('initial.json', 'b355dcc2cefebd8b1439166e47f7f68585a7610c6dc4aea8b4ef3d24e8fb7a3e');
const evidence = load('sources.json', 'a2296fc03db80e3d7d80000e273e76c962dcda2370799cbbe890f0ad902f098c');
const countries = JSON.parse(readFileSync(new URL('../src/data/world/countries.json', import.meta.url), 'utf8'));
assert.equal(countries.length, 202);
assert.equal(new Set(countries.map(c => c.id)).size, 202);

// Only these indicator/snapshot combinations were reviewed. UNdata confirms
// the rounded AMA inputs. Do not substitute the more precise live USD figures.
const approved = {
  population2021: ['wdi_pop', 'wpp_est'],
  population2024: ['wdi_pop', 'wpp_proj'],
  gdp: ['wdi_gdp', 'un_ama', 'un_prk', 'dgbas'],
  growth: ['wdi_growth', 'dgbas'],
};
function cleared(row, metric) {
  return approved[metric].includes(row.sourceId) ? row : null;
}
function observation(row) {
  return row && { source: row.sourceId, code: row.providerCode, year: row.year };
}
function persons(row) {
  if (!row) return null;
  if (row.rawUnit !== 'thousand persons') return row.raw;
  const [whole, decimals = ''] = row.raw.split('.');
  assert.ok(decimals.length <= 3);
  return whole + decimals.padEnd(3, '0');
}

const output = countries.map(({ id: countryId, sourceRef }) => {
  const candidate = candidates.get(countryId);
  const record = evidence.get(countryId);
  assert.equal(candidate?.sourceRef, sourceRef);
  assert.equal(record?.sourceRef, sourceRef);
  const obs = record.observations;
  const p = cleared(obs.population2024, 'population2024');
  const old = cleared(obs.population2021, 'population2021');
  const gdp = cleared(obs.gdp, 'gdp');
  const real = obs.realGdpGrowth2022To2024.map(row => cleared(row, 'growth'));
  if (p) assert.equal(p.year, 2024);
  if (old) assert.equal(old.year, 2021);
  const comparable = p && old && p.providerCode === old.providerCode;
  if (p?.sourceId === 'wdi_pop') assert.equal(p.providerCode, record.wdiEconomyCode);
  if (gdp?.sourceId === 'wdi_gdp') assert.equal(gdp.providerCode, record.wdiEconomyCode);
  if (gdp?.rawUnit === 'million USD') assert.match(gdp.raw, /^\d+$/);
  const metrics = deriveStats({
    population: persons(p), population2024: persons(p), population2021: comparable ? persons(old) : null,
    nominalUsd: gdp?.rawUnit === 'million USD' ? gdp.raw + '000000' : gdp?.raw ?? null,
    realGrowthPercent: real.map((row, i) => {
      if (!row) return null;
      assert.equal(row.year, 2022 + i);
      assert.equal(row.providerCode, row.sourceId === 'wdi_growth' ? record.wdiEconomyCode : sourceRef);
      return row.raw;
    }),
  });
  const { populationTrend, economyTrend, ...values } = metrics;
  for (const field of ['populationMilli', 'economyMilli', 'militaryMilli']) {
    assert.equal(values[field], candidate[field], countryId + ' ' + field);
  }
  assert.equal(values.populationRatePpt, Math.round(candidate.populationGrowthRate * 1e12), countryId + ' P rate');
  assert.equal(values.economyRatePpt, Math.round(candidate.economicGrowthRate * 1e12), countryId + ' E rate');
  assert.equal(populationTrend, candidate.populationGrowthBasis !== 'game_default');
  assert.equal(economyTrend, candidate.economicGrowthBasis !== 'game_default');
  assert.equal(candidate.stability, 70);
  assert.equal(candidate.warExhaustion, 0);
  return {
    countryId, sourceRef, ...values,
    population: observation(p), economy: observation(gdp),
    populationTrend: populationTrend ? old.sourceId : null,
    economyTrend: economyTrend ? real[0].sourceId : null,
    ...(record.flags.includes('military_model_review_no_adjustment') ? { modelCaution: true } : {}),
  };
});
const rows = output.map(row => JSON.stringify(row)).join(',\n');
writeFileSync(new URL('../src/data/stats/initial.json', import.meta.url),
  '{"dataVersion":"' + dataVersion + '","countries":[\n' + rows + '\n]}\n');
console.log('Verified IDs, baseline values and rates:', output.length);
