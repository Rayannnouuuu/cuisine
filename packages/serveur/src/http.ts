import { ajouterJours, CRENEAUX, creerRng, RYTHMES } from '@cuisine/core';
import type { Creneau, MomentFringale, Retour, RythmePerte, TailleEcart } from '@cuisine/core';
import { assurerHorizon, autreChose, changerStatut, figerRepasPasses, regenerer } from './cas-plan.ts';
import { listeDeCourses, marquerCoursesFaites } from './cas-courses.ts';
import { appliquerReglages, enregistrerRetour } from './cas-reglages.ts';
import type { Saisie } from './cas-reglages.ts';
import {
  ajouterEcart, annulerEcart, controlerCible, enregistrerPesee, fixerObjectif, MOMENTS_FRINGALE, repondreFringale,
  TAILLES_ECART, terminerObjectif, vueSuivi,
} from './cas-suivi.ts';
import { ErreurAuth, ErreurConflit, ErreurDepot } from './depot.ts';
import type { Depot } from './depot.ts';
import { aEcrire, differences } from './differences.ts';
import { completerEtat, ErreurMetier, fenetreChargement, REGLAGES_DEFAUT } from './etat.ts';
import type { CodeErreur, EtatUtilisateur, Reference, Resultat } from './etat.ts';
import { envoyerPush, genererClesVapid } from './push.ts';
import type { AbonnementPush, ClesVapid, EnvoiPush, IssuePush, MessagePush } from './push.ts';
import { resumeDuJour } from './resume.ts';
import { dateLocale, heureLocale } from './temps.ts';

export interface Dependances {
  maintenant(): Date;
  graine(): number;
  depotUtilisateur(jwt: string): Depot;
  depotService(): Depot;
  /** Sujet VAPID : SUPABASE_URL. */
  sujetVapid: string;
  /** Injectable pour les tests (envoyerPush par défaut) ; une issue seule, sans statut, est acceptée. */
  envoyer?: (a: AbonnementPush, m: MessagePush, cles: ClesVapid, sujet: string) => Promise<IssuePush | EnvoiPush>;
  genererCles?: typeof genererClesVapid;
  /** Journal des erreurs internes : seulement des noms et des codes, jamais un message ni une pile. */
  journal?: (message: string) => void;
}

export const ENTETES_CORS: Readonly<Record<string, string>> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/** Réponse JSON portant toujours les en-têtes CORS. */
export function reponseJson(status: number, corps: unknown, entetes: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corps), {
    status, headers: { ...ENTETES_CORS, 'Content-Type': 'application/json; charset=utf-8', ...entetes },
  });
}

type Statut = 'mange' | 'mange_ailleurs' | 'desactive' | 'prevu';
type Action =
  | { action: 'assurer' }
  | { action: 'autre_chose'; date: string; creneau: Creneau }
  | { action: 'regenerer'; date: string }
  | { action: 'statut'; date: string; creneau: Creneau; statut: Statut; kcal: number | null | undefined }
  | { action: 'reglages'; saisie: Saisie }
  | { action: 'retour'; recetteId: string; type: Retour['type'] }
  | { action: 'courses'; du: string | undefined; au: string | undefined }
  | { action: 'courses_faites' }
  | { action: 'pesee'; date: string; poidsKg: number | null }
  | { action: 'fringale'; date: string; moments: MomentFringale[] }
  | { action: 'ecart'; taille: TailleEcart }
  | { action: 'ecart_annuler'; id: string }
  | { action: 'objectif'; poidsViseKg: number; rythmeKgSemaine: RythmePerte }
  | { action: 'objectif_fin' };

const ACTIONS_UTILISATEUR = [
  'assurer', 'autre_chose', 'regenerer', 'statut', 'reglages', 'retour', 'courses', 'courses_faites',
  'pesee', 'fringale', 'ecart', 'ecart_annuler', 'objectif', 'objectif_fin',
];
const ACTIONS_TACHES = ['nuit', 'matin'];
const STATUTS: readonly Statut[] = ['mange', 'mange_ailleurs', 'desactive', 'prevu'];
const TYPES_RETOUR: readonly Retour['type'][] = [
  'like', 'dislike', 'autre_chose', 'favori', 'retrait_favori', 'exclusion', 'retrait_exclusion',
];
const CODES_409: readonly CodeErreur[] = ['profil_absent', 'jour_passe', 'jour_hors_horizon', 'repas_absent', 'liste_absente'];
const ESSAIS = 2;

const objet = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const nombre = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Date réelle au format YYYY-MM-DD (le 30 février est refusé). */
function dateValide(x: unknown): x is string {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const t = Date.parse(`${x}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === x;
}

/** Valide le corps d'une action utilisateur ; lève `requete_invalide` avec toutes les raisons (réglages : voir appliquerReglages). */
function lireAction(c: Record<string, unknown>): Action {
  const e: string[] = [];
  const date = (champ: string, facultatif = false): string | undefined => {
    const v = c[champ];
    if (facultatif && v === undefined) return undefined;
    if (!dateValide(v)) e.push(`${champ} : date YYYY-MM-DD attendue`);
    return v as string;
  };
  const creneau = (): Creneau => {
    if (!CRENEAUX.includes(c.creneau as Creneau)) e.push(`creneau inconnu : ${String(c.creneau)}`);
    return c.creneau as Creneau;
  };
  let a: Action;
  switch (c.action) {
    case 'assurer':
    case 'courses_faites':
    case 'objectif_fin':
      a = { action: c.action };
      break;
    case 'autre_chose':
      a = { action: 'autre_chose', date: date('date')!, creneau: creneau() };
      break;
    case 'regenerer':
      a = { action: 'regenerer', date: date('date')! };
      break;
    case 'statut': {
      a = { action: 'statut', date: date('date')!, creneau: creneau(), statut: c.statut as Statut, kcal: c.kcal as number | null | undefined };
      if (!STATUTS.includes(c.statut as Statut)) e.push(`statut inconnu : ${String(c.statut)}`);
      const k = c.kcal;
      if (k !== undefined && k !== null && !(typeof k === 'number' && Number.isFinite(k) && k >= 0)) {
        e.push('kcal : nombre positif ou nul attendu');
      }
      break;
    }
    case 'reglages':
      // validée par appliquerReglages, avec la référence (ingrédients connus), avant toute écriture
      a = { action: 'reglages', saisie: { profil: c.profil, preferences: c.preferences, reglages: c.reglages } as Saisie };
      break;
    case 'retour':
      if (typeof c.recetteId !== 'string' || c.recetteId === '') e.push('recetteId attendu');
      if (!TYPES_RETOUR.includes(c.type as Retour['type'])) e.push(`type de retour inconnu : ${String(c.type)}`);
      a = { action: 'retour', recetteId: c.recetteId as string, type: c.type as Retour['type'] };
      break;
    case 'courses':
      a = { action: 'courses', du: date('du', true), au: date('au', true) };
      break;
    case 'pesee':
      // null : la pesée du jour est supprimée ; bornes et arrondi : enregistrerPesee
      if (c.poidsKg !== null && !nombre(c.poidsKg)) e.push('poidsKg : nombre (kg) ou null attendu');
      a = { action: 'pesee', date: date('date')!, poidsKg: c.poidsKg as number | null };
      break;
    case 'fringale':
      if (!Array.isArray(c.moments)) e.push('moments : liste attendue');
      else for (const m of c.moments) if (!MOMENTS_FRINGALE.includes(m as MomentFringale)) e.push(`moment inconnu : ${String(m)}`);
      a = { action: 'fringale', date: date('date')!, moments: c.moments as MomentFringale[] };
      break;
    case 'ecart':
      if (!TAILLES_ECART.includes(c.taille as TailleEcart)) e.push(`taille inconnue : ${String(c.taille)}`);
      a = { action: 'ecart', taille: c.taille as TailleEcart };
      break;
    case 'ecart_annuler':
      if (typeof c.id !== 'string' || c.id === '') e.push('id attendu');
      a = { action: 'ecart_annuler', id: c.id as string };
      break;
    case 'objectif':
      if (!nombre(c.poidsViseKg)) e.push('poidsViseKg : nombre (kg) attendu');
      if (!RYTHMES.includes(c.rythmeKgSemaine as RythmePerte)) e.push(`rythmeKgSemaine : ${RYTHMES.join(', ')} kg par semaine`);
      a = { action: 'objectif', poidsViseKg: c.poidsViseKg as number, rythmeKgSemaine: c.rythmeKgSemaine as RythmePerte };
      break;
    default:
      throw new ErreurMetier('requete_invalide', ['action inconnue']);
  }
  if (e.length > 0) throw new ErreurMetier('requete_invalide', e);
  return a;
}

/** Rejoue `f` sur un conflit de version (au plus ESSAIS essais). */
async function avecRejeu<T>(f: () => Promise<T>): Promise<T> {
  for (let essai = 1; ; essai++) {
    try {
      return await f();
    } catch (e) {
      if (!(e instanceof ErreurConflit) || essai >= ESSAIS) throw e;
    }
  }
}

/** Nom et code d'une erreur, sans son message (sauf ErreurDepot, dont le message est construit sans donnée). */
function decrire(e: unknown): string {
  if (e instanceof ErreurDepot) return `${e.name} (${e.message})`;
  if (e instanceof ErreurMetier) return `${e.name} (${e.code})`;
  return e instanceof Error ? e.name : typeof e;
}

/** Ligne de journal d'un envoi en échec (M-2) : la classe de statut seule, jamais l'endpoint, une clé ni l'utilisateur. */
const echecPush = (statut: number | undefined): string =>
  `tâche matin : push_echec:${statut === undefined ? 'exception' : `${Math.floor(statut / 100)}xx`}`;

export function creerGestionnaire(d: Dependances): (req: Request) => Promise<Response> {
  const envoyer = d.envoyer ?? envoyerPush;
  const genererCles = d.genererCles ?? genererClesVapid;
  const journal = d.journal ?? (() => {});

  /** Enregistre seulement s'il y a quelque chose à écrire (une action sans effet ne fait pas monter la version). */
  async function enregistrer(depot: Depot, avant: EtatUtilisateur | null, apres: EtatUtilisateur, utilisateur?: string) {
    const e = differences(avant, apres);
    return aEcrire(e) ? { ecritures: e, resultat: await depot.enregistrer(e, utilisateur) } : { ecritures: e, resultat: null };
  }

  /** Charger, figer, cas d'usage, differences, enregistrer : une tentative d'une action utilisateur. */
  async function tenter(depot: Depot, a: Action): Promise<unknown> {
    const maintenant = d.maintenant();
    const graine = d.graine();
    const rng = creerRng(graine);
    const fabriqueRng = () => creerRng(graine); // essais de planifierSemaine rejoués à l'identique
    const { du, au } = fenetreChargement(dateLocale(maintenant, REGLAGES_DEFAUT.fuseau));
    const [ref, charge] = await Promise.all([depot.chargerReference(), depot.chargerEtat(du, au).then(completerEtat)]);
    const etat = charge && figerRepasPasses(charge, maintenant);
    const aujourdhui = dateLocale(maintenant, etat?.reglages.fuseau ?? REGLAGES_DEFAUT.fuseau);

    if (a.action === 'reglages') {
      return repondre(depot, charge, appliquerReglages(etat, ref, aujourdhui, a.saisie, rng, fabriqueRng), aujourdhui);
    }
    if (!etat) throw new ErreurMetier('profil_absent');
    switch (a.action) {
      case 'assurer':
        return repondre(depot, charge, assurerHorizon(etat, ref, aujourdhui, rng, fabriqueRng), aujourdhui);
      case 'autre_chose':
        return repondre(depot, charge, autreChose(etat, ref, aujourdhui, a.date, a.creneau, rng), aujourdhui);
      case 'regenerer':
        return repondre(depot, charge, regenerer(etat, ref, aujourdhui, a.date, rng), aujourdhui);
      case 'statut':
        return repondre(depot, charge, changerStatut(etat, ref, aujourdhui, a.date, a.creneau, a.statut, a.kcal, rng, maintenant), aujourdhui);
      case 'retour':
        return repondre(depot, charge, enregistrerRetour(etat, ref, aujourdhui, { recetteId: a.recetteId, type: a.type }, rng), aujourdhui);
      case 'courses_faites':
        return repondre(depot, charge, marquerCoursesFaites(etat, ref, aujourdhui), aujourdhui);
      case 'pesee':
        return repondre(depot, charge, enregistrerPesee(etat, aujourdhui, a.date, a.poidsKg), aujourdhui);
      case 'fringale':
        return repondre(depot, charge, repondreFringale(etat, aujourdhui, a.date, a.moments), aujourdhui);
      case 'ecart':
        return repondre(depot, charge, ajouterEcart(etat, aujourdhui, a.taille), aujourdhui);
      case 'ecart_annuler':
        return repondre(depot, charge, annulerEcart(etat, aujourdhui, a.id), aujourdhui);
      case 'objectif': {
        const o = { poidsViseKg: a.poidsViseKg, rythmeKgSemaine: a.rythmeKgSemaine };
        return repondre(depot, charge, fixerObjectif(etat, ref, aujourdhui, o, rng, fabriqueRng), aujourdhui);
      }
      case 'objectif_fin':
        return repondre(depot, charge, terminerObjectif(etat, ref, aujourdhui, rng, fabriqueRng), aujourdhui);
      case 'courses': {
        const r = listeDeCourses(etat, ref, aujourdhui, a.du, a.au);
        const { ecritures, resultat } = await enregistrer(depot, charge, r.etat);
        const listeId = (ecritures.liste ? resultat?.listeId : null) ?? r.etat.listeOuverte?.id ?? null;
        return { listeId, liste: r.liste, budgetSemaineEur: etat.profil.budgetSemaineEur ?? null };
      }
    }
  }

  /** Réponse de plan de toutes les actions : jours à partir d'aujourd'hui, avec le suivi du jour et la vue de Progrès. */
  async function repondre(depot: Depot, avant: EtatUtilisateur | null, r: Resultat, aujourdhui: string): Promise<unknown> {
    await enregistrer(depot, avant, r.etat);
    const jours = r.etat.jours.filter((j) => j.date >= aujourdhui).sort((x, y) => x.date.localeCompare(y.date));
    return { jours, avertissements: r.avertissements, achatsEnPlus: r.achatsEnPlus, ...vueSuivi(r.etat, aujourdhui) };
  }

  async function assurerClesVapid(service: Depot): Promise<ClesVapid> {
    const existantes = await service.clesVapid();
    if (existantes) return existantes;
    const neuves = await genererCles();
    if (await service.enregistrerClesVapid(neuves)) return neuves;
    // Une autre exécution les a enregistrées entre-temps : on relit celles qui font foi.
    const relues = await service.clesVapid();
    if (!relues) throw new ErreurDepot('clés VAPID introuvables après enregistrement');
    return relues;
  }

  /**
   * Au nom des tâches : charge, fige, assure l'horizon et enregistre ; rend l'état final.
   * La nuit, le contrôle de la cible du lundi (§6.4) passe d'abord, à la date locale du jour ; puis l'horizon part du
   * lendemain quand il est midi passé à l'heure locale. Le matin, l'horizon part d'aujourd'hui.
   */
  async function assurerPour(service: Depot, ref: Reference, utilisateur: string, maintenant: Date, tache: 'nuit' | 'matin') {
    return avecRejeu(async () => {
      const { du, au } = fenetreChargement(dateLocale(maintenant, REGLAGES_DEFAUT.fuseau));
      const charge = completerEtat(await service.chargerEtat(du, au, utilisateur));
      if (!charge) return null;
      const fige = figerRepasPasses(charge, maintenant);
      const { fuseau } = fige.reglages;
      const aujourdhui = dateLocale(maintenant, fuseau);
      const debut = tache === 'nuit' && heureLocale(maintenant, fuseau) >= '12:00' ? ajouterJours(aujourdhui, 1) : aujourdhui;
      const graine = d.graine();
      const etat = tache === 'nuit' ? controlerCible(fige, ref, aujourdhui, creerRng(graine), () => creerRng(graine)).etat : fige;
      const r = assurerHorizon(etat, ref, debut, creerRng(graine), () => creerRng(graine));
      await enregistrer(service, charge, r.etat, utilisateur);
      return r.etat;
    });
  }

  async function nuit(service: Depot): Promise<{ traites: number; erreurs: number }> {
    const maintenant = d.maintenant();
    const ref = await service.chargerReference();
    let traites = 0;
    let erreurs = 0;
    for (const u of await service.utilisateurs()) {
      try {
        await assurerPour(service, ref, u, maintenant, 'nuit');
        traites++;
      } catch (e) {
        erreurs++;
        journal(`tâche nuit : échec pour un utilisateur — ${decrire(e)}`);
      }
    }
    try {
      await assurerClesVapid(service);
    } catch (e) {
      erreurs++;
      journal(`tâche nuit : clés VAPID — ${decrire(e)}`);
    }
    return { traites, erreurs };
  }

  async function matin(service: Depot): Promise<{ traites: number; erreurs: number }> {
    const maintenant = d.maintenant();
    const dues = await service.notificationsDues(maintenant);
    let traites = 0;
    let erreurs = 0;
    if (dues.length === 0) return { traites, erreurs };
    const ref = await service.chargerReference();
    const cles = await assurerClesVapid(service);
    for (const { utilisateur, date } of dues) {
      try {
        const etat = await assurerPour(service, ref, utilisateur, maintenant, 'matin');
        if (!etat) continue;
        const message = { ...resumeDuJour(etat.jours.find((j) => j.date === date), ref), url: `/?jour=${date}` };
        for (const abonnement of await service.abonnements(utilisateur)) {
          let envoi: EnvoiPush;
          try {
            const r = await envoyer(abonnement, message, cles, d.sujetVapid);
            envoi = typeof r === 'string' ? { issue: r } : r;
          } catch {
            envoi = { issue: 'echec' }; // sans statut : classé « exception »
          }
          if (envoi.issue === 'echec') journal(echecPush(envoi.statut));
          if (envoi.issue !== 'expiree') continue;
          // Un abonnement expiré qu'on ne parvient pas à supprimer le sera au prochain matin : les autres sont servis.
          await service.supprimerAbonnement(utilisateur, abonnement.endpoint)
            .catch((e: unknown) => journal(`tâche matin : suppression d'un abonnement expiré — ${decrire(e)}`));
        }
        await service.marquerNotifie(utilisateur, date);
        traites++;
      } catch (e) {
        erreurs++;
        journal(`tâche matin : échec pour un utilisateur — ${decrire(e)}`);
      }
    }
    return { traites, erreurs };
  }

  async function traiter(req: Request): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: ENTETES_CORS });
    if (req.method !== 'POST') return reponseJson(405, { erreur: 'methode_non_permise' }, { Allow: 'POST, OPTIONS' });
    let corps: unknown;
    try {
      corps = JSON.parse(await req.text());
    } catch {
      return reponseJson(400, { erreur: 'requete_invalide', details: ['corps JSON attendu'] });
    }
    if (!objet(corps)) return reponseJson(400, { erreur: 'requete_invalide', details: ['objet JSON attendu'] });

    // Jeton de tâches présent (même vide) : seul ce chemin est possible, jamais celui de l'utilisateur.
    const jeton = req.headers.get('x-jeton-taches');
    if (jeton !== null) {
      const service = d.depotService();
      if (!(await service.verifierJetonTaches(jeton))) return reponseJson(401, { erreur: 'non_authentifie' });
      if (corps.action === 'nuit') return reponseJson(200, await nuit(service));
      if (corps.action === 'matin') return reponseJson(200, await matin(service));
      return reponseJson(400, { erreur: 'requete_invalide', details: ['action inconnue'] });
    }

    if (!ACTIONS_UTILISATEUR.includes(corps.action as string)) {
      const raison = ACTIONS_TACHES.includes(corps.action as string) ? 'action réservée aux tâches' : 'action inconnue';
      return reponseJson(400, { erreur: 'requete_invalide', details: [raison] });
    }
    const jwt = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
    if (!jwt) return reponseJson(401, { erreur: 'non_authentifie' });
    const action = lireAction(corps);
    const depot = d.depotUtilisateur(jwt);
    return reponseJson(200, await avecRejeu(() => tenter(depot, action)));
  }

  return async (req) => {
    try {
      return await traiter(req);
    } catch (e) {
      if (e instanceof ErreurMetier) {
        return reponseJson(CODES_409.includes(e.code) ? 409 : 400, { erreur: e.code, details: e.details });
      }
      if (e instanceof ErreurAuth) return reponseJson(401, { erreur: 'non_authentifie' });
      if (e instanceof ErreurConflit) return reponseJson(409, { erreur: 'conflit' });
      journal(`erreur interne — ${decrire(e)}`);
      return reponseJson(500, { erreur: 'interne' });
    }
  };
}
