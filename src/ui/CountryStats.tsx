import { createContext, useContext } from 'react';
import { statSource, type CountryStats } from '../simulation/stats';
import { providers, scopeNotes, type Observation } from '../data/stats/initial';
import type { CountryId } from '../world/schema';

export const StatsContext = createContext<readonly CountryStats[]>([]);
const format = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 3 });

function formatPopulation(populationMilli: number | null) {
  return populationMilli === null ? '미확정' : format.format(Math.round(populationMilli / 1000)) + '명';
}

function formatPoints(milli: number | null) {
  return milli === null ? '미확정' : format.format(milli / 1000) + '점';
}

function Source({ label, source }: { label: string; source?: Observation | null }) {
  if (!source) return null;
  const provider = providers[source.source];
  return <div>{label} · {source.year}년 {provider.kind} · <a href={provider.url}
    target="_blank" rel="noreferrer">{provider.label}</a></div>;
}

export function CountryStatsDetails({ id }: { id: CountryId }) {
  const stats = useContext(StatsContext).find(row => row.countryId === id);
  if (!stats) return null;
  const source = statSource(id, stats.sourceRef);
  const scope = source && scopeNotes[source.sourceRef];
  return <section className="country-stats" data-country={id}>
    <h3>국가 전체 능력치</h3>
    <dl>
      <div><dt>인구</dt><dd>{formatPopulation(stats.populationMilli)}</dd></div>
      <div><dt>경제력</dt><dd>{formatPoints(stats.economyMilli)}</dd></div>
      <div><dt>군사력 <small>게임용 추정</small></dt><dd>{formatPoints(stats.militaryMilli)}</dd></div>
      <div><dt>안정도</dt><dd>{stats.stability} / 100</dd></div>
      <div><dt>전쟁 피로도</dt><dd>{stats.warFatigue} / 100</dd></div>
    </dl>
    <div className="note">
      <Source label="인구" source={source?.population} />
      <Source label="명목 GDP" source={source?.economy} />
      {!source?.population && !source?.economy && <div>통계 기준 연도 및 출처 미확정</div>}
      {scope && <p>{scope}</p>}
      <a href="https://github.com/sdy-HARUNIM/world-rewrite/blob/main/src/data/stats/SOURCE.md"
        target="_blank" rel="noreferrer">통계 출처 및 이용 조건</a>
    </div>
  </section>;
}
