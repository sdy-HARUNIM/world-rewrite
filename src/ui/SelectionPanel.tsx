import type { Country, CountryId, Territory, WorldState } from '../world/schema';
import { displayedCountry, type Selection } from '../map/selection';
import { CountryAIDetails } from './CountryAI';
import { CountryStatsDetails } from './CountryStats';
import { CountryWarDetails } from './CountryWar';
import { FlagImage, flagAsset } from './FlagImage';

export type PanelMode = 'open' | 'collapsed' | 'closed';
const status = { assigned: '확정', unresolved: '미확정', disputed: '분쟁', mixed: '혼합', special: '특수 지역' };
const relations = { overseas: '해외 영토', 'integrated-overseas': '해외 통합지역', autonomy: '자치',
  'crown-dependency': '왕실속령', 'kingdom-country': '왕국 구성국', 'free-association': '자유연합' };

function TerritoryDetails({ t, countries }: { t: Territory; countries: Country[] }) {
  const name = (id: CountryId | null) => countries.find(c => c.id === id)?.currentName;
  const missing = t.protection ? '국가 미설정 · 조약 적용' : '단일 국가 미확정';
  const rel = t.constitution;
  const rows = [
    ['영토 유형', t.territoryType], ['법적 소유국', name(t.ownerId) ?? missing],
    ['실질 지배국', name(t.controllerId) ?? missing], ['전체 구획 주장국', t.claimantIds.map(name).join(', ') || '기록 없음'],
    ['지도 표시 국가', name(displayedCountry(t)) ?? '중립 표시'],
    ['표시 기준', { owner: '현재 소유국', representative: '표시용 대표 국가', neutral: '중립색' }[t.displayPolicy]],
    ['소유권 상태', status[t.ownershipStatus]], ['지배권 상태', status[t.controlStatus]],
    ['헌정 관계', rel ? [relations[rel.kind], name(rel.relatedCountryId), rel.localAdministration].filter(Boolean).join(' · ') : '기록 없음'],
    ['보호 상태', t.protection === 'antarctic-treaty' ? '남극조약 적용' : '별도 보호 기록 없음'],
  ];
  return <section className="territory-details"><h3>{t.name}</h3><dl>{rows.map(([key, value]) =>
    <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>{t.note && <p className="note">{t.note}</p>}</section>;
}

interface Props { world: WorldState; selection: Selection; mode: PanelMode; setMode: (m: PanelMode) => void; clear: () => void }
export function SelectionPanel({ world, selection, mode, setMode, clear }: Props) {
  const country = world.countries.find(c => c.id === selection.selectedCountryId);
  const territory = world.territories.find(t => t.id === selection.selectedTerritoryId);
  if ((!country && !territory) || mode === 'closed') return null;
  return <aside className="details" aria-label="선택 정보">
    <div className="details-bar"><h2>{country?.currentName ?? territory?.name}</h2>
      <button type="button" aria-expanded={mode === 'open'} onClick={() => setMode(mode === 'open' ? 'collapsed' : 'open')}>
        {mode === 'open' ? '접기' : '펼치기'}</button>
      <button type="button" onClick={() => setMode('closed')}>닫기</button></div>
    {mode === 'open' && <div className="details-scroll" key={country?.id + '/' + territory?.id}>
      {country && <section className="country-overview"><FlagImage country={country} />
        <div><strong>{country.baseName}</strong><div>{country.politicalClass}</div>
        <small><i style={{ background: country.color }} /> 기본 지도색 {country.color}</small></div>
        {flagAsset(country) === 'fp-af' && <small>국기는 UN 대표용 도안입니다.</small>}</section>}
      {country && <CountryStatsDetails id={country.id} />}
      {country && <CountryAIDetails country={country} />}
      {country && <CountryWarDetails country={country} world={world} />}
      {territory && <TerritoryDetails t={territory} countries={world.countries} />}
      <button type="button" className="clear-selection" onClick={clear}>선택 해제</button>
    </div>}
  </aside>;
}
