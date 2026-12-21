import { ajouterJours } from '@cuisine/core';
import type {
  Accompagnement, AjustementCible, AjustementsJour, Creneau, Ecart, Fringale, Ingredient, Pesee, PlanJour, Preferences,
  Preparation, Profil, Recette, Retour,
} from '@cuisine/core';

export interface Reglages {
  fuseau: string; horizonJours: number; heureNotification: string;          // 'HH:MM'
  heuresRepas: Record<Creneau, string>; notificationsActives: boolean;
}
export const REGLAGES_DEFAUT: Reglages = {
  fuseau: 'Europe/Paris', horizonJours: 4, heureNotification: '07:30',
  heuresRepas: { petit_dejeuner: '07:30', dejeuner: '12:30', collation: '16:30', diner: '19:30' },
  notificationsActives: true,
};
export const FENETRE_HISTORIQUE_JOURS = 14;

export interface JourStocke { date: string; plan: PlanJour; ajustements: AjustementsJour; approvisionne: boolean }
export interface ListeOuverte { id: string | null; du: string; au: string }
export interface EtatUtilisateur {
  version: number; profil: Profil; preferences: Preferences; reglages: Reglages;
  retours: Retour[]; prixUtilisateur: Record<string, number>;
  jours: JourStocke[]; preparations: Preparation[]; ingredientsAchetes: string[];
  listeOuverte: ListeOuverte | null;
  /** Suivi (charger_etat) : pesées et ajustements de cible depuis le début ; fringales et écarts de la fenêtre chargée. */
  pesees: Pesee[]; fringales: Fringale[]; ecarts: Ecart[]; ajustementsCible: AjustementCible[];
  /** Transitoire : posé par marquerCoursesFaites, jamais chargé. */
  listeFaite?: { id: string | null; du: string; au: string; ingredientsAchetes: string[] };
}
export interface Reference { ingredients: Ingredient[]; recettes: Recette[]; accompagnements: Accompagnement[] }
export interface Ecritures {
  versionAttendue: number;
  profil?: { profil: Profil; preferences: Preferences; reglages: Reglages };
  retours: Retour[]; jours: JourStocke[]; preparations: Preparation[]; preparationsSupprimees: string[];
  liste?: { id: string | null; du: string; au: string; faite: boolean; ingredientsAchetes: string[] };
  /** Pesées et fringales : remplacées par date ; écarts : par id ; ajustements : ajoutés (jamais modifiés). */
  pesees: Pesee[]; peseesSupprimees: string[]; fringales: Fringale[]; ecarts: Ecart[]; ecartsSupprimes: string[];
  ajustementsCible: AjustementCible[];
}
/**
 * État chargé par une base d'avant la migration du suivi (déploiement : migration puis fonction) ou par un dépôt qui
 * ne les renvoie pas : listes du suivi absentes → [].
 */
export function completerEtat(e: EtatUtilisateur | null): EtatUtilisateur | null {
  if (!e) return null;
  return {
    ...e, pesees: e.pesees ?? [], fringales: e.fringales ?? [], ecarts: e.ecarts ?? [], ajustementsCible: e.ajustementsCible ?? [],
  };
}

export interface Resultat { etat: EtatUtilisateur; avertissements: string[]; achatsEnPlus: string[] }
export type CodeErreur = 'profil_absent' | 'jour_passe' | 'jour_hors_horizon' | 'repas_absent'
  | 'liste_absente' | 'reglages_invalides' | 'requete_invalide';
export class ErreurMetier extends Error {
  constructor(readonly code: CodeErreur, readonly details: string[] = []) {
    super(code);
    this.name = 'ErreurMetier';
  }
}

/** La semaine de courses (fenetreCourses) commence au plus tard ce nombre de jours après aujourd'hui. */
export const AVANCE_MAX_COURSES_JOURS = 7;
/**
 * Jours chargés après aujourd'hui : tout jour que assurerHorizon peut stocker, sinon il serait replanifié et écrasé.
 * La semaine de courses finit au plus tard à aujourd'hui + AVANCE_MAX_COURSES_JOURS + 6 ; + 1 pour la tâche de nuit
 * (horizon à partir de demain) et + 1 pour un fuseau en avance d'un jour sur Paris (fenêtre prise à la date de Paris).
 */
const JOURS_CHARGES_APRES = AVANCE_MAX_COURSES_JOURS + 6 + 2;

/** Fenêtre chargée par charger_etat : [aujourdhui − 14, aujourdhui + 15]. */
export function fenetreChargement(aujourdhui: string): { du: string; au: string } {
  return { du: ajouterJours(aujourdhui, -FENETRE_HISTORIQUE_JOURS), au: ajouterJours(aujourdhui, JOURS_CHARGES_APRES) };
}
