/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const paquet = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  // Version et date de construction, affichées dans « À propos » (src/version.ts).
  define: {
    __VERSION_APPLI__: JSON.stringify(paquet.version),
    __CONSTRUCTION_APPLI__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
  plugins: [
    react(),
    VitePWA({
      // Le service worker est écrit à la main (src/sw.ts) ; le plugin y injecte la liste de précache.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: false, // enregistré dans main.tsx (pas de script en ligne : la CSP l'interdit)
      manifest: {
        name: 'Cuisine',
        short_name: 'Cuisine',
        description: 'Tes repas du jour, rassasiants, dans tes calories et ton budget.',
        lang: 'fr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#FAF7F2',
        theme_color: '#2E5E3E',
        // Monogramme de la charte (public/icone.svg, PNG générés par `npm run icones`). Le trait tient dans la zone
        // sûre : la même image sert d'icône « maskable ». L'iPhone prend apple-touch-icon.png (index.html).
        icons: [
          { src: '/icone-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icone-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icone-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        // Seuls les woff2 des polices sont précachés : Safari n'utilise jamais les woff de repli.
        // Le manifeste est ajouté par le plugin lui-même ; les icônes (public/) le sont par les motifs svg et png.
        globPatterns: ['**/*.{js,css,html,woff2,svg,png}'],
      },
      devOptions: { enabled: false },
    }),
  ],
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
    mockReset: true,
    unstubGlobals: true,
  },
});
