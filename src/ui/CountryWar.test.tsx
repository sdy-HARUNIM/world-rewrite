import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { WarContext } from '../app/WarContext';
import { WorldMap } from '../map/WorldMap';
import { countryOnly, selectTerritory, type Selection } from '../map/selection';
import { advanceTick, advanceTicks } from '../simulation/engine';
import { createSimulation, serializeSimulation, type SimulationState } from '../simulation/state';
import { recaptureScenario } from '../simulation/war/scenario.fixture';
import { allocateCountryId } from '../world/ids';
import { createInitialWorld } from '../world/state';
import { TickContext } from './CountryAI';
import { StatsContext } from './CountryStats';
import { SelectionPanel } from './SelectionPanel';

const initial = createSimulation(42);
const territory = initial.world.territories.find(t => t.id === 't-174')!;
const units = initial.world.territories.map(t => ({ id: t.geometryId, d: 'M0 0L100 0L0 100Z' }));

function render(state: SimulationState, selected: Selection = selectTerritory(territory)) {
  const { world, countryStats, war, tickCount } = state;
  return renderToStaticMarkup(<WarContext value={war}>
    <WorldMap units={units} world={world} selection={selected} />
    <TickContext value={tickCount}>
      <StatsContext value={countryStats}>
        <SelectionPanel world={world} selection={selected} mode="open" setMode={() => {}} clear={() => {}} />
      </StatsContext>
    </TickContext>
  </WarContext>);
}

it('WAR-01/12 · leaves the original control differences and protected areas unhatched', () => {
  expect(initial.world.territories.some(t => t.ownerId !== t.controllerId)).toBe(true);
  const html = render(initial);
  expect(html).toContain('참전 중인 전쟁 없음');
  expect(html).toContain('<dt>참여 설정</dt><dd>허용</dd>');
  expect(html).not.toContain('map-occupations');
  const undecided = initial.world.countries.find(c => c.participation === 'undecided')!;
  expect(render(initial, countryOnly(undecided.id))).toContain('<dt>참여 설정</dt><dd>미정</dd>');
  const neutral = initial.world.territories.find(t => t.protection === 'antarctic-treaty')!;
  expect(render(initial, selectTerritory(neutral))).not.toContain('country-war');
});

it('WAR-34/37 · shows the selected side’s opponent, record, front and post-battle stats', () => {
  const { state } = advanceTicks(initial, 42);
  const owner = render(state);
  expect(owner).toContain('data-status="active" data-war="w-1"');
  expect(owner).toContain('<dt>상대국</dt><dd>앙골라</dd>');
  expect(owner).toContain('2027-01-10부터 7일');
  expect(owner).toContain('1전 · 0승 1패');
  expect(owner).toContain('앙골라 → Namibia · 25 / 100');
  expect(owner).toContain('<dt>안정도</dt><dd>68 / 100</dd>');
  expect(owner).toContain('<dt>전쟁 피로도</dt><dd>4 / 100</dd>');
  expect(owner).not.toContain('map-occupations');
  const other = render(state, countryOnly('c-2'));
  expect(other).toContain('<dt>상대국</dt><dd>나미비아</dd>');
  expect(other).toContain('1전 · 1승 0패');
});

it('WAR-32/40/59 · layers controller hatching over the owner while the peace decision is pending', () => {
  const { state } = advanceTicks(initial, 113);
  const before = serializeSimulation(state);
  const owner = state.world.countries.find(c => c.id === territory.ownerId)!;
  const controller = state.world.countries.find(c => c.id === 'c-2')!;
  const html = render(state);
  expect(html).toMatch(/class="map-land".*class="map-occupations".*class="highlights".*class="map-markers"/);
  expect(html).toContain(`data-unit="${territory.geometryId}" d="${units[0]!.d}" fill="${owner.color}"`);
  expect(html).toContain('class="map-occupations" pointer-events="none"');
  expect(html).toMatch(new RegExp(`<rect [^>]*fill="${controller.color}"`));
  expect(html).toContain('data-occupation="t-174" data-controller="c-2"');
  expect(html).toContain('<dt>법적 소유국</dt><dd>나미비아</dd>');
  expect(html).toContain('<dt>실질 지배국</dt><dd>앙골라</dd>');
  expect(html).toContain('평화 처리 대기');
  expect(html).toContain('2027-01-10부터 77일');
  expect(html).toContain('자국 내 거점 상실');
  expect(html).toContain('평화 협정과 승패는 아직 확정되지 않았습니다');
  expect(serializeSimulation(state)).toBe(before);
});

it('WAR-31/64 · removes the hatch on recapture and preserves both the land fill and selection', () => {
  const before = recaptureScenario();
  const { state } = advanceTick(before);
  const target = before.world.territories.find(t => t.id === 't-21')!;
  const prior = render(before, selectTerritory(target));
  const after = render(state, selectTerritory(target));
  expect(prior).toContain('data-occupation="t-21" data-controller="c-60"');
  expect(after).not.toContain('map-occupations');
  expect(after).toContain('data-highlight="territory"');
  expect(after).toContain('<dt>법적 소유국</dt><dd>벨기에</dd>');
  expect(after).toContain('<dt>실질 지배국</dt><dd>벨기에</dd>');
  const land = (html: string) => html.match(/<g class="map-land".*?<\/g>/)![0];
  expect(land(after)).toBe(land(prior));
});

it('WAR-70 · preserves country statistics and real control details in a disabled world', () => {
  const world = createInitialWorld();
  world.countries.push({ ...world.countries[0]!, id: allocateCountryId(world), sourceRef: null });
  const state = createSimulation(42, { world, startDate: initial.startDate });
  expect(state.war.mode).toBe('disabled');
  const html = render(state);
  expect(html).not.toContain('map-occupations');
  expect(html).not.toContain('country-war');
  expect(html).toContain('국가 전체 능력치');
  expect(html).toContain('<dt>실질 지배국</dt><dd>나미비아</dd>');
});
