import { createRoot } from 'react-dom/client';
import { initPwaUpdateManager } from './core/pwa/pwaUpdateManager';
import App from './App.tsx';
import './index.css';

// Register PWA service worker in prompt mode so users see a "Nueva versión disponible" banner
initPwaUpdateManager();

createRoot(document.getElementById('root')!).render(<App />);
