import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { countryOnly, selectTerritory, type Selection } from '../map/selection';
import { createMind, type CountryMind } from '../simulation/ai/weekly';
import { advanceTicks } from '../simulation/engine';
import { createSimulation, serializeSimulation } from '../simulation/state';
import { createCountryStats } from '../simulation/stats';
import { createInitialWorld } from '../world/state';
import { AIContext, CountryAIDetails, TickContext } from './CountryAI';
import { StatsContext } from './CountryStats';
import { SelectionPanel } from './SelectionPanel';

const country = createInitialWorld().countries[0]!;
const mind = createMind(country.id, 42, 0);
const decision = { action: 'exploreExpansion', goalAtDecision: 'expansion', createdTick: 7,
  score: 83, reasonCodes: ['sole-candidate', 'goal-match'], targetCountryId: null } as const;
const active: CountryMind = {
  ...mind, goal: 'expansion', goalSinceTick: 7, lastEvaluationTick: 7, lastDecision: decision,
  intent: { ...decision, expiresTick: 21 }, nextActionTick: 21,
  cooldownUntil: { ...mind.cooldownUntil, exploreExpansion: 35 },
};

function render(record: CountryMind, tick: number, nextTick: number | null, selected = country, diagnostics = false) {
  return renderToStaticMarkup(<AIContext value={{ records: [record], nextTick, diagnostics }}>
    <TickContext value={tick}><CountryAIDetails country={selected} /></TickContext>
  </AIContext>);
}

it('shows only the selected AI, its first evaluation and a collapsed profile', () => {
  const html = renderToStaticMarkup(<AIContext value={{ records: [mind], nextTick: 7, diagnostics: false }}>
    <CountryAIDetails country={country} />
    <CountryAIDetails country={{ ...country, id: 'c-2' }} />
  </AIContext>);
  expect(html).toContain('평가 가능 · 아직 평가하지 않음');
  expect(html).toContain('목표 없음');
  expect(html).toContain('활성 의도 없음');
  expect(html).toContain('>7일 후<');
  expect(render(mind, 6, 7)).toContain('>1일 후<');
  expect(render(createMind(country.id, 42, 450), 450, 455)).toContain('>5일 후<');
  expect(html).toContain('<details><summary>성향 상세</summary>');
  expect(html).toContain('79 / 100');
  expect(html).not.toContain('c-2');
});

it('distinguishes intents from outcomes and shows the decision score only in diagnostics', () => {
  const html = render(active, 7, 14);
  expect(html).toContain('>확장<');
  expect(html).toContain('확장 가능성 탐색');
  expect(html).toContain('>7일 후<');
  expect(html).toContain('능력치나 영토를 바꾸거나 전쟁을 일으키지 않습니다');
  expect(html).not.toContain('83점');
  expect(render(active, 9, 14, country, true)).toContain('확장 가능성 탐색 · 83점 · 7틱');
  expect(render(active, 10, null)).toContain('예정 없음');
});

it('renders a real weekly result by country ID without changing the simulation or RNG', () => {
  const { state } = advanceTicks(createSimulation(42), 8);
  const before = serializeSimulation(state);
  const selected = state.world.countries.find(row => row.sourceRef === 'USA')!;
  const html = renderToStaticMarkup(<AIContext value={{ records: state.ai.records, nextTick: 14, diagnostics: true }}>
    <TickContext value={state.tickCount}>
      <CountryAIDetails country={{ ...selected, currentName: '새 국호' }} />
    </TickContext>
  </AIContext>);
  expect(html).toContain('>확장<');
  expect(html).toContain('확장 가능성 탐색 · 92점 · 7틱');
  expect(html).toContain('>6일 후<');
  expect(serializeSimulation(state)).toBe(before);
});

it('distinguishes a delayed choice from a real hold and a retained intent', () => {
  const retained = { ...active, lastEvaluationTick: 14 };
  const waiting = { ...retained, intent: null };
  const holding: CountryMind = { ...waiting, lastEvaluationTick: 21, lastDecision: {
    ...decision, createdTick: 21, action: 'hold', score: 45, reasonCodes: ['sole-candidate', 'hold'],
  } };
  expect(render(retained, 14, 21)).toContain('확장 가능성 탐색');
  expect(render(waiting, 20, 21)).toContain('신규 선택 보류');
  expect(render(waiting, 20, 21)).not.toContain('현상 유지');
  expect(render(holding, 21, 28)).toContain('활성 의도 없음 · 현상 유지');
  expect(render(holding, 21, 28)).not.toContain('신규 선택 보류');
});

it('does not schedule excluded countries or misread their old cooldown as a pending choice', () => {
  const past = { ...active, goal: null, goalSinceTick: null, intent: null };
  for (const [selected, reason] of [
    [{ ...country, participation: 'ineligible' }, '참여 자격 없음'],
    [{ ...country, status: 'extinct' }, '멸망'],
  ] as const) {
    const html = render(past, 14, 21, selected);
    expect(html).toContain('평가 제외');
    expect(html).toContain('예정 없음');
    expect(html).not.toContain('일 후');
    expect(html).not.toContain('신규 선택 보류');
    expect(html).not.toContain(reason);
    expect(render(past, 14, 21, selected, true)).toContain(reason);
  }
});

it('renders AI for the selected ID alongside statistics and leaves neutral territory panels alone', () => {
  const world = createInitialWorld();
  const antarctica = world.territories.find(t => t.protection === 'antarctic-treaty')!;
  const render = (selection: Selection) => renderToStaticMarkup(
    <StatsContext value={createCountryStats(world, '2026-12-06')}>
      <AIContext value={{ records: [mind], nextTick: 7, diagnostics: false }}>
        <SelectionPanel world={world} selection={selection} mode="open" setMode={() => {}} clear={() => {}} />
      </AIContext>
    </StatsContext>);
  const html = render(countryOnly(country.id));
  expect(html).toContain('국가 전체 능력치');
  expect(html).toContain('국가 AI');
  const neutral = render(selectTerritory(antarctica));
  expect(neutral).toContain('남극조약 적용');
  expect(neutral).not.toContain('국가 AI');
});
