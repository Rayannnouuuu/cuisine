/**
 * Service worker (stratégie injectManifest de vite-plugin-pwa) : précache de l'appli construite, polices comprises.
 * La notification (push, notificationclick) et le hors connexion complet viennent avec la Task 8.
 */
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import type { PrecacheEntry } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (PrecacheEntry | string)[] };

// Une nouvelle version publiée remplace l'ancienne dès son installation (registerType 'autoUpdate').
self.addEventListener('install', () => {
  void self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim());
});

cleanupOutdatedCaches();
// `/?jour=…` (lien de la notification du matin) sert la même page précachée que `/`.
precacheAndRoute(self.__WB_MANIFEST, { ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^jour$/] });
