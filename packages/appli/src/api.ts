/**
 * Client de la fonction serveur `cuisine` (POST /functions/v1/cuisine), avec le jeton de session et la clé publiable.
 */
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import type { Creneau, MomentFringale, Preferences, Profil, Retour, TailleEcart, VueProgres } from '@cuisine/core';
import { CLE_PUBLIABLE, URL_SUPABASE } from './config.ts';
import { sansReseau } from './reseau.ts';
import { supabase } from './supabase.ts';
import type { JourStocke, ListeCourses, Reglages, SuiviJour } from './types.ts';

export type ActionCuisine =
  | { action: 'assurer' } | { action: 'autre_chose'; date: string; creneau: Creneau }
  | { action: 'regenerer'; date: string }
  | { action: 'statut'; date: string; creneau: Creneau; statut: 'mange' | 'mange_ailleurs' | 'desactive' | 'prevu'; kcal?: number | null }
  | { action: 'reglages'; profil: Profil; preferences: Preferences; reglages: Reglages }
  | { action: 'retour'; recetteId: string; type: Retour['type'] }
  | { action: 'courses'; du?: string; au?: string } | { action: 'courses_faites' }
  | { action: 'pesee'; date: string; poidsKg: number | null }
  | { action: 'fringale'; date: string; moments: MomentFringale[] }
  | { action: 'ecart'; taille: TailleEcart } | { action: 'ecart_annuler'; id: string }
  | { action: 'objectif'; poidsViseKg: number; rythmeKgSemaine: number } | { action: 'objectif_fin' };

export interface ReponsePlan {
  jours: JourStocke[]; avertissements: string[]; achatsEnPlus: string[];
  /** Suivi du jour et vue de Progrès : absents d'un plan gardé sur le téléphone avant leur arrivée. */
  suivi?: SuiviJour; progres?: VueProgres;
}
export interface ReponseCourses {
  listeId: string | null; liste: ListeCourses;
  /**
   * Budget courses de la semaine du profil, `null` s'il n'est pas réglé. Absent d'une réponse d'un serveur d'avant ce
   * réglage, ou d'une liste gardée sur le téléphone avant lui.
   */
  budgetSemaineEur?: number | null;
}

/**
 * Échec d'une action. `statut` : le statut HTTP, ou 0 sans réseau. `code` : celui du serveur (`profil_absent`,
 * `jour_passe`, `reglages_invalides`…), ou `hors_ligne`, `non_authentifie`, `reponse_invalide`.
 */
export class ErreurApi extends Error {
  constructor(readonly statut: number, readonly code: string, readonly details: string[] = []) {
    super(code);
    this.name = 'ErreurApi';
  }
}

const ADRESSE = `${URL_SUPABASE}/functions/v1/cuisine`;
const horsLigne = (): ErreurApi => new ErreurApi(0, 'hors_ligne');

/**
 * Session refusée : elle est retirée de l'appareil, ce qui émet `SIGNED_OUT` et ramène l'appli à l'écran de connexion
 * (App.tsx écoute onAuthStateChange). Jamais d'exception de plus : l'appelant reçoit seulement l'ErreurApi(401).
 */
async function nonAuthentifie(): Promise<ErreurApi> {
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // déjà déconnecté : rien à faire
  }
  return new ErreurApi(401, 'non_authentifie');
}

/**
 * Jeton de la session gardée ; une session expirée qu'on ne peut pas rafraîchir faute de réseau reste gardée.
 * Le téléphone se sait hors ligne : `hors_ligne` tout de suite. `getSession()` attendrait sinon les réessais de
 * rafraîchissement d'un jeton expiré (~25 s), et l'action avec lui.
 */
async function jetonActuel(): Promise<string> {
  if (sansReseau()) throw horsLigne();
  const { data, error } = await supabase.auth.getSession();
  if (data.session) return data.session.access_token;
  if (error && isAuthRetryableFetchError(error)) throw horsLigne();
  throw await nonAuthentifie();
}

async function envoyer(a: ActionCuisine, jeton: string): Promise<Response> {
  try {
    return await fetch(ADRESSE, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jeton}`, apikey: CLE_PUBLIABLE, 'Content-Type': 'application/json' },
      body: JSON.stringify(a),
    });
  } catch {
    throw horsLigne();
  }
}

/** Corps JSON de la réponse ; undefined s'il n'est pas du JSON (page d'erreur d'une passerelle, par exemple). */
async function lireCorps(r: Response): Promise<unknown> {
  try {
    return await r.json();
  } catch (e) {
    if (e instanceof SyntaxError) return undefined;
    throw horsLigne(); // connexion coupée pendant la lecture
  }
}

function erreurDuCorps(statut: number, corps: unknown): ErreurApi {
  const c = typeof corps === 'object' && corps !== null ? (corps as Record<string, unknown>) : {};
  const code = typeof c.erreur === 'string' ? c.erreur : 'reponse_invalide';
  const details = Array.isArray(c.details) && c.details.every((d) => typeof d === 'string') ? (c.details as string[]) : [];
  return new ErreurApi(statut, code, details);
}

/**
 * Lance une action et renvoie la réponse du serveur. Un 401 rafraîchit la session puis rejoue l'action une seule
 * fois ; un second refus donne ErreurApi(401, 'non_authentifie') et renvoie à la connexion. Sans réseau :
 * ErreurApi(0, 'hors_ligne'). Une erreur du serveur `{ erreur, details }` donne ErreurApi(statut, erreur, details).
 */
export async function appelerCuisine<T>(a: ActionCuisine): Promise<T> {
  let reponse = await envoyer(a, await jetonActuel());
  if (reponse.status === 401) {
    const { data, error } = await supabase.auth.refreshSession();
    if (error && isAuthRetryableFetchError(error)) throw horsLigne();
    if (error || !data.session) throw await nonAuthentifie();
    reponse = await envoyer(a, data.session.access_token);
    if (reponse.status === 401) throw await nonAuthentifie();
  }
  const corps = await lireCorps(reponse);
  if (!reponse.ok) throw erreurDuCorps(reponse.status, corps);
  if (corps === undefined) throw new ErreurApi(reponse.status, 'reponse_invalide');
  return corps as T;
}

/**
 * Phrase pour une erreur d'une action de suivi (pesée, objectif…) ; undefined pour un 401 (l'appli revient seule à la
 * connexion). Jamais de reproche.
 */
export function messageErreurSuivi(e: unknown): string | undefined {
  if (!(e instanceof ErreurApi)) return 'Le serveur ne répond pas comme prévu. Réessaie dans un instant.';
  if (e.statut === 401) return undefined;
  switch (e.code) {
    case 'hors_ligne': return 'Il faut du réseau pour ça';
    case 'jour_passe': return 'Cette pesée est trop ancienne pour être corrigée.';
    case 'requete_invalide': return "Le serveur n'a pas accepté cette saisie. Vérifie les valeurs, ou relance l'appli.";
    default: return 'Le serveur ne répond pas comme prévu. Réessaie dans un instant.';
  }
}
