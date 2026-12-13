import React from 'react';
import ReactDOM from 'react-dom/client';
import './i18n';
import './styles/tokens.css';
import './styles/global.css';
import App from './App';
import { PetSurface } from './pet/PetSurface';
import { CompanionActivitySurface } from './pet/CompanionActivitySurface';
import { ComputerUseBannerSurface } from './components/ComputerUseBannerSurface';
import { SubagentWindowSurface } from './components/SubagentWindowSurface';

const surface = new URLSearchParams(window.location.search).get('surface');

if (surface === 'pet' || surface === 'companion' || surface === 'computer-use-banner') {
  document.documentElement.setAttribute('data-surface', surface);
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';
  const rootEl = document.getElementById('root');
  if (rootEl) rootEl.style.background = 'transparent';
  document.getElementById('qoder-boot-splash')?.remove();
} else if (surface === 'subagent') {
  document.documentElement.setAttribute('data-surface', surface);
  document.getElementById('qoder-boot-splash')?.remove();
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    {surface === 'pet' ? (
      <PetSurface />
    ) : surface === 'companion' ? (
      <CompanionActivitySurface />
    ) : surface === 'computer-use-banner' ? (
      <ComputerUseBannerSurface />
    ) : surface === 'subagent' ? (
      <SubagentWindowSurface />
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
