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

const Atlas = memo(MapPanel);

export function App() {
  const [diagnostics] = useState(() => typeof window !== 'undefined' && diagnosticsEnabled(window.location.search)
    ? new MapDiagnostics() : undefined);
  const [controller] = useState(() => new Playback(createSimulation(42), diagnostics));
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot);
  const { ai, startDate, tickCount } = state.simulation;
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
      <StatsContext value={state.simulation.countryStats}>
        <AIContext value={aiView}>
          <TickContext value={tickCount}>
            <Atlas world={state.simulation.world} diagnostics={diagnostics} />
          </TickContext>
        </AIContext>
      </StatsContext>
    </main>
  );
}
