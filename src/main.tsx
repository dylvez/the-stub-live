import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { removeStoredByPrefix } from './services/api/cache';

// Earlier builds kept Google's venue details in the browser for a week. Google's terms allow only
// place IDs to be kept, so clear out what is left of those copies.
removeStoredByPrefix('places:');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Register service worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // SW registration failed silently
    });
  });
}
