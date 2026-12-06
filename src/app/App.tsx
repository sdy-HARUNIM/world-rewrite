import { useState } from 'react';
import { createInitialWorld } from '../world/state';
import { version } from '../../package.json';
import { ProjectIntro } from '../ui/ProjectIntro';
import { MapPanel } from '../ui/MapPanel';

export function App() {
  const [world] = useState(createInitialWorld);
  return (
    <main className="app-shell">
      <ProjectIntro version={version} />
      <MapPanel world={world} />
    </main>
  );
}
