import { version } from '../../package.json';
import { ProjectIntro } from '../ui/ProjectIntro';

export function App() {
  return (
    <main className="app-shell">
      <ProjectIntro version={version} />
    </main>
  );
}
