// Police embarquée (hors connexion, sans Google Fonts) : sous-ensemble latin (français, €, œ, espaces fines), 400 à 700.
import '@fontsource/plus-jakarta-sans/latin-400.css';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App.tsx';

const racine = document.getElementById('racine');
if (racine) {
  createRoot(racine).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

// Service worker (précache de l'appli) : en production seulement, mis à jour dès qu'une version est publiée.
registerSW({ immediate: true });
