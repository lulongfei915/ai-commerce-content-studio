import { SessionGate } from '../features/auth/SessionGate';
import studioMark from '../features/tasks/studio-mark.svg';
import '../styles/global.css';
import '../styles/select.css';
import { ThemeProvider } from '../styles/ThemeProvider';
import type { ThemeDefinition } from '../styles/theme';

export function App({ themeDefinition }: { themeDefinition?: ThemeDefinition } = {}) {
  return (
    <ThemeProvider definition={themeDefinition}>
      <div className="studio-shell">
        <header className="studio-header">
          <img src={studioMark} alt="" width={32} height={32} />
          <strong>造物 Studio</strong>
        </header>
        <main className="studio-content"><SessionGate /></main>
      </div>
    </ThemeProvider>
  );
}
