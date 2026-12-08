/**
 * Notification du matin, côté service worker (§4.7, critère 10) : fonctions pures, branchées dans `sw.ts`.
 *
 * Le serveur envoie `{ titre, corps, url }` en JSON (packages/serveur/src/push.ts, `MessagePush`), avec
 * `url = /?jour=AAAA-MM-JJ`. Toucher la notification met l'appli au premier plan sur ce jour.
 *
 * Les types sont décrits ici par leur forme : ce module se compile avec la bibliothèque DOM (tests) comme avec
 * celle des service workers (sw.ts), et se teste avec de simples objets.
 */

export interface MessageDuMatin { titre: string; corps: string; url: string }

/** iOS exige qu'un push affiche toujours une notification : sans charge utile lisible, celle-ci. */
export const MESSAGE_PAR_DEFAUT: Readonly<MessageDuMatin> = { titre: 'Cuisine', corps: 'Ton plan du jour est prêt.', url: '/' };
const ICONE = '/icone-192.png';

/** Une adresse de l'appli elle-même (« /… »), jamais une autre origine ni un schéma (`//hote`, `/\hote`, `javascript:`). */
const adresseInterne = (x: unknown): x is string => typeof x === 'string' && /^\/(?![/\\])/.test(x);
const texte = (x: unknown): x is string => typeof x === 'string' && x.trim() !== '';

/** Lit la charge utile du push ; ce qui manque ou n'a pas la bonne forme prend la valeur par défaut. */
export function lireMessagePush(brut: string | null | undefined): MessageDuMatin {
  let o: Record<string, unknown> = {};
  try {
    const lu: unknown = brut ? JSON.parse(brut) : {};
    if (typeof lu === 'object' && lu !== null && !Array.isArray(lu)) o = lu as Record<string, unknown>;
  } catch {
    // pas du JSON : le message par défaut
  }
  return {
    titre: texte(o.titre) ? o.titre : MESSAGE_PAR_DEFAUT.titre,
    corps: texte(o.corps) ? o.corps : MESSAGE_PAR_DEFAUT.corps,
    url: adresseInterne(o.url) ? o.url : MESSAGE_PAR_DEFAUT.url,
  };
}

/** Options de `showNotification` : une seule notification du matin à la fois (`tag`), l'adresse dans `data`. */
export function optionsNotification(m: MessageDuMatin) {
  return { body: m.corps, icon: ICONE, badge: ICONE, tag: 'plan-du-jour', lang: 'fr', data: { url: m.url } };
}

export interface EvenementPush { data: { text(): string } | null; waitUntil(p: Promise<unknown>): void }
export interface EnregistrementSw {
  showNotification(titre: string, options: ReturnType<typeof optionsNotification>): Promise<void>;
}

/** Gestionnaire de `push` : affiche le titre et le corps. */
export function surPush(e: EvenementPush, enregistrement: EnregistrementSw): void {
  const m = lireMessagePush(e.data?.text());
  e.waitUntil(enregistrement.showNotification(m.titre, optionsNotification(m)));
}

export interface FenetreSw {
  url: string;
  focused: boolean;
  focus(): Promise<unknown>;
  navigate(url: string): Promise<unknown>;
}
export interface ClientsSw {
  matchAll(o: { type: 'window'; includeUncontrolled: boolean }): Promise<readonly FenetreSw[]>;
  openWindow(url: string): Promise<unknown>;
}
export interface EvenementClic { notification: { data: unknown; close(): void }; waitUntil(p: Promise<unknown>): void }

/** Adresse absolue à ouvrir : celle de la notification si elle est interne à l'appli, sinon l'accueil. */
function adresseAOuvrir(data: unknown, origine: string): string {
  const url = typeof data === 'object' && data !== null ? (data as { url?: unknown }).url : undefined;
  return new URL(adresseInterne(url) ? url : '/', origine).href;
}

/**
 * Ouvre l'appli sur l'adresse : une fenêtre existante passe au premier plan puis va à l'adresse (celle qui a le focus
 * d'abord) ; sans fenêtre, ou si la fenêtre refuse la navigation (non contrôlée par ce service worker), une nouvelle.
 */
async function ouvrir(clients: ClientsSw, adresse: string): Promise<void> {
  const fenetres = await clients.matchAll({ type: 'window', includeUncontrolled: true });
  const fenetre = fenetres.find((f) => f.focused) ?? fenetres[0];
  if (fenetre) {
    try {
      await fenetre.focus();
      await fenetre.navigate(adresse);
      return;
    } catch {
      // repli : une nouvelle fenêtre
    }
  }
  await clients.openWindow(adresse);
}

/** Gestionnaire de `notificationclick` : ferme la notification et ouvre le jour qu'elle annonce. */
export function surClicNotification(e: EvenementClic, clients: ClientsSw, origine: string): void {
  e.notification.close();
  e.waitUntil(ouvrir(clients, adresseAOuvrir(e.notification.data, origine)));
}
