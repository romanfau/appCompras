import { createRoot } from 'react-dom/client';
import { initPwaUpdateManager } from './core/pwa/pwaUpdateManager';
import { initAccentTheme } from './core/theme/accentThemes';
import App from './App.tsx';
import './index.css';

// Apply configured or locally selected accent palette before first paint
initAccentTheme();

// Register PWA service worker in prompt mode so users see a "Nueva versión disponible" banner
initPwaUpdateManager();

createRoot(document.getElementById('root')!).render(<App />);
