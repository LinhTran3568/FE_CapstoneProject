import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/index.css';
import { setApiBaseUrl } from '@ticketshield/api-client';
import { tryRecoverFromChunkError } from './utils/chunkRecovery';

// Auto-recover once when Vite fails to preload a hashed chunk after a new deploy.
window.addEventListener('vite:preloadError', (event) => {
  if (tryRecoverFromChunkError()) {
    event.preventDefault();
  }
});

// The shared API client is also used by React Native, so it resolves its
// configuration from a runtime environment object. Expose Vite's build-time
// variables before any component or API module makes its first request.
(window as Window & { __ENV__?: Record<string, unknown> }).__ENV__ = {
  ...(window as Window & { __ENV__?: Record<string, unknown> }).__ENV__,
  ...import.meta.env,
};

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL;
if (apiBaseUrl) {
  setApiBaseUrl(apiBaseUrl);
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
