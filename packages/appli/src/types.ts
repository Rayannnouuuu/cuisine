/**
 * Types du contrat de la fonction `cuisine`. Ceux du serveur sont importés pour les types seulement (effacés à la
 * construction) : une seule définition, pas de copie qui pourrait diverger.
 */
export type { JourStocke, Reglages } from '@cuisine/serveur';
export type {
  Creneau, Ingredient, LigneCourses, LigneRecette, ListeCourses, Preferences, Profil, Retour,
} from '@cuisine/core';
import type { Ecart, Fringale } from '@cuisine/core';

/** Suivi du jour que porte chaque réponse de plan (forme du serveur, `cas-suivi.ts`). */
export interface SuiviJour { aujourdhui: string; fringales: Fringale[]; ecarts: Ecart[]; objectifProteinesG: number }
