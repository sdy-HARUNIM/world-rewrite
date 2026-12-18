import { createContext, useContext } from 'react';
import { canEvaluate } from '../simulation/ai/analysis';
import type { CountryMind } from '../simulation/ai/weekly';
import type { Country } from '../world/schema';

const goalNames = { survival: '생존', development: '발전', defense: '방어', expansion: '확장' };
const actionNames = { hold: '현상 유지', develop: '발전 추진', prepareDefense: '방어 준비',
  stabilize: '안정화', exploreExpansion: '확장 가능성 탐색' };

interface AIView {
  readonly records: readonly CountryMind[];
  readonly nextTick: number | null;
  readonly diagnostics: boolean;
}
export const AIContext = createContext<AIView | null>(null);
export const TickContext = createContext(0);

// Only the countdown subscribes to daily ticks. The selected record changes weekly.
function Countdown({ next }: { next: number }) {
  const tick = useContext(TickContext);
  return <>{next - tick}일 후</>;
}

function intentLabel({ intent, lastEvaluationTick, lastDecision, nextActionTick }: CountryMind) {
  if (intent) return actionNames[intent.action];
  if (lastEvaluationTick !== null && lastEvaluationTick < nextActionTick) return '신규 선택 보류';
  if (lastDecision?.action === 'hold') return '활성 의도 없음 · 현상 유지';
  return '활성 의도 없음';
}

export function CountryAIDetails({ country }: { country: Country }) {
  const view = useContext(AIContext);
  const record = view?.records.find(row => row.countryId === country.id);
  if (!record || !view) return null;
  const { profile, goal, lastDecision, lastEvaluationTick } = record;
  const eligible = canEvaluate(country);
  const status = !eligible ? '평가 제외' : lastEvaluationTick === null ? '평가 가능 · 아직 평가하지 않음' : '평가 가능';
  return <section className="country-ai" data-country={country.id}>
    <h3>국가 AI</h3>
    <dl>
      <div><dt>평가 상태</dt><dd>{status}</dd></div>
      <div><dt>현재 목표</dt><dd>{goal ? goalNames[goal] : '목표 없음'}</dd></div>
      <div><dt>행동 의도</dt><dd>{eligible ? intentLabel(record) : '활성 의도 없음'}</dd></div>
      <div><dt>다음 평가</dt><dd>{eligible && view.nextTick !== null
        ? <Countdown next={view.nextTick} /> : '예정 없음'}</dd></div>
      {view.diagnostics && !eligible && <div><dt>제외 사유</dt>
        <dd>{country.status === 'extinct' ? '멸망' : '참여 자격 없음'}</dd></div>}
      {view.diagnostics && lastDecision && <div><dt>최근 선택</dt>
        <dd>{actionNames[lastDecision.action]} · {lastDecision.score}점 · {lastDecision.createdTick}틱</dd></div>}
    </dl>
    <details>
      <summary>성향 상세</summary>
      <dl>
        <div><dt>공격 성향</dt><dd>{profile.aggression} / 100</dd></div>
        <div><dt>위험 감수</dt><dd>{profile.riskTolerance} / 100</dd></div>
        <div><dt>발전 선호</dt><dd>{profile.developmentPreference} / 100</dd></div>
      </dl>
    </details>
    <p className="note">행동 의도는 계획입니다. 의도만으로는 능력치나 영토를 바꾸거나 전쟁을 일으키지 않습니다.</p>
  </section>;
}
