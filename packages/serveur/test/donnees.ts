import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lireEtValider } from '../../../scripts/donnees.ts';
import { PREFS_A, PROFIL_A } from '../../../scripts/profils.ts';
import { REGLAGES_DEFAUT } from '../src/etat.ts';
import type { EtatUtilisateur, Reference } from '../src/etat.ts';
import type { Preferences, Profil } from '@cuisine/core';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

let cache: Reference | undefined;
/** Données réelles de data/ en Reference (lues une fois). */
export function referenceReelle(): Reference {
  if (!cache) {
    const d = lireEtValider(racine);
    cache = { ingredients: [...d.ings.values()], recettes: d.recettes, accompagnements: d.accompagnements };
  }
  return cache;
}

export function etatVide(profil: Profil = PROFIL_A, preferences: Preferences = PREFS_A): EtatUtilisateur {
  return {
    version: 0, profil: structuredClone(profil), preferences: structuredClone(preferences),
    reglages: structuredClone(REGLAGES_DEFAUT), retours: [], prixUtilisateur: {}, jours: [], preparations: [],
    ingredientsAchetes: [], listeOuverte: null, pesees: [], fringales: [], ecarts: [], ajustementsCible: [],
  };
}
