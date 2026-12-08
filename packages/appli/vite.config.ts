/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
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
        icons: [],
      },
      injectManifest: {
        // Seuls les woff2 des polices sont précachés : Safari n'utilise jamais les woff de repli.
        // Le manifeste est ajouté par le plugin lui-même.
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
