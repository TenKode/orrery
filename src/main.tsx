import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startSystem } from './os/host';
import { Shell } from './os/Shell';
import { SystemProvider } from './os/system';
import './styles/base.css';

const system = startSystem();
const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('missing #root');

createRoot(rootEl).render(
  <StrictMode>
    <SystemProvider value={system}>
      <Shell />
    </SystemProvider>
  </StrictMode>,
);

if (import.meta.hot) {
  import.meta.hot.dispose(() => system.dispose());
}

// Exposed for automated visual checks only; holds no secrets and grants nothing the page lacks.
if (import.meta.env.DEV || new URLSearchParams(location.search).has('diag')) {
  Object.assign(window, { __orrery: system });
}
