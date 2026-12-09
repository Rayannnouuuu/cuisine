import { describe, expect, it, vi } from 'vitest';
import {
  lireMessagePush, MESSAGE_PAR_DEFAUT, optionsNotification, surClicNotification, surPush,
} from '../src/notificationDuMatin.ts';
import type { ClientsSw, FenetreSw } from '../src/notificationDuMatin.ts';

const ORIGINE = 'https://cuisine-gamma.vercel.app';
/**
 * Adresses qui sortent de l'appli. Le parseur d'URL retire tabulations et retours à la ligne (`/\t/evil.example` devient
 * `//evil.example`) et lit `\` comme `/` : un filtre sur le texte brut ne suffit pas.
 */
const ETRANGERES = [
  '/\t/evil.example', '/\n/evil.example', '/\r/evil.example', '\t//evil.example', '/\t\\evil.example',
  '//evil.example', 'https://evil.example', 'https://evil.example/?jour=2026-12-09', '/\\evil.example', '\\\\evil.example',
  'javascript:alert(1)', 'jour=2026-12-09',
];
// Ce qu'envoie le serveur (packages/serveur/src/http.ts, tâche du matin) : { ...resumeDuJour(), url: `/?jour=${date}` }.
const ENVOYE = { titre: "Aujourd'hui : ≈ 2 650 kcal · ≈ 9,80 €", corps: 'Petit-déjeuner : Porridge\nDîner : Dahl', url: '/?jour=2026-12-09' };

describe('lireMessagePush', () => {
  it('lit la charge utile JSON du serveur : titre, corps, url', () => {
    expect(lireMessagePush(JSON.stringify(ENVOYE))).toEqual(ENVOYE);
  });

  it('sans charge utile, illisible ou incomplète : un message par défaut (iOS exige d\'afficher quelque chose)', () => {
    expect(lireMessagePush(null)).toEqual(MESSAGE_PAR_DEFAUT);
    expect(lireMessagePush(undefined)).toEqual(MESSAGE_PAR_DEFAUT);
    expect(lireMessagePush('pas du JSON')).toEqual(MESSAGE_PAR_DEFAUT);
    expect(lireMessagePush('[1,2]')).toEqual(MESSAGE_PAR_DEFAUT);
    expect(lireMessagePush(JSON.stringify({ titre: 42, corps: '' }))).toEqual(MESSAGE_PAR_DEFAUT);
    expect(lireMessagePush(JSON.stringify({ titre: 'Bonjour' }))).toEqual({ ...MESSAGE_PAR_DEFAUT, titre: 'Bonjour' });
    expect(MESSAGE_PAR_DEFAUT.titre).toBe('Cuisine');
    expect(MESSAGE_PAR_DEFAUT.url).toBe('/');
  });

  it('une adresse hors de l\'appli est remplacée par l\'accueil', () => {
    for (const url of ['https://exemple.org/piege', '//exemple.org', '/\\exemple.org', 'javascript:alert(1)', 'jour=2026-12-09', 3]) {
      expect(lireMessagePush(JSON.stringify({ ...ENVOYE, url })).url, String(url)).toBe('/');
    }
  });

  it('tabulation, retour à la ligne ou barre oblique inverse ne font pas sortir de l\'appli', () => {
    for (const url of ETRANGERES) {
      expect(lireMessagePush(JSON.stringify({ ...ENVOYE, url })).url, JSON.stringify(url)).toBe('/');
    }
  });

  it('une adresse de l\'appli est gardée, avec sa requête', () => {
    for (const url of ['/', '/?jour=2026-12-09', '/courses']) {
      expect(lireMessagePush(JSON.stringify({ ...ENVOYE, url })).url, url).toBe(url);
    }
  });
});

describe('optionsNotification', () => {
  it('corps, icône de l\'appli, adresse dans data, une seule notification du matin à la fois', () => {
    expect(optionsNotification(ENVOYE)).toEqual({
      body: ENVOYE.corps, icon: '/icone-192.png', badge: '/icone-192.png', tag: 'plan-du-jour', lang: 'fr',
      data: { url: '/?jour=2026-12-09' },
    });
  });
});

describe('surPush', () => {
  it('affiche titre et corps, et garde le service worker en vie jusqu\'à l\'affichage', async () => {
    const showNotification = vi.fn<(titre: string, options: ReturnType<typeof optionsNotification>) => Promise<void>>()
      .mockResolvedValue(undefined);
    const waitUntil = vi.fn<(p: Promise<unknown>) => void>();
    surPush({ data: { text: () => JSON.stringify(ENVOYE) }, waitUntil }, { showNotification });
    expect(showNotification).toHaveBeenCalledWith(ENVOYE.titre, optionsNotification(ENVOYE));
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await expect(waitUntil.mock.calls[0]?.[0]).resolves.toBeUndefined();
  });

  it('un push sans données affiche quand même le message par défaut', () => {
    const showNotification = vi.fn<(titre: string, options: ReturnType<typeof optionsNotification>) => Promise<void>>()
      .mockResolvedValue(undefined);
    surPush({ data: null, waitUntil: vi.fn() }, { showNotification });
    expect(showNotification).toHaveBeenCalledWith('Cuisine', optionsNotification(MESSAGE_PAR_DEFAUT));
  });
});

/** Fenêtre simulée : chaque appel est noté dans `journal`. */
function fenetre(journal: string[], nom: string, o: { focused?: boolean; navigation?: 'ok' | 'echec' } = {}): FenetreSw {
  return {
    url: `${ORIGINE}/`,
    focused: o.focused ?? false,
    focus: vi.fn(async () => { journal.push(`focus:${nom}`); }),
    navigate: vi.fn(async (url: string) => {
      if (o.navigation === 'echec') throw new TypeError('fenêtre non contrôlée');
      journal.push(`navigate:${nom}:${url}`);
      return null;
    }),
  };
}

function clients(fenetres: FenetreSw[], journal: string[]): ClientsSw & { matchAll: ReturnType<typeof vi.fn> } {
  return {
    matchAll: vi.fn(async () => fenetres),
    openWindow: vi.fn(async (url: string) => { journal.push(`openWindow:${url}`); return null; }),
  };
}

async function cliquer(c: ClientsSw, data: unknown = { url: ENVOYE.url }): Promise<{ close: ReturnType<typeof vi.fn> }> {
  const close = vi.fn();
  const attentes: Promise<unknown>[] = [];
  surClicNotification({ notification: { data, close }, waitUntil: (p) => void attentes.push(p) }, c, ORIGINE);
  expect(attentes).toHaveLength(1);
  await attentes[0];
  return { close };
}

describe('surClicNotification', () => {
  it('une fenêtre de l\'appli existe : elle passe au premier plan, puis va au jour de la notification', async () => {
    const journal: string[] = [];
    const c = clients([fenetre(journal, 'A')], journal);
    const { close } = await cliquer(c);
    expect(close).toHaveBeenCalled();
    expect(c.matchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true });
    expect(journal).toEqual(['focus:A', `navigate:A:${ORIGINE}/?jour=2026-12-09`]);
  });

  it('plusieurs fenêtres : celle qui a le focus est préférée', async () => {
    const journal: string[] = [];
    await cliquer(clients([fenetre(journal, 'A'), fenetre(journal, 'B', { focused: true })], journal));
    expect(journal).toEqual(['focus:B', `navigate:B:${ORIGINE}/?jour=2026-12-09`]);
  });

  it('aucune fenêtre ouverte : l\'appli s\'ouvre au jour de la notification', async () => {
    const journal: string[] = [];
    await cliquer(clients([], journal));
    expect(journal).toEqual([`openWindow:${ORIGINE}/?jour=2026-12-09`]);
  });

  it('la fenêtre refuse la navigation : l\'appli s\'ouvre dans une nouvelle fenêtre', async () => {
    const journal: string[] = [];
    await cliquer(clients([fenetre(journal, 'A', { navigation: 'echec' })], journal));
    expect(journal).toEqual(['focus:A', `openWindow:${ORIGINE}/?jour=2026-12-09`]);
  });

  it('une adresse étrangère ou absente dans la notification mène à l\'accueil de l\'appli', async () => {
    for (const data of [{ url: 'https://exemple.org/' }, { url: '//exemple.org' }, null, 'texte']) {
      const journal: string[] = [];
      await cliquer(clients([], journal), data);
      expect(journal, JSON.stringify(data)).toEqual([`openWindow:${ORIGINE}/`]);
    }
  });

  it('tabulation, retour à la ligne ou barre oblique inverse dans l\'adresse : l\'accueil de l\'appli, jamais un autre site', async () => {
    for (const url of ETRANGERES) {
      const journal: string[] = [];
      await cliquer(clients([fenetre(journal, 'A')], journal), { url });
      expect(journal, JSON.stringify(url)).toEqual(['focus:A', `navigate:A:${ORIGINE}/`]);
    }
  });
});
