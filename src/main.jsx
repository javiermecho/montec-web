import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import ErrorBoundary from './components/common/ErrorBoundary.jsx'
import './index.css'

// Auto-recuperación si la app de escritorio (PWA) intenta cargar un chunk viejo tras un deploy
const reloadOnceForStaleChunk = () => {
  try {
    const key = 'montec_chunk_reload_at';
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last > 15000) {
      sessionStorage.setItem(key, String(Date.now()));
      window.location.reload();
    }
  } catch {}
};

window.addEventListener('vite:preloadError', reloadOnceForStaleChunk);
window.addEventListener('error', (event) => {
  const msg = String(event?.message || '');
  if (/Loading chunk|dynamically imported module|Importing a module script failed/i.test(msg)) {
    reloadOnceForStaleChunk();
  }
});

let rootElement = document.getElementById('root');
if (!rootElement) {
  rootElement = document.createElement('div');
  rootElement.id = 'root';
  document.body.appendChild(rootElement);
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);

