import { describe, expect, it } from 'vitest';
import { depotPostgrest, ErreurAuth, ErreurConflit, ErreurDepot } from '../src/depot.ts';
import type { Depot } from '../src/depot.ts';

interface Appel { url: string; methode: string; entetes: Headers; corps: unknown }

const URL_PROJET = 'https://projet.exemple.test';
const PUBLIABLE = 'sb_publishable_test';
const SECRETE = 'sb_secret_test';
const JWT = 'jwt.de.utilisateur';
const U = '00000000-0000-0000-0000-00000000000a';

/** Faux fetch : enregistre chaque appel et répond selon la fonction RPC appelée. */
function fauxFetch(repondre: (fonction: string) => Response, appels: Appel[] = []): typeof fetch {
  return (async (entree: string | URL | Request, init?: RequestInit) => {
    const url = String(entree);
    appels.push({
      url, methode: init?.method ?? 'GET', entetes: new Headers(init?.headers),
      corps: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    });
    return repondre(url.slice(url.lastIndexOf('/') + 1));
  }) as typeof fetch;
}

const json = (corps: unknown, status = 200): Response =>
  new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json' } });
const erreurSql = (message: string): Response => json({ code: 'P0001', details: null, hint: null, message }, 400);

const utilisateur = (repondre: (f: string) => Response, appels?: Appel[]): Depot =>
  depotPostgrest({ url: URL_PROJET, apikey: PUBLIABLE, jwt: JWT, fetchImpl: fauxFetch(repondre, appels) });
const service = (repondre: (f: string) => Response, appels?: Appel[]): Depot =>
  depotPostgrest({ url: `${URL_PROJET}/`, apikey: SECRETE, fetchImpl: fauxFetch(repondre, appels) });

describe('forme des requêtes', () => {
  it('charger_etat avec le jeton de l\'utilisateur : apikey publiable et Authorization', async () => {
    const appels: Appel[] = [];
    expect(await utilisateur(() => json(null), appels).chargerEtat('2026-11-23', '2026-12-15')).toBeNull();
    expect(appels).toHaveLength(1);
    const a = appels[0]!;
    expect(a.url).toBe(`${URL_PROJET}/rest/v1/rpc/charger_etat`);
    expect(a.methode).toBe('POST');
    expect(a.entetes.get('apikey')).toBe(PUBLIABLE);
    expect(a.entetes.get('Authorization')).toBe(`Bearer ${JWT}`);
    expect(a.entetes.get('Content-Type')).toBe('application/json');
    expect(a.corps).toEqual({ p_du: '2026-11-23', p_au: '2026-12-15' });
  });

  it('charger_etat avec la clé secrète : apikey secrète, sans Authorization, p_utilisateur transmis', async () => {
    const appels: Appel[] = [];
    const etat = { version: 3, jours: [] };
    expect(await service(() => json(etat), appels).chargerEtat('2026-11-23', '2026-12-15', U)).toEqual(etat);
    const a = appels[0]!;
    expect(a.url).toBe(`${URL_PROJET}/rest/v1/rpc/charger_etat`);
    expect(a.entetes.get('apikey')).toBe(SECRETE);
    expect(a.entetes.has('Authorization')).toBe(false);
    expect(a.corps).toEqual({ p_du: '2026-11-23', p_au: '2026-12-15', p_utilisateur: U });
  });

  it('enregistrer_etat : écritures en p_ecritures, résultat {version, listeId}', async () => {
    const appels: Appel[] = [];
    const ecritures = {
      versionAttendue: 2, retours: [], jours: [], preparations: [], preparationsSupprimees: [],
      pesees: [], peseesSupprimees: [], fringales: [], ecarts: [], ecartsSupprimes: [], ajustementsCible: [],
    };
    const r = await service(() => json({ version: 3, listeId: null }), appels).enregistrer(ecritures, U);
    expect(r).toEqual({ version: 3, listeId: null });
    expect(appels[0]!.url).toBe(`${URL_PROJET}/rest/v1/rpc/enregistrer_etat`);
    expect(appels[0]!.corps).toEqual({ p_ecritures: ecritures, p_utilisateur: U });
  });

  it('charger_reference : sans argument', async () => {
    const appels: Appel[] = [];
    const ref = { ingredients: [], recettes: [], accompagnements: [] };
    expect(await utilisateur(() => json(ref), appels).chargerReference()).toEqual(ref);
    expect(appels[0]!.url).toBe(`${URL_PROJET}/rest/v1/rpc/charger_reference`);
    expect(appels[0]!.corps).toEqual({});
  });

  it('fonctions des tâches : arguments nommés et formes de réponse', async () => {
    const appels: Appel[] = [];
    const reponses: Record<string, () => Response> = {
      taches_verifier: () => json(true),
      taches_utilisateurs: () => json([U]),
      taches_notifications_dues: () => json([{ utilisateur_id: U, date_locale: '2026-12-07' }]),
      taches_marquer_notifie: () => new Response(null, { status: 204 }),
      taches_abonnements: () => json([{ endpoint: 'https://push.exemple.test/1', p256dh: 'p', auth: 'a' }]),
      taches_supprimer_abonnement: () => new Response('', { status: 200 }),
      taches_cles_vapid: () => json({ publique: 'pub', privee: 'priv' }),
      taches_enregistrer_cles_vapid: () => json(false),
    };
    const d = service((f) => reponses[f]!(), appels);
    expect(await d.verifierJetonTaches('jeton')).toBe(true);
    expect(await d.utilisateurs()).toEqual([U]);
    expect(await d.notificationsDues(new Date('2026-12-07T06:35:00Z'))).toEqual([{ utilisateur: U, date: '2026-12-07' }]);
    expect(await d.marquerNotifie(U, '2026-12-07')).toBeUndefined();
    expect(await d.abonnements(U)).toEqual([{ endpoint: 'https://push.exemple.test/1', p256dh: 'p', auth: 'a' }]);
    expect(await d.supprimerAbonnement(U, 'https://push.exemple.test/1')).toBeUndefined();
    expect(await d.clesVapid()).toEqual({ publique: 'pub', privee: 'priv' });
    expect(await d.enregistrerClesVapid({ publique: 'pub', privee: 'priv' })).toBe(false);
    expect(appels.map((a) => [a.url.slice(a.url.lastIndexOf('/') + 1), a.corps])).toEqual([
      ['taches_verifier', { p_jeton: 'jeton' }],
      ['taches_utilisateurs', {}],
      ['taches_notifications_dues', { p_maintenant: '2026-12-07T06:35:00.000Z' }],
      ['taches_marquer_notifie', { p_utilisateur: U, p_date: '2026-12-07' }],
      ['taches_abonnements', { p_utilisateur: U }],
      ['taches_supprimer_abonnement', { p_utilisateur: U, p_endpoint: 'https://push.exemple.test/1' }],
      ['taches_cles_vapid', {}],
      ['taches_enregistrer_cles_vapid', { p_publique: 'pub', p_privee: 'priv' }],
    ]);
    for (const a of appels) {
      expect(a.entetes.get('apikey')).toBe(SECRETE);
      expect(a.entetes.has('Authorization')).toBe(false);
    }
  });

  it('réponses défensives : null, corps vide, objets à une colonne, booléen non strict', async () => {
    const reponses: Record<string, () => Response> = {
      taches_verifier: () => json('true'),
      taches_utilisateurs: () => json([{ taches_utilisateurs: U }]),
      taches_cles_vapid: () => new Response('', { status: 200 }),
      taches_abonnements: () => json(null),
      taches_notifications_dues: () => json(null),
    };
    const d = service((f) => reponses[f]!());
    expect(await d.verifierJetonTaches('jeton')).toBe(false);
    expect(await d.utilisateurs()).toEqual([U]);
    expect(await d.clesVapid()).toBeNull();
    expect(await d.abonnements(U)).toEqual([]);
    expect(await d.notificationsDues(new Date('2026-12-07T06:35:00Z'))).toEqual([]);
  });
});

describe('erreurs', () => {
  const lever = async (r: Response): Promise<unknown> => {
    try {
      await utilisateur(() => r).chargerEtat('2026-11-23', '2026-12-15');
    } catch (e) {
      return e;
    }
    return undefined;
  };

  it('401 → ErreurAuth', async () => {
    expect(await lever(json({ code: 'PGRST301', message: 'JWT expired' }, 401))).toBeInstanceOf(ErreurAuth);
  });

  it('{ message: "conflit" } → ErreurConflit', async () => {
    expect(await lever(erreurSql('conflit'))).toBeInstanceOf(ErreurConflit);
  });

  it('{ message: "acces_refuse" } ou "non_authentifie" → ErreurAuth', async () => {
    expect(await lever(erreurSql('acces_refuse'))).toBeInstanceOf(ErreurAuth);
    expect(await lever(erreurSql('non_authentifie'))).toBeInstanceOf(ErreurAuth);
  });

  it('500, autre erreur SQL, corps illisible ou réseau → ErreurDepot', async () => {
    expect(await lever(json({ message: 'boom' }, 500))).toBeInstanceOf(ErreurDepot);
    expect(await lever(erreurSql('liste_introuvable'))).toBeInstanceOf(ErreurDepot);
    expect(await lever(new Response('<html>', { status: 502 }))).toBeInstanceOf(ErreurDepot);
    expect(await lever(new Response('{pas du json', { status: 200 }))).toBeInstanceOf(ErreurDepot);
    const reseau = depotPostgrest({
      url: URL_PROJET, apikey: PUBLIABLE, jwt: JWT,
      fetchImpl: (async () => { throw new TypeError('fetch failed'); }) as typeof fetch,
    });
    await expect(reseau.chargerReference()).rejects.toBeInstanceOf(ErreurDepot);
  });

  it('le message d\'une ErreurDepot ne reprend ni le corps de la réponse ni les clés', async () => {
    const e = await lever(json({ code: 'XX000', message: `fuite ${SECRETE}`, details: 'donnée' }, 500)) as Error;
    expect(e.message).toContain('charger_etat');
    expect(e.message).toContain('500');
    expect(e.message).not.toContain('fuite');
    expect(e.message).not.toContain(SECRETE);
    expect(e.message).not.toContain(PUBLIABLE);
    expect(e.message).not.toContain(JWT);
  });
});
