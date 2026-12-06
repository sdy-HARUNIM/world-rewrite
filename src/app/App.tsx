import { version } from '../../package.json';
import { ProjectIntro } from '../ui/ProjectIntro';
import { MapPanel } from '../ui/MapPanel';

export function App() {
  return (
    <main className="app-shell">
      <ProjectIntro version={version} />
      <MapPanel />
    </main>
  );
}
