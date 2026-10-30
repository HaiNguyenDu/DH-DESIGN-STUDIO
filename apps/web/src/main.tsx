// Design system styles first so page-level rules imported by components override them.
import './styles/tokens.css';
import './styles/components.css';
import './styles/base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HostPage } from './host/HostPage';
import { vi } from './i18n/vi';
import { PhonePrototype } from './phone/PhonePrototype';

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

function App() {
  const [, kind, rawWs, rawProject, ...rest] = window.location.pathname.split('/');
  const workspace = rawWs ? decode(rawWs) : null;
  const project = rawProject ? decode(rawProject) : null;
  const valid = workspace && project && rest.length === 0;

  if (valid && kind === 'p') {
    const token = new URLSearchParams(window.location.search).get('token') ?? '';
    return <PhonePrototype workspace={workspace} project={project} token={token} />;
  }
  if (valid && kind === 'w') return <HostPage workspace={workspace} project={project} />;
  return <p className="studio-root">{vi.app.notFound}</p>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
