import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { captureInstallPrompt } from './lib/install.js';
import { loadCatalog } from './lib/catalog.js';
import { loadYouTubeApi } from './components/player/loaders.js';

captureInstallPrompt();

// Head start: the video list, YouTube's player and the Spectax server all begin
// loading now, while the app is still drawing its first screen
loadCatalog();
loadYouTubeApi().catch(() => {});
try {
  const api = String(import.meta.env.VITE_API_URL || '').trim();
  if (api) {
    const link = document.createElement('link');
    link.rel = 'preconnect';
    link.href = new URL(api).origin;
    link.crossOrigin = '';
    document.head.appendChild(link);
  }
} catch {
  /* a bad address just means no head start */
}

// iOS ignores user-scalable=no in Safari; block pinch-zoom gestures explicitly.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
// …and the double-tap-to-zoom fallback on older WebKit.
let lastTouchEnd = 0;
document.addEventListener(
  'touchend',
  (e) => {
    const now = Date.now();
    if (now - lastTouchEnd < 300 && !e.target.closest('input, textarea, a, button')) e.preventDefault();
    lastTouchEnd = now;
  },
  { passive: false },
);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
