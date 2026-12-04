import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initErrorTracking } from './lib/errorTracking';
import { initInstallPrompt, registerServiceWorker } from './pwa/pwa';
import './styles/globals.css';

initErrorTracking();
initInstallPrompt();
registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
