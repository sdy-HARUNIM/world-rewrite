import { memo, useState, useSyncExternalStore } from 'react';
import { version } from '../../package.json';
import { diagnosticsEnabled, MapDiagnostics } from '../map/diagnostics';
import { createSimulation } from '../simulation/state';
import { Playback } from '../time/playback';
import { ProjectIntro } from '../ui/ProjectIntro';
import { StatsContext } from '../ui/CountryStats';
import { MapPanel } from '../ui/MapPanel';
import { TimeControls } from '../ui/TimeControls';

const Atlas = memo(MapPanel);

export function App() {
  const [diagnostics] = useState(() => typeof window !== 'undefined' && diagnosticsEnabled(window.location.search)
    ? new MapDiagnostics() : undefined);
  const [controller] = useState(() => new Playback(createSimulation(42), diagnostics));
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot);
  return (
    <main className="app-shell">
      <header className="game-header">
        <ProjectIntro version={version} />
        <TimeControls controller={controller} state={state} diagnostics={!!diagnostics} />
      </header>
      <StatsContext value={state.simulation.countryStats}>
        <Atlas world={state.simulation.world} diagnostics={diagnostics} />
      </StatsContext>
    </main>
  );
}
