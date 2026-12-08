/**
 * Service worker (stratégie injectManifest de vite-plugin-pwa) :
 * - précache de l'appli construite (HTML, JS, CSS, polices woff2, icônes) : elle s'ouvre sans réseau ;
 * - notification du matin : `push` l'affiche, `notificationclick` ouvre le jour annoncé (src/notificationDuMatin.ts).
 * Les données (dernier plan, référence, liste, file des coches) sont gardées par l'appli dans IndexedDB.
 */
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import type { PrecacheEntry } from 'workbox-precaching';
import { surClicNotification, surPush } from './notificationDuMatin.ts';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (PrecacheEntry | string)[] };

// Une nouvelle version publiée remplace l'ancienne dès son installation (registerType 'autoUpdate').
self.addEventListener('install', () => {
  void self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener('push', (e) => surPush(e, self.registration));
self.addEventListener('notificationclick', (e) => surClicNotification(e, self.clients, self.location.origin));

cleanupOutdatedCaches();
// `/?jour=…` (lien de la notification du matin) sert la même page précachée que `/`.
precacheAndRoute(self.__WB_MANIFEST, { ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^jour$/] });
