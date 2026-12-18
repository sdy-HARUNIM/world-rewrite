import { useContext } from 'react';
import { WarContext } from '../app/WarContext';
import type { StopReason, WarRecord } from '../simulation/war/types';
import type { Country, CountryId, TerritoryId, WorldState } from '../world/schema';
import { TickContext } from './CountryAI';

const reasons: Record<StopReason, string> = {
  eligibility_lost: '참전 자격 상실',
  no_owned_base: '자국 내 거점 상실',
  military_depleted: '군사력 소진',
  stability_limit: '안정도 하한 도달',
  fatigue_limit: '전쟁 피로도 한계 도달',
  no_access: '접근 가능한 구획 없음',
  stalemate: '112일간 점령·재탈환 없음',
  duration_limit: '최대 기간 182일 도달',
};

function ElapsedDays({ start }: { start: number }) {
  return <>{useContext(TickContext) - start}일</>;
}

function WarDetails({ war, country, world }: { war: WarRecord; country: Country; world: WorldState }) {
  const attacking = country.id === war.attackerId;
  const opponent = attacking ? war.defenderId : war.attackerId;
  const wins = attacking ? war.attackerWins : war.defenderWins;
  const name = (id: CountryId) => world.countries.find(c => c.id === id)!.currentName;
  const area = (id: TerritoryId) => world.territories.find(t => t.id === id)!.name;
  return <>
    <dl>
      <div><dt>참전 상태</dt><dd>{war.status === 'active' ? '전투 중' : '평화 처리 대기'}</dd></div>
      <div><dt>상대국</dt><dd>{name(opponent)}</dd></div>
      <div><dt>전쟁 기간</dt><dd>{war.startedDate}부터 {war.awaitingSinceTick === null
        ? <ElapsedDays start={war.startedTick} /> : war.awaitingSinceTick - war.startedTick + '일'}</dd></div>
      <div><dt>전투 기록</dt><dd>{war.battleCount}전 · {wins}승 {war.battleCount - wins}패</dd></div>
      <div><dt>전투 진척</dt><dd>{war.fronts.length ? war.fronts.map(f =>
        <div key={f.actorId}>{name(f.actorId)} → {area(f.targetId)} · {f.progress} / 100</div>) : '없음'}</dd></div>
      <div><dt>점령 구획</dt><dd>{war.occupations.length ? war.occupations.map(o =>
        <div key={o.territoryId}>{area(o.territoryId)} · {name(o.controllerId)} 점령</div>) : '없음'}</dd></div>
      {war.stopReason && <div><dt>중단 사유</dt><dd>{reasons[war.stopReason]}</dd></div>}
    </dl>
    {war.occupations.length > 0 && <p className="note">지도 바탕색은 소유국, 빗금은 점령국을 나타냅니다.</p>}
    {war.status === 'awaitingPeace' && <p className="note">전투가 중단됐습니다. 평화 협정과 승패는 아직 확정되지 않았습니다.</p>}
  </>;
}

export function CountryWarDetails({ country, world }: { country: Country; world: WorldState }) {
  const state = useContext(WarContext);
  if (state?.mode !== 'enabled') return null;
  const war = state.wars.find(w => w.attackerId === country.id || w.defenderId === country.id);
  return <section className="country-war" data-country={country.id} data-status={war?.status ?? 'none'} data-war={war?.id}>
    <h3>전쟁</h3>
    {war ? <WarDetails war={war} country={country} world={world} /> :
      <dl>
        <div><dt>참전 상태</dt><dd>참전 중인 전쟁 없음</dd></div>
        <div><dt>참여 설정</dt><dd>{{ eligible: '허용', undecided: '미정', ineligible: '제외' }[country.participation]}</dd></div>
      </dl>}
  </section>;
}
