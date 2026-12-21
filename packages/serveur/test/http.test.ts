import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { verifierHorizon } from '@cuisine/core';
import type { Creneau } from '@cuisine/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PREFS_A, PROFIL_A } from '../../../scripts/profils.ts';
import { horizonEtHistorique } from '../src/cas-plan.ts';
import { ErreurAuth } from '../src/depot.ts';
import type { Depot } from '../src/depot.ts';
import { fenetreChargement, REGLAGES_DEFAUT } from '../src/etat.ts';
import type { EtatUtilisateur, JourStocke } from '../src/etat.ts';
import { creerGestionnaire } from '../src/http.ts';
import type { Dependances } from '../src/http.ts';
import { envoyerPush, genererClesVapid } from '../src/push.ts';
import type { AbonnementPush, MessagePush } from '../src/push.ts';
import { etatVide, referenceReelle } from './donnees.ts';
import { baseDeTest, creerUtilisateur, depotPglite } from './pglite.ts';

const MAINTENANT = new Date('2026-12-07T08:00:00Z');
const J0 = '2026-12-07';
const GRAINE = 20261207;
const URL_FONCTION = 'https://projet.exemple.test/functions/v1/cuisine';
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

type Gestionnaire = (req: Request) => Promise<Response>;
interface Reponse { status: number; corps: Record<string, unknown>; entetes: Headers }

function requete(corps: unknown, entetes: Record<string, string> = { Authorization: 'Bearer jwt-a' }, methode = 'POST'): Request {
  return new Request(URL_FONCTION, {
    method: methode,
    headers: { 'Content-Type': 'application/json', ...entetes },
    body: methode === 'GET' ? null : typeof corps === 'string' ? corps : JSON.stringify(corps),
  });
}

async function appeler(h: Gestionnaire, corps: unknown, entetes?: Record<string, string>): Promise<Reponse> {
  const r = await h(requete(corps, entetes));
  const texte = await r.text();
  return { status: r.status, corps: texte ? JSON.parse(texte) as Record<string, unknown> : {}, entetes: r.headers };
}

function attendreCors(entetes: Headers): void {
  for (const [nom, valeur] of Object.entries(CORS)) expect(entetes.get(nom), nom).toBe(valeur);
}

/** Dépôt qui échoue s'il est utilisé : prouve qu'une requête rejetée ne touche pas à la base. */
const depotInterdit = (): Depot => new Proxy({} as Depot, {
  get: (_c, nom) => () => { throw new Error(`dépôt utilisé : ${String(nom)}`); },
});

function gestionnaire(d: Partial<Dependances>): Gestionnaire {
  return creerGestionnaire({
    maintenant: () => MAINTENANT, graine: () => GRAINE,
    depotUtilisateur: depotInterdit, depotService: depotInterdit,
    sujetVapid: 'https://projet.exemple.test',
    ...d,
  });
}

const SEMAINE = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
const saisieA = () => ({ profil: structuredClone(PROFIL_A), preferences: structuredClone(PREFS_A), reglages: structuredClone(REGLAGES_DEFAUT) });
const recettes = (jours: JourStocke[]) => jours.map((j) => [j.date, j.plan.repas.map((m) => `${m.creneau}:${m.recetteId}`)]);

describe('requêtes rejetées avant tout accès à la base', () => {
  const h = gestionnaire({});

  it('OPTIONS → 204 avec les en-têtes CORS', async () => {
    const r = await h(new Request(URL_FONCTION, { method: 'OPTIONS' }));
    expect(r.status).toBe(204);
    attendreCors(r.headers);
    expect(await r.text()).toBe('');
  });

  it('GET → 405', async () => {
    const r = await h(requete(undefined, {}, 'GET'));
    expect(r.status).toBe(405);
    attendreCors(r.headers);
  });

  it('JSON invalide ou corps non objet → 400 requete_invalide', async () => {
    for (const corps of ['{pas du json', '[]', 'null', '"assurer"', '']) {
      const r = await appeler(h, corps);
      expect(r.status, corps).toBe(400);
      expect(r.corps.erreur).toBe('requete_invalide');
      attendreCors(r.entetes);
    }
  });

  it('action inconnue → 400 ; action des tâches sans jeton de tâches → 400', async () => {
    for (const action of ['inconnue', 'nuit', 'matin', 42, undefined]) {
      const r = await appeler(h, { action });
      expect(r.status, String(action)).toBe(400);
      expect(r.corps.erreur).toBe('requete_invalide');
    }
  });

  it('sans jeton → 401 non_authentifie', async () => {
    for (const entetes of [{}, { Authorization: 'jwt-a' }, { Authorization: 'Bearer ' }, { Authorization: 'Basic abc' }] as Record<string, string>[]) {
      const r = await appeler(h, { action: 'assurer' }, entetes);
      expect(r.status, JSON.stringify(entetes)).toBe(401);
      expect(r.corps).toEqual({ erreur: 'non_authentifie' });
      attendreCors(r.entetes);
    }
  });

  it('entrées invalides → 400 avec details', async () => {
    const cas: Record<string, unknown>[] = [
      { action: 'autre_chose', date: '2026-02-30', creneau: 'diner' },
      { action: 'autre_chose', date: '07/12/2026', creneau: 'diner' },
      { action: 'autre_chose', date: J0, creneau: 'brunch' },
      { action: 'autre_chose', date: J0 },
      { action: 'regenerer' },
      { action: 'statut', date: J0, creneau: 'diner', statut: 'mange_ailleurs', kcal: -5 },
      { action: 'statut', date: J0, creneau: 'diner', statut: 'mange_ailleurs', kcal: '900' },
      { action: 'statut', date: J0, creneau: 'diner', statut: 'inconnu' },
      { action: 'retour', recetteId: 'x', type: 'adore' },
      { action: 'retour', type: 'like' },
      { action: 'courses', du: '2026-13-01' },
      { action: 'courses', au: 20261207 },
      { action: 'pesee', date: J0 },
      { action: 'pesee', date: J0, poidsKg: '72' },
      { action: 'pesee', date: J0, poidsKg: true },
      { action: 'pesee', poidsKg: 72 },
      { action: 'fringale', date: J0, moments: 'soir' },
      { action: 'fringale', date: J0, moments: ['nuit'] },
      { action: 'fringale', date: J0 },
      { action: 'fringale', moments: [] },
      { action: 'ecart', taille: 'enorme' },
      { action: 'ecart' },
      { action: 'ecart_annuler' },
      { action: 'ecart_annuler', id: '' },
      { action: 'objectif', poidsViseKg: 70, rythmeKgSemaine: 0.6 },
      { action: 'objectif', poidsViseKg: '70', rythmeKgSemaine: 0.5 },
      { action: 'objectif', rythmeKgSemaine: 0.5 },
      { action: 'objectif', poidsViseKg: 70 },
    ];
    for (const corps of cas) {
      const r = await appeler(h, corps);
      expect(r.status, JSON.stringify(corps)).toBe(400);
      expect(r.corps.erreur).toBe('requete_invalide');
      expect((r.corps.details as string[]).length, JSON.stringify(corps)).toBeGreaterThan(0);
    }
  });
});

describe('erreurs du dépôt', () => {
  it('erreur interne : 500 { erreur: "interne" }, sans message ni pile, journal sans le message', async () => {
    const journal: string[] = [];
    const secret = (): Promise<never> => Promise.reject(new Error('secret'));
    const depot = new Proxy({} as Depot, { get: () => secret });
    const h = gestionnaire({ depotUtilisateur: () => depot, journal: (m) => journal.push(m) });
    const r = await h(requete({ action: 'assurer' }));
    const texte = await r.text();
    expect(r.status).toBe(500);
    expect(JSON.parse(texte)).toEqual({ erreur: 'interne' });
    expect(texte).not.toContain('secret');
    attendreCors(r.headers);
    expect(journal.length).toBeGreaterThan(0);
    expect(journal.join('\n')).not.toContain('secret');
  });

  it('ErreurAuth → 401 non_authentifie', async () => {
    const refus = (): Promise<never> => Promise.reject(new ErreurAuth('JWT expired'));
    const h = gestionnaire({ depotUtilisateur: () => new Proxy({} as Depot, { get: () => refus }) });
    const r = await appeler(h, { action: 'assurer' });
    expect(r.status).toBe(401);
    expect(r.corps).toEqual({ erreur: 'non_authentifie' });
    attendreCors(r.entetes);
  });
});

describe('chemin utilisateur (PGlite, données réelles)', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await baseDeTest({ donnees: true });
    // Un compte par test : les tests restent indépendants dans la même base.
    await db.exec('alter table auth.users disable trigger un_seul_compte');
  }, 60_000);
  afterAll(async () => {
    await db.close();
  });

  /** Utilisateur neuf et gestionnaire branché sur son jeton ; `jwts` reçoit chaque jeton transmis. */
  async function nouvelUtilisateur(enveloppe: (d: Depot) => Depot = (d) => d) {
    const a = await creerUtilisateur(db, randomUUID());
    const jwts: string[] = [];
    const h = gestionnaire({
      depotUtilisateur: (jwt) => {
        jwts.push(jwt);
        return enveloppe(depotPglite(db, { role: 'authenticated', sub: a }));
      },
    });
    return { a, h, jwts };
  }
  const etatEnBase = async (a: string): Promise<EtatUtilisateur | null> => {
    const { du, au } = fenetreChargement(J0);
    return depotPglite(db, { role: 'service_role' }).chargerEtat(du, au, a);
  };
  const version = async (a: string): Promise<number | undefined> =>
    (await db.query<{ v: number }>('select version::int as v from public.profil where utilisateur_id = $1', [a])).rows[0]?.v;
  const recetteDe = (e: EtatUtilisateur, date: string, c: Creneau) =>
    e.jours.find((j) => j.date === date)?.plan.repas.find((m) => m.creneau === c)?.recetteId;

  it('assurer avant réglages → 409 profil_absent, rien n\'est écrit', async () => {
    const { a, h } = await nouvelUtilisateur();
    const r = await appeler(h, { action: 'assurer' });
    expect(r.status).toBe(409);
    expect(r.corps).toEqual({ erreur: 'profil_absent', details: [] });
    attendreCors(r.entetes);
    expect(await etatEnBase(a)).toBeNull();
  });

  it('réglages → 200 et 7 jours ; puis assurer → les mêmes jours ; un second assurer n\'écrit rien', async () => {
    const { a, h, jwts } = await nouvelUtilisateur();
    const r = await appeler(h, { action: 'reglages', ...saisieA() });
    expect(r.status).toBe(200);
    attendreCors(r.entetes);
    expect(r.entetes.get('content-type')).toContain('application/json');
    const jours = r.corps.jours as JourStocke[];
    expect(jours.map((j) => j.date)).toEqual(SEMAINE);
    expect(r.corps.avertissements).toBeInstanceOf(Array);
    expect(r.corps.achatsEnPlus).toBeInstanceOf(Array);
    expect(jwts).toEqual(['jwt-a']);

    const r2 = await appeler(h, { action: 'assurer' });
    expect(r2.status).toBe(200);
    expect(recettes(r2.corps.jours as JourStocke[])).toEqual(recettes(jours));
    // 09 h à Paris : le petit-déjeuner de 07:30 est figé « mangé » par l'appel suivant.
    expect((r2.corps.jours as JourStocke[])[0]!.plan.repas.find((m) => m.creneau === 'petit_dejeuner')?.statut).toBe('mange');
    const enBase = (await etatEnBase(a))!;
    expect(r2.corps.jours).toEqual(enBase.jours.filter((j) => j.date >= J0));

    const v = await version(a);
    const r3 = await appeler(h, { action: 'assurer' });
    expect(r3.status).toBe(200);
    expect(r3.corps.jours).toEqual(r2.corps.jours);
    expect(await version(a)).toBe(v);
  });

  it('le chemin utilisateur ne désigne jamais un autre utilisateur (p_utilisateur absent)', async () => {
    const utilisateursDemandes: (string | undefined)[] = [];
    const { h } = await nouvelUtilisateur((d) => ({
      ...d,
      chargerEtat: (du, au, u) => { utilisateursDemandes.push(u); return d.chargerEtat(du, au, u); },
      enregistrer: (e, u) => { utilisateursDemandes.push(u); return d.enregistrer(e, u); },
    }));
    expect((await appeler(h, { action: 'reglages', ...saisieA(), utilisateur: randomUUID() })).status).toBe(200);
    expect((await appeler(h, { action: 'assurer', utilisateur: randomUUID() })).status).toBe(200);
    expect(utilisateursDemandes.length).toBeGreaterThanOrEqual(3);
    expect(utilisateursDemandes.every((u) => u === undefined)).toBe(true);
  });

  it('autre_chose sur le dîner du jour → 200, recette changée, horizon cohérent, un seul retour', async () => {
    const { a, h } = await nouvelUtilisateur();
    await appeler(h, { action: 'reglages', ...saisieA() });
    const avant = recetteDe((await etatEnBase(a))!, J0, 'diner');
    const r = await appeler(h, { action: 'autre_chose', date: J0, creneau: 'diner' });
    expect(r.status).toBe(200);
    const apres = (await etatEnBase(a))!;
    expect(recetteDe(apres, J0, 'diner')).not.toBe(avant);
    expect(recetteDe({ jours: r.corps.jours } as EtatUtilisateur, J0, 'diner')).toBe(recetteDe(apres, J0, 'diner'));
    const { h: horizon, historique } = horizonEtHistorique(apres, J0);
    expect(verifierHorizon(horizon, historique)).toEqual([]);
    expect(apres.retours).toEqual([{ recetteId: avant, date: J0, type: 'autre_chose' }]);
  });

  it('jour passé ou hors horizon → 409, rien n\'est écrit', async () => {
    const { a, h } = await nouvelUtilisateur();
    await appeler(h, { action: 'reglages', ...saisieA() });
    await appeler(h, { action: 'assurer' });
    const avant = await etatEnBase(a);
    const passe = await appeler(h, { action: 'autre_chose', date: '2026-12-06', creneau: 'diner' });
    expect(passe.status).toBe(409);
    expect(passe.corps).toEqual({ erreur: 'jour_passe', details: [] });
    const loin = await appeler(h, { action: 'regenerer', date: '2026-12-20' });
    expect(loin.status).toBe(409);
    expect(loin.corps.erreur).toBe('jour_hors_horizon');
    const statut = await appeler(h, { action: 'statut', date: '2026-12-05', creneau: 'diner', statut: 'mange' });
    expect(statut.corps.erreur).toBe('jour_passe');
    expect(await etatEnBase(a)).toEqual(avant);
  });

  it('statut avec kcal: -5 → 400 ; mangé ailleurs à 900 → 200 et ajustement enregistré', async () => {
    const { a, h } = await nouvelUtilisateur();
    await appeler(h, { action: 'reglages', ...saisieA() });
    const v = await version(a);
    const refuse = await appeler(h, { action: 'statut', date: J0, creneau: 'dejeuner', statut: 'mange_ailleurs', kcal: -5 });
    expect(refuse.status).toBe(400);
    expect(refuse.corps.erreur).toBe('requete_invalide');
    expect(await version(a)).toBe(v);
    const ok = await appeler(h, { action: 'statut', date: J0, creneau: 'dejeuner', statut: 'mange_ailleurs', kcal: 900 });
    expect(ok.status).toBe(200);
    const jour = (await etatEnBase(a))!.jours.find((j) => j.date === J0)!;
    expect(jour.ajustements.mangeAilleurs).toEqual({ dejeuner: 900 });
    expect(jour.plan.repas.find((m) => m.creneau === 'dejeuner')?.statut).toBe('mange_ailleurs');
  });

  it('statut prevu accepté', async () => {
    const { a, h } = await nouvelUtilisateur();
    await appeler(h, { action: 'reglages', ...saisieA() });
    expect((await appeler(h, { action: 'statut', date: J0, creneau: 'diner', statut: 'desactive' })).status).toBe(200);
    const r = await appeler(h, { action: 'statut', date: J0, creneau: 'diner', statut: 'prevu' });
    expect(r.status).toBe(200);
    const jour = (await etatEnBase(a))!.jours.find((j) => j.date === J0)!;
    expect(jour.ajustements.desactives).toEqual([]);
    expect(jour.plan.repas.find((m) => m.creneau === 'diner')?.statut).toBe('prevu');
  });

  it('réglages invalides → 400 avec toutes les raisons ; la version en base est inchangée', async () => {
    const { a, h } = await nouvelUtilisateur();
    await appeler(h, { action: 'reglages', ...saisieA() });
    const v = await version(a);
    const s = saisieA();
    const r = await appeler(h, {
      action: 'reglages', ...s,
      profil: { ...s.profil, repartition: { ...s.profil.repartition, diner: s.profil.repartition.diner + 10 } },
      reglages: { ...s.reglages, horizonJours: 8, heureNotification: '25:00', fuseau: 'Mars/Olympus' },
    });
    expect(r.status).toBe(400);
    expect(r.corps.erreur).toBe('reglages_invalides');
    const details = r.corps.details as string[];
    expect(details.length).toBeGreaterThanOrEqual(4);
    expect(details.some((m) => m.startsWith('répartition'))).toBe(true);
    expect(details.some((m) => m.includes('horizonJours'))).toBe(true);
    expect(details.some((m) => m.includes('heureNotification'))).toBe(true);
    expect(details.some((m) => m.includes('fuseau'))).toBe(true);
    expect(await version(a)).toBe(v);
  });

  it('retour : like → 200 et enregistré ; recette inconnue → 400', async () => {
    const { a, h } = await nouvelUtilisateur();
    await appeler(h, { action: 'reglages', ...saisieA() });
    const recetteId = recetteDe((await etatEnBase(a))!, J0, 'diner')!;
    expect((await appeler(h, { action: 'retour', recetteId, type: 'like' })).status).toBe(200);
    expect((await etatEnBase(a))!.retours).toEqual([{ recetteId, date: J0, type: 'like' }]);
    const r = await appeler(h, { action: 'retour', recetteId: 'recette-inexistante', type: 'like' });
    expect(r.status).toBe(400);
    expect(r.corps).toEqual({ erreur: 'requete_invalide', details: ['recette inconnue : recette-inexistante'] });
  });

  it('retour retrait_exclusion accepté : 200 et enregistré en base après l\'exclusion', async () => {
    const { a, h } = await nouvelUtilisateur();
    await appeler(h, { action: 'reglages', ...saisieA() });
    const recetteId = recetteDe((await etatEnBase(a))!, J0, 'diner')!;
    expect((await appeler(h, { action: 'retour', recetteId, type: 'exclusion' })).status).toBe(200);
    const r = await appeler(h, { action: 'retour', recetteId, type: 'retrait_exclusion' });
    expect(r.status).toBe(200);
    expect((await etatEnBase(a))!.retours).toEqual([
      { recetteId, date: J0, type: 'exclusion' }, { recetteId, date: J0, type: 'retrait_exclusion' },
    ]);
  });

  it('I-3 : liste d\'exclusion invalide → 400 reglages_invalides avec un message dédié, rien n\'est enregistré', async () => {
    const { a, h } = await nouvelUtilisateur();
    const s = saisieA();
    const { famillesExclues: _f, ...sansFamilles } = s.preferences;
    const cas: [unknown, string][] = [
      [{ ...s.preferences, famillesExclues: 'poisson' }, 'famillesExclues doit être une liste de chaînes'],
      [{ ...s.preferences, famillesExclues: ['noix'] }, 'famille exclue inconnue : noix'],
      [sansFamilles, 'famillesExclues doit être une liste de chaînes'],
      [{ ...s.preferences, ingredientsExclus: ['cacahuetes-typo'] }, 'ingrédient exclu inconnu : cacahuetes-typo'],
    ];
    const verifierRefus = async () => {
      for (const [preferences, message] of cas) {
        const r = await appeler(h, { action: 'reglages', ...s, preferences });
        expect(r.status, message).toBe(400);
        expect(r.corps).toEqual({ erreur: 'reglages_invalides', details: [message] });
      }
    };
    await verifierRefus(); // premier lancement : aucun profil n'est créé
    expect(await etatEnBase(a)).toBeNull();
    await appeler(h, { action: 'reglages', ...saisieA() });
    const avant = await etatEnBase(a);
    await verifierRefus();
    expect(await etatEnBase(a)).toEqual(avant);
  });

  it('cibleManuelleKcal: null → 200 ; le profil enregistré n\'a plus de cible manuelle', async () => {
    const { a, h } = await nouvelUtilisateur();
    const s = saisieA();
    expect((await appeler(h, { action: 'reglages', ...s, profil: { ...s.profil, cibleManuelleKcal: 3000 } })).status).toBe(200);
    const profil = async () => (await db.query<{ p: Record<string, unknown> }>('select profil as p from public.profil where utilisateur_id = $1', [a])).rows[0]!.p;
    expect((await profil()).cibleManuelleKcal).toBe(3000);
    const r = await appeler(h, { action: 'reglages', ...s, profil: { ...s.profil, cibleManuelleKcal: null } });
    expect(r.status).toBe(200);
    expect('cibleManuelleKcal' in await profil()).toBe(false);
    expect(await profil()).toEqual(s.profil);
  });

  it('courses puis courses_faites → les jours de la plage sont approvisionnés en base', async () => {
    const { a, h } = await nouvelUtilisateur();
    await appeler(h, { action: 'reglages', ...saisieA() });
    const c = await appeler(h, { action: 'courses', du: '2026-12-08', au: '2026-12-09' });
    expect(c.status).toBe(200);
    expect(Object.keys(c.corps).sort()).toEqual(['budgetSemaineEur', 'liste', 'listeId']);
    expect(c.corps.budgetSemaineEur).toBeNull();
    expect(c.corps.listeId).toMatch(/^[0-9a-f-]{36}$/);
    const liste = c.corps.liste as { du: string; au: string; lignes: unknown[] };
    expect([liste.du, liste.au]).toEqual(['2026-12-08', '2026-12-09']);
    expect(liste.lignes.length).toBeGreaterThan(0);
    expect((await etatEnBase(a))!.listeOuverte).toEqual({ id: c.corps.listeId, du: '2026-12-08', au: '2026-12-09' });
    const encore = await appeler(h, { action: 'courses', du: '2026-12-08', au: '2026-12-09' });
    expect(encore.corps.listeId).toBe(c.corps.listeId);

    const f = await appeler(h, { action: 'courses_faites' });
    expect(f.status).toBe(200);
    const etat = (await etatEnBase(a))!;
    expect(etat.jours.map((j) => [j.date, j.approvisionne])).toEqual(SEMAINE.map((d) => [d, d === '2026-12-08' || d === '2026-12-09']));
    expect(etat.listeOuverte).toBeNull();
    expect(etat.ingredientsAchetes.length).toBeGreaterThan(0);
    expect((await appeler(h, { action: 'courses_faites' })).corps.erreur).toBe('liste_absente');
  });

  it('courses sans dates : la semaine de courses, avec le budget de la semaine', async () => {
    const { h } = await nouvelUtilisateur();
    const s = saisieA();
    await appeler(h, { action: 'reglages', ...s, profil: { ...s.profil, budgetSemaineEur: 60 } });
    const c = await appeler(h, { action: 'courses' });
    expect(c.status).toBe(200);
    expect(c.corps.budgetSemaineEur).toBe(60);
    const liste = c.corps.liste as { du: string; au: string; totalEur: number };
    expect([liste.du, liste.au]).toEqual(['2026-12-07', '2026-12-13']);
    expect(liste.totalEur).toBeGreaterThan(0);
  });

  it('courses faites sur la semaine → assurer planifie la suivante, relue en entier : un second assurer n\'écrit rien', async () => {
    const { a, h } = await nouvelUtilisateur();
    await appeler(h, { action: 'reglages', ...saisieA() });
    await appeler(h, { action: 'courses' });
    expect((await appeler(h, { action: 'courses_faites' })).status).toBe(200);
    const r = await appeler(h, { action: 'assurer' });
    expect(r.status).toBe(200);
    const quinzaine = [...SEMAINE, '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
    expect((r.corps.jours as JourStocke[]).map((j) => j.date)).toEqual(quinzaine);
    const enBase = (await etatEnBase(a))!;
    expect(enBase.jours.map((j) => [j.date, j.approvisionne])).toEqual(quinzaine.map((d) => [d, d <= '2026-12-13']));
    const v = await version(a);
    const r2 = await appeler(h, { action: 'assurer' });
    expect(r2.corps.jours).toEqual(r.corps.jours);
    expect(await version(a)).toBe(v);
  });

  it('réglages avec un budget de la semaine trop bas → plan complet et budget_semaine_depasse', async () => {
    const { h } = await nouvelUtilisateur();
    const s = saisieA();
    const r = await appeler(h, { action: 'reglages', ...s, profil: { ...s.profil, budgetSemaineEur: 10 } });
    expect(r.status).toBe(200);
    expect((r.corps.jours as JourStocke[]).map((j) => j.date)).toEqual(SEMAINE);
    expect((r.corps.avertissements as string[]).filter((x) => x.startsWith('budget_semaine_depasse:'))).toHaveLength(1);
  });

  it('courses : du après au → 400', async () => {
    const { h } = await nouvelUtilisateur();
    await appeler(h, { action: 'reglages', ...saisieA() });
    const r = await appeler(h, { action: 'courses', du: '2026-12-09', au: '2026-12-08' });
    expect(r.status).toBe(400);
    expect(r.corps.erreur).toBe('requete_invalide');
  });

  it('conflit rejoué : la version bouge une fois entre chargement et enregistrement → réussite au second essai', async () => {
    let bousculer = false;
    let chargements = 0;
    let enregistrements = 0;
    const { a, h } = await nouvelUtilisateur((d) => ({
      ...d,
      chargerEtat: (du, au, u) => { chargements++; return d.chargerEtat(du, au, u); },
      enregistrer: async (e, u) => {
        enregistrements++;
        if (bousculer) {
          bousculer = false;
          await db.query('update public.profil set version = version + 1 where utilisateur_id = $1', [a]);
        }
        return d.enregistrer(e, u);
      },
    }));
    await appeler(h, { action: 'reglages', ...saisieA() });
    const avant = (await etatEnBase(a))!;
    [bousculer, chargements, enregistrements] = [true, 0, 0];
    const r = await appeler(h, { action: 'autre_chose', date: J0, creneau: 'diner' });
    expect(r.status).toBe(200);
    expect([chargements, enregistrements]).toEqual([2, 2]);
    const apres = (await etatEnBase(a))!;
    expect(apres.version).toBe(avant.version + 2);
    expect(recetteDe(apres, J0, 'diner')).not.toBe(recetteDe(avant, J0, 'diner'));
    expect(apres.retours.filter((x) => x.type === 'autre_chose')).toHaveLength(1);
  });

  it('conflit persistant : 409 conflit après 2 essais, rien d\'autre n\'est écrit', async () => {
    let bousculer = false;
    let enregistrements = 0;
    const { a, h } = await nouvelUtilisateur((d) => ({
      ...d,
      enregistrer: async (e, u) => {
        if (bousculer) {
          enregistrements++;
          await db.query('update public.profil set version = version + 1 where utilisateur_id = $1', [a]);
        }
        return d.enregistrer(e, u);
      },
    }));
    await appeler(h, { action: 'reglages', ...saisieA() });
    const avant = (await etatEnBase(a))!;
    bousculer = true;
    const r = await appeler(h, { action: 'autre_chose', date: J0, creneau: 'diner' });
    expect(r.status).toBe(409);
    expect(r.corps).toEqual({ erreur: 'conflit' });
    attendreCors(r.entetes);
    expect(enregistrements).toBe(2);
    expect((await etatEnBase(a))!).toEqual({ ...avant, version: avant.version + 2 });
  });

  it('assurer : la réponse porte suivi (objectif protéines) et progres (bilan en cours)', async () => {
    const { h } = await nouvelUtilisateur();
    const reglages = await appeler(h, { action: 'reglages', ...saisieA() });
    expect(reglages.corps).toMatchObject({ suivi: { aujourdhui: J0, fringales: [], ecarts: [], objectifProteinesG: 96 } });
    const r = await appeler(h, { action: 'assurer' });
    expect(r.status).toBe(200);
    expect(Object.keys(r.corps).sort()).toEqual(['achatsEnPlus', 'avertissements', 'jours', 'progres', 'suivi']);
    const suivi = r.corps.suivi as Record<string, unknown>;
    const progres = r.corps.progres as Record<string, unknown>;
    expect(suivi.objectifProteinesG).toBe(96);
    expect(progres.objectif).toBeNull();
    expect((progres.bilanEnCours as { du: string }).du).toBe(J0);
  });

  it('pesée, fringale, écart et annulation : 200, réponse de plan avec suivi et progres, écrits en base', async () => {
    const { a, h } = await nouvelUtilisateur();
    await appeler(h, { action: 'reglages', ...saisieA() });
    const jours = (await etatEnBase(a))!.jours;

    const pesee = await appeler(h, { action: 'pesee', date: J0, poidsKg: 79.46 });
    expect(pesee.status).toBe(200);
    expect((pesee.corps.progres as { pesees: unknown[] }).pesees).toEqual([{ date: J0, poidsKg: 79.5 }]);
    expect((await appeler(h, { action: 'pesee', date: '2026-11-30', poidsKg: 80 })).corps.erreur).toBe('jour_passe');

    const fringale = await appeler(h, { action: 'fringale', date: J0, moments: ['soir'] });
    expect(fringale.status).toBe(200);
    expect((fringale.corps.suivi as { fringales: unknown[] }).fringales).toEqual([{ date: J0, moments: ['soir'] }]);

    const ecart = await appeler(h, { action: 'ecart', taille: 'moyen' });
    expect(ecart.status).toBe(200);
    expect((ecart.corps.suivi as { ecarts: unknown[] }).ecarts).toEqual([{ id: `${J0}:1`, date: J0, taille: 'moyen' }]);
    expect((ecart.corps.progres as { bilanEnCours: { ecarts: unknown } }).bilanEnCours.ecarts).toEqual({ petit: 0, moyen: 1, gros: 0 });

    const enBase = (await etatEnBase(a))!;
    expect(enBase.pesees).toEqual([{ date: J0, poidsKg: 79.5 }]);
    expect(enBase.fringales).toEqual([{ date: J0, moments: ['soir'] }]);
    expect(enBase.ecarts).toEqual([{ id: `${J0}:1`, date: J0, taille: 'moyen' }]);
    expect(recettes(enBase.jours)).toEqual(recettes(jours));

    const annule = await appeler(h, { action: 'ecart_annuler', id: `${J0}:1` });
    expect(annule.status).toBe(200);
    expect((annule.corps.suivi as { ecarts: unknown[] }).ecarts).toEqual([]);
    expect((await etatEnBase(a))!.ecarts).toEqual([]);
    expect((await appeler(h, { action: 'ecart_annuler', id: `${J0}:1` })).corps.erreur).toBe('repas_absent');

    const supprimee = await appeler(h, { action: 'pesee', date: J0, poidsKg: null });
    expect(supprimee.status).toBe(200);
    expect((await etatEnBase(a))!.pesees).toEqual([]);
  });

  it('objectif puis objectif_fin : 200, profil, ajustement de départ et vue de Progrès', async () => {
    const { a, h } = await nouvelUtilisateur();
    await appeler(h, { action: 'reglages', ...saisieA() });
    expect((await appeler(h, { action: 'objectif', poidsViseKg: 85, rythmeKgSemaine: 0.5 })).status).toBe(400);

    const r = await appeler(h, { action: 'objectif', poidsViseKg: 72, rythmeKgSemaine: 0.5 });
    expect(r.status).toBe(200);
    const progres = r.corps.progres as { objectif: Record<string, unknown>; ajustements: unknown[] };
    expect(progres.objectif).toMatchObject({ poidsViseKg: 72, rythmeKgSemaine: 0.5, poidsDepartKg: 80, dateDepart: J0, etat: 'actif' });
    expect(progres.ajustements).toHaveLength(1);
    expect((r.corps.suivi as { objectifProteinesG: number }).objectifProteinesG).toBe(115);
    const enBase = (await etatEnBase(a))!;
    expect(enBase.profil.objectif).toBe('perte');
    expect(enBase.profil.objectifPoids).toEqual({ poidsViseKg: 72, rythmeKgSemaine: 0.5, poidsDepartKg: 80, dateDepart: J0 });
    expect(enBase.ajustementsCible).toEqual([{
      date: J0, ancienneKcal: 2760, nouvelleKcal: enBase.profil.cibleManuelleKcal, raison: 'depart', penteKgSemaine: null, rythmeKgSemaine: 0.5,
    }]);

    const fin = await appeler(h, { action: 'objectif_fin' });
    expect(fin.status).toBe(200);
    expect((fin.corps.progres as { objectif: unknown }).objectif).toBeNull();
    const apres = (await etatEnBase(a))!;
    expect(apres.profil).toEqual(PROFIL_A);
    expect(apres.ajustementsCible).toHaveLength(1);
  });

  it('état chargé sans les listes du suivi (ancienne migration) : complété, 200', async () => {
    const { h } = await nouvelUtilisateur((d) => ({
      ...d,
      chargerEtat: async (du, au, u) => {
        const e = await d.chargerEtat(du, au, u);
        if (!e) return e;
        const { pesees: _p, fringales: _f, ecarts: _e, ajustementsCible: _a, ...ancien } = e;
        return ancien as EtatUtilisateur;
      },
    }));
    expect((await appeler(h, { action: 'reglages', ...saisieA() })).status).toBe(200);
    const r = await appeler(h, { action: 'assurer' });
    expect(r.status).toBe(200);
    expect(r.corps.suivi).toMatchObject({ fringales: [], ecarts: [] });
    expect((await appeler(h, { action: 'pesee', date: J0, poidsKg: 80 })).status).toBe(200);
  });

  it('jeton de l\'utilisateur refusé par la base → 401', async () => {
    const h = gestionnaire({ depotUtilisateur: () => depotPglite(db, { role: 'authenticated', sub: null }) });
    const r = await appeler(h, { action: 'assurer' });
    expect(r.status).toBe(401);
    expect(r.corps).toEqual({ erreur: 'non_authentifie' });
  });
});

/** Base neuve avec l'utilisateur A et son profil (comme à la Task 13), jeton de tâches lu dans Vault en `postgres`. */
function contexteTaches() {
  const c = {
    db: undefined as unknown as PGlite,
    a: '',
    jeton: '',
    instant: MAINTENANT,
    envois: [] as { endpoint: string; message: MessagePush }[],
  };
  /** Service push simulé : 410 pour les abonnements « expire », 201 sinon. */
  const servicePush = (async (url: string | URL | Request) =>
    new Response(null, { status: String(url).includes('expire') ? 410 : 201 })) as typeof fetch;
  const h = (): Gestionnaire => gestionnaire({
    maintenant: () => c.instant,
    depotService: () => depotPglite(c.db, { role: 'service_role' }),
    depotUtilisateur: () => depotPglite(c.db, { role: 'authenticated', sub: c.a }),
    // L'envoi réel (chiffrement compris) s'exécute ; seul le service push est simulé.
    envoyer: (abo, message, cles, sujet) => {
      c.envois.push({ endpoint: abo.endpoint, message });
      return envoyerPush(abo, message, cles, sujet, servicePush);
    },
  });
  const tache = (action: string, entetes: Record<string, string> = { 'x-jeton-taches': c.jeton }) => appeler(h(), { action }, entetes);
  const dates = async (): Promise<string[]> =>
    (await c.db.query<{ d: string }>('select date::text as d from public.plan_jour where utilisateur_id = $1 order by date', [c.a]))
      .rows.map((r) => r.d);
  const vapid = async (): Promise<{ name: string; secret: string }[]> =>
    (await c.db.query<{ name: string; secret: string }>(`select name, secret from vault.secrets where name like 'vapid_%' order by name`)).rows;

  beforeAll(async () => {
    c.db = await baseDeTest({ donnees: true });
    c.a = await creerUtilisateur(c.db, randomUUID());
    await c.db.query('insert into public.profil (utilisateur_id, profil, preferences, reglages) values ($1, $2, $3, $4)', [
      c.a, JSON.stringify(PROFIL_A), JSON.stringify(PREFS_A), JSON.stringify(REGLAGES_DEFAUT),
    ]);
    c.jeton = (await c.db.query<{ s: string }>(`select secret as s from vault.secrets where name = 'jeton_taches'`)).rows[0]!.s;
  }, 60_000);
  afterAll(async () => {
    await c.db.close();
  });
  return { c, h, tache, dates, vapid };
}

/** Abonnement au format du navigateur (clés ECDH valides) pour que le chiffrement réel s'exécute. */
async function abonnement(endpoint: string): Promise<AbonnementPush> {
  const b64 = (o: Uint8Array) => Buffer.from(o).toString('base64url');
  const paire = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return {
    endpoint,
    p256dh: b64(new Uint8Array(await crypto.subtle.exportKey('raw', paire.publicKey))),
    auth: b64(crypto.getRandomValues(new Uint8Array(16))),
  };
}

describe('tâches : jeton et nuit (PGlite, données réelles)', () => {
  const { c, tache, dates, vapid } = contexteTaches();

  it('mauvais jeton, jeton vide → 401 ; avec un jeton, le chemin utilisateur n\'est jamais pris', async () => {
    for (const j of ['mauvais', '']) {
      const r = await tache('nuit', { 'x-jeton-taches': j, Authorization: 'Bearer jwt-a' });
      expect(r.status, j).toBe(401);
      expect(r.corps).toEqual({ erreur: 'non_authentifie' });
      attendreCors(r.entetes);
    }
    const actionUtilisateur = await tache('assurer', { 'x-jeton-taches': c.jeton, Authorization: 'Bearer jwt-a' });
    expect(actionUtilisateur.status).toBe(400);
    expect(await dates()).toEqual([]);
    expect(await vapid()).toEqual([]);
  });

  it('nuit → le plan de A est créé (aujourd\'hui avant midi, demain après), les clés VAPID existent', async () => {
    c.instant = MAINTENANT; // 09 h à Paris
    const r = await tache('nuit');
    expect(r.status).toBe(200);
    expect(r.corps).toEqual({ traites: 1, erreurs: 0 });
    expect(await dates()).toEqual(SEMAINE);
    const cles = await vapid();
    expect(cles.map((x) => x.name)).toEqual(['vapid_privee', 'vapid_publique']);

    c.instant = new Date('2026-12-07T20:00:00Z'); // 21 h à Paris : horizon à partir de demain
    expect((await tache('nuit')).corps).toEqual({ traites: 1, erreurs: 0 });
    expect(await dates()).toEqual([...SEMAINE, '2026-12-14']);
    expect(await vapid()).toEqual(cles);
  });

  it('une erreur sur un utilisateur n\'arrête pas les autres ; le journal ne cite ni l\'erreur ni l\'utilisateur', async () => {
    const service = depotPglite(c.db, { role: 'service_role' });
    const fantome = randomUUID();
    const journal: string[] = [];
    const r = await appeler(gestionnaire({
      maintenant: () => MAINTENANT,
      depotService: () => ({
        ...service,
        utilisateurs: async () => [fantome, ...(await service.utilisateurs())],
        chargerEtat: (du, au, u) => (u === fantome ? Promise.reject(new Error('panne')) : service.chargerEtat(du, au, u)),
      }),
      journal: (m) => journal.push(m),
    }), { action: 'nuit' }, { 'x-jeton-taches': c.jeton });
    expect(r.status).toBe(200);
    expect(r.corps).toEqual({ traites: 1, erreurs: 1 });
    expect(journal).toHaveLength(1);
    expect(journal[0]).not.toContain('panne');
    expect(journal[0]).not.toContain(fantome);
  });
});

describe('tâches : matin (PGlite, données réelles)', () => {
  const { c, tache, dates } = contexteTaches();

  it('matin à 06:35Z : horizon assuré, 2 envois, l\'abonnement expiré est supprimé ; un second matin n\'envoie rien', async () => {
    for (const endpoint of ['https://push.exemple.test/ok', 'https://push.exemple.test/expire']) {
      const abo = await abonnement(endpoint);
      await c.db.query('insert into public.abonnement_push (utilisateur_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)', [
        c.a, abo.endpoint, abo.p256dh, abo.auth,
      ]);
    }
    c.instant = new Date('2026-12-07T06:35:00Z');
    const r = await tache('matin');
    expect(r.status).toBe(200);
    expect(r.corps).toEqual({ traites: 1, erreurs: 0 });
    expect(await dates()).toEqual(SEMAINE);
    expect(c.envois.map((e) => e.endpoint).sort()).toEqual(['https://push.exemple.test/expire', 'https://push.exemple.test/ok']);
    const { message } = c.envois[0]!;
    expect(message.url).toBe('/?jour=2026-12-07');
    expect(message.titre).toMatch(/^Aujourd'hui : ≈ /);
    expect(message.corps).toContain('Dîner · ');
    const restants = await c.db.query<{ endpoint: string }>('select endpoint from public.abonnement_push where utilisateur_id = $1', [c.a]);
    expect(restants.rows.map((x) => x.endpoint)).toEqual(['https://push.exemple.test/ok']);
    const notifie = await c.db.query<{ d: string }>('select derniere_notification::text as d from public.profil where utilisateur_id = $1', [c.a]);
    expect(notifie.rows[0]!.d).toBe('2026-12-07');
    expect((await c.db.query(`select 1 from vault.secrets where name like 'vapid_%'`)).rows).toHaveLength(2);

    c.envois.length = 0;
    c.instant = new Date('2026-12-07T06:40:00Z');
    expect((await tache('matin')).corps).toEqual({ traites: 0, erreurs: 0 });
    expect(c.envois).toEqual([]);
  });
});

describe('matin et petit-déjeuner : un repas est « passé » une heure après son heure (C19, I-2)', () => {
  const { c, h, tache } = contexteTaches();
  const petitDej = async () => {
    const { du, au } = fenetreChargement(J0);
    const etat = (await depotPglite(c.db, { role: 'service_role' }).chargerEtat(du, au, c.a))!;
    return etat.jours.find((j) => j.date === J0)!.plan.repas.find((m) => m.creneau === 'petit_dejeuner')!;
  };

  it('plan fait la nuit, matin à 07:30 (heure de Paris) : le résumé liste le petit-déjeuner, encore prévu', async () => {
    const abo = await abonnement('https://push.exemple.test/ok');
    await c.db.query('insert into public.abonnement_push (utilisateur_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)', [
      c.a, abo.endpoint, abo.p256dh, abo.auth,
    ]);
    c.instant = new Date('2026-12-07T02:00:00Z'); // 03 h à Paris : la nuit planifie à partir d'aujourd'hui
    expect((await tache('nuit')).corps).toEqual({ traites: 1, erreurs: 0 });
    c.instant = new Date('2026-12-07T06:30:00Z'); // 07:30 à Paris : notification et petit-déjeuner par défaut
    expect((await tache('matin')).corps).toEqual({ traites: 1, erreurs: 0 });
    expect(c.envois).toHaveLength(1);
    expect(c.envois[0]!.message.corps.split('\n')[0]).toMatch(/^Petit-déj · /);
    expect((await petitDej()).statut).toBe('prevu');
  });

  it('« Autre chose » sur le petit-déjeuner : possible à 08:00, figé à 08:31', async () => {
    const avant = (await petitDej()).recetteId;
    c.instant = new Date('2026-12-07T07:00:00Z'); // 08:00 à Paris
    const r = await appeler(h(), { action: 'autre_chose', date: J0, creneau: 'petit_dejeuner' });
    expect(r.status).toBe(200);
    expect(r.corps.avertissements).not.toContain('repas_non_modifiable:petit_dejeuner');
    const remplace = await petitDej();
    expect(remplace.recetteId).not.toBe(avant);
    expect(remplace.statut).toBe('prevu');

    c.instant = new Date('2026-12-07T07:31:00Z'); // 08:31 à Paris
    const fige = await appeler(h(), { action: 'autre_chose', date: J0, creneau: 'petit_dejeuner' });
    expect(fige.status).toBe(200);
    expect(fige.corps.avertissements).toEqual(['repas_non_modifiable:petit_dejeuner']);
    expect(await petitDej()).toEqual({ ...remplace, statut: 'mange' });
  });
});

describe('tâches : dépôt simulé', () => {
  it('nuit : clés VAPID enregistrées entre-temps par une autre exécution → relues, aucune erreur', async () => {
    const lectures: unknown[] = [];
    const generees: unknown[] = [];
    const existantes = { publique: 'pub-existante', privee: 'priv-existante' };
    const service = new Proxy({
      verifierJetonTaches: async (j: string) => j === 'bon',
      chargerReference: async () => referenceReelle(),
      utilisateurs: async () => [],
      clesVapid: async () => { lectures.push(lectures.length === 0 ? null : existantes); return lectures.at(-1); },
      enregistrerClesVapid: async () => false,
    } as unknown as Depot, { get: (cible, nom) => Reflect.get(cible, nom) ?? (() => { throw new Error(`inattendu : ${String(nom)}`); }) });
    const h = gestionnaire({
      depotService: () => service,
      genererCles: async () => { const c = { publique: 'pub-neuve', privee: 'priv-neuve' }; generees.push(c); return c; },
    });
    const r = await appeler(h, { action: 'nuit' }, { 'x-jeton-taches': 'bon' });
    expect(r.corps).toEqual({ traites: 0, erreurs: 0 });
    expect(generees).toHaveLength(1);
    expect(lectures).toEqual([null, existantes]);
  });

  it('un envoi qui lève et une suppression qui échoue n\'empêchent ni les autres envois ni le marquage', async () => {
    const appels: string[] = [];
    const journal: string[] = [];
    const U = randomUUID();
    const service: Depot = {
      chargerReference: async () => referenceReelle(),
      chargerEtat: async () => etatVide(),
      enregistrer: async () => { appels.push('enregistrer'); return { version: 1, listeId: null }; },
      verifierJetonTaches: async (j) => j === 'bon',
      utilisateurs: async () => [U],
      notificationsDues: async () => [{ utilisateur: U, date: J0 }],
      marquerNotifie: async (u, date) => { appels.push(`marquer ${u === U} ${date}`); },
      abonnements: async () => ['leve', 'expire', 'ok'].map((n) => ({ endpoint: `https://push.exemple.test/${n}`, p256dh: 'p', auth: 'a' })),
      supprimerAbonnement: async () => { throw new Error('base indisponible'); },
      clesVapid: async () => ({ publique: 'pub', privee: 'priv' }),
      enregistrerClesVapid: async () => false,
    };
    const h = gestionnaire({
      maintenant: () => new Date('2026-12-07T06:35:00Z'),
      depotService: () => service,
      envoyer: async (abo) => {
        appels.push(`envoi ${abo.endpoint.slice(abo.endpoint.lastIndexOf('/') + 1)}`);
        if (abo.endpoint.endsWith('leve')) throw new Error('boom');
        return abo.endpoint.endsWith('expire') ? 'expiree' : 'envoyee';
      },
      journal: (m) => journal.push(m),
    });
    const r = await appeler(h, { action: 'matin' }, { 'x-jeton-taches': 'bon' });
    expect(r.corps).toEqual({ traites: 1, erreurs: 0 });
    expect(appels).toEqual(['enregistrer', 'envoi leve', 'envoi expire', 'envoi ok', 'marquer true 2026-12-07']);
    expect(journal).toEqual(['tâche matin : push_echec:exception', 'tâche matin : suppression d\'un abonnement expiré — Error']);
    expect(journal.join('\n')).not.toContain('indisponible');
    expect(journal.join('\n')).not.toContain('boom');
  });

  it('M-2 : un envoi refusé (403, 503) est journalisé par classe de statut, sans endpoint, clé ni utilisateur', async () => {
    const journal: string[] = [];
    const appels: string[] = [];
    const U = randomUUID();
    const cles = await genererClesVapid();
    const abos = await Promise.all(['refuse-403', 'panne-503', 'ok'].map((n) => abonnement(`https://push.exemple.test/${n}`)));
    const service = {
      chargerReference: async () => referenceReelle(),
      chargerEtat: async () => etatVide(),
      enregistrer: async () => ({ version: 1, listeId: null }),
      notificationsDues: async () => [{ utilisateur: U, date: J0 }],
      marquerNotifie: async () => { appels.push('marquer'); },
      abonnements: async () => abos,
      clesVapid: async () => cles,
      verifierJetonTaches: async (j: string) => j === 'bon',
    } as unknown as Depot;
    /** Service push simulé : le statut est lu dans l'endpoint. */
    const servicePush = (async (url: string | URL | Request) => {
      const statut = /-(\d{3})$/.exec(String(url))?.[1];
      return new Response(null, { status: statut ? Number(statut) : 201 });
    }) as typeof fetch;
    const h = gestionnaire({
      maintenant: () => new Date('2026-12-07T06:35:00Z'),
      depotService: () => service,
      envoyer: (abo, message, c, sujet) => envoyerPush(abo, message, c, sujet, servicePush),
      journal: (m) => journal.push(m),
    });
    const r = await appeler(h, { action: 'matin' }, { 'x-jeton-taches': 'bon' });
    expect(r.corps).toEqual({ traites: 1, erreurs: 0 });
    expect(appels).toEqual(['marquer']);
    expect(journal).toEqual(['tâche matin : push_echec:4xx', 'tâche matin : push_echec:5xx']);
    const texte = journal.join('\n');
    for (const secret of [U, cles.privee, cles.publique, 'push.exemple.test', ...abos.flatMap((a) => [a.p256dh, a.auth])]) {
      expect(texte).not.toContain(secret);
    }
  });
});
