// Profils A (utilisateur réel d'amorçage) et B (végétarienne, sans four, petits budgets) des critères d'acceptation.
// Partagés entre scripts/valider-donnees.ts (couverture --strict) et packages/core/test/acceptation.test.ts.
import { REPARTITION_DEFAUT } from '../packages/core/src/repartition.ts';
import { TEMPS_MAX_DEFAUT } from '../packages/core/src/validation.ts';
import type { Materiel, Preferences, Profil } from '../packages/core/src/types.ts';

const TOUT_MATERIEL: Materiel[] = ['four', 'micro_ondes', 'airfryer', 'mixeur', 'plaques', 'cuiseur_riz'];

export const PROFIL_A: Profil = {
  sexe: 'homme', age: 30, tailleCm: 180, poidsKg: 80, activite: 'moderee', objectif: 'maintien',
  repartition: { ...REPARTITION_DEFAUT },
  budgets: { petit_dejeuner: 5, dejeuner: 5, collation: 5, diner: 5 },
};
export const PREFS_A: Preferences = {
  regime: 'aucun', famillesExclues: ['poisson', 'fruits_de_mer'], ingredientsExclus: [], ingredientsAimes: [], cuisinesPreferees: [],
  tempsMaxMin: TEMPS_MAX_DEFAUT, materiel: TOUT_MATERIEL, joursDejeunerEmporte: [1, 2, 3, 4, 5],
  restes: { actif: true, portionsParCuisson: 2, conservationMaxJours: 3 }, varieteJours: 7, varieteJoursFavori: 4,
};
export const PROFIL_B: Profil = {
  sexe: 'femme', age: 30, tailleCm: 165, poidsKg: 60, activite: 'legere', objectif: 'maintien',
  repartition: { ...REPARTITION_DEFAUT },
  budgets: { petit_dejeuner: 1.2, dejeuner: 3, collation: 0.8, diner: 3 },
};
export const PREFS_B: Preferences = {
  regime: 'vegetarien', famillesExclues: ['fruits_a_coque'], ingredientsExclus: [], ingredientsAimes: [], cuisinesPreferees: [],
  tempsMaxMin: TEMPS_MAX_DEFAUT, materiel: TOUT_MATERIEL.filter((m) => m !== 'four'), joursDejeunerEmporte: [],
  restes: { actif: false, portionsParCuisson: 2, conservationMaxJours: 3 }, varieteJours: 7, varieteJoursFavori: 4,
};
