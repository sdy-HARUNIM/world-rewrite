import { memo, useMemo, useState, useSyncExternalStore } from 'react';
import { version } from '../../package.json';
import { diagnosticsEnabled, MapDiagnostics } from '../map/diagnostics';
import { nextEvaluationTick } from '../simulation/ai/weekly';
import { elapsedDays, lastDate } from '../simulation/calendar';
import { createSimulation } from '../simulation/state';
import { Playback } from '../time/playback';
import { ProjectIntro } from '../ui/ProjectIntro';
import { AIContext, TickContext } from '../ui/CountryAI';
import { StatsContext } from '../ui/CountryStats';
import { MapPanel } from '../ui/MapPanel';
import { TimeControls } from '../ui/TimeControls';
import { WarContext } from './WarContext';

const Atlas = memo(MapPanel);

export function App() {
  const [diagnostics] = useState(() => typeof window !== 'undefined' && diagnosticsEnabled(window.location.search)
    ? new MapDiagnostics() : undefined);
  const [controller] = useState(() => new Playback(createSimulation(42), diagnostics));
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot);
  const { ai, startDate, tickCount, war } = state.simulation;
  const lastTick = useMemo(() => elapsedDays(startDate, lastDate), [startDate]);
  const next = nextEvaluationTick(tickCount, ai.aiStartTick);
  const aiView = useMemo(() => ({
    records: ai.records, nextTick: next <= lastTick ? next : null, diagnostics: !!diagnostics,
  }), [ai, next, lastTick, diagnostics]);
  return (
    <main className="app-shell">
      <header className="game-header">
        <ProjectIntro version={version} />
        <TimeControls controller={controller} state={state} diagnostics={!!diagnostics} />
      </header>
      {war.mode === 'disabled' && <p className="war-disabled" role="status">
        전쟁 비활성 · 이 세계의 국가·영토 식별 정보가 공식 접근성 데이터와 일치하지 않습니다.
        시간 진행, 국가 성장과 AI 판단은 계속됩니다.
      </p>}
      <StatsContext value={state.simulation.countryStats}>
        <AIContext value={aiView}>
          <TickContext value={tickCount}>
            <WarContext value={war}>
              <Atlas world={state.simulation.world} diagnostics={diagnostics} />
            </WarContext>
          </TickContext>
        </AIContext>
      </StatsContext>
    </main>
  );
}
