/**
 * Bibliothèque de recettes (§4.8) : recherche, filtres et fiche à la portion de base. Fonctions pures, sur les
 * recettes de la référence (`chargerReference`) et l'état favori / exclu (`etatRecettes.ts`).
 */
import { evaluerRecette, scoreSatiete } from '@cuisine/core';
import type { Creneau, Ingredient, Recette, RepasPlanifie } from '@cuisine/core';
import { majuscule } from './affichage.ts';
import type { EtatRecettes } from './etatRecettes.ts';

export type VueRecettes = 'toutes' | 'favoris' | 'exclues';

export interface FiltresRecettes {
  texte: string;
  creneau: Creneau | null;
  /** Temps total (préparation + cuisson) maximal, en minutes. */
  tempsMax: number | null;
  etiquette: string | null;
  vue: VueRecettes;
}

export const FILTRES_VIDES: FiltresRecettes = { texte: '', creneau: null, tempsMax: null, etiquette: null, vue: 'toutes' };

/** Minuscules, sans accents ; « œ » et « æ » s'écrivent « oe » et « ae » (« boeuf » trouve « bœuf »). */
export const normaliser = (s: string): string =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr-FR').replaceAll('œ', 'oe').replaceAll('æ', 'ae');

export const tempsTotal = (r: Recette): number => r.tempsPreparationMin + r.tempsCuissonMin;

const triParNom = (a: Recette, b: Recette): number => a.nom.localeCompare(b.nom, 'fr');

/**
 * Recettes de la vue choisie qui passent tous les filtres, triées par nom. La recherche porte sur le nom : chaque mot
 * saisi doit s'y trouver, sans tenir compte des accents ni de la casse. Vue « toutes » : sans les exclues ; vue
 * « favoris » : les favoris non exclus (une recette exclue n'est jamais proposée) ; vue « exclues » : les exclues.
 */
export function filtrerRecettes(recettes: readonly Recette[], f: FiltresRecettes, etat: EtatRecettes): Recette[] {
  const mots = normaliser(f.texte).split(/\s+/).filter((m) => m !== '');
  return recettes
    .filter((r) => {
      const exclue = etat.exclues.has(r.id);
      if (f.vue === 'exclues' ? !exclue : exclue) return false;
      if (f.vue === 'favoris' && !etat.favoris.has(r.id)) return false;
      if (f.creneau !== null && !r.creneaux.includes(f.creneau)) return false;
      if (f.tempsMax !== null && tempsTotal(r) > f.tempsMax) return false;
      if (f.etiquette !== null && !r.etiquettes.includes(f.etiquette)) return false;
      const nom = normaliser(r.nom);
      return mots.every((m) => nom.includes(m));
    })
    .sort(triParNom);
}

/** Étiquettes présentes dans les recettes, triées, sans doublon (proposées en filtre). */
export function etiquettesDe(recettes: readonly Recette[]): string[] {
  return [...new Set(recettes.flatMap((r) => r.etiquettes))].sort((a, b) => a.localeCompare(b, 'fr'));
}

const LIBELLES_ETIQUETTES: Readonly<Record<string, string>> = {
  decouverte: 'Découverte', rapide: 'Rapide', riche_fibres: 'Riche en fibres', riche_proteines: 'Riche en protéines',
  plaisir: 'Plaisir', sale: 'Salé', sans_cuisson: 'Sans cuisson', sucre: 'Sucré', vegetarien: 'Végétarien',
};

/** « Riche en protéines » pour `riche_proteines` ; une étiquette inconnue devient lisible (« Fait maison »). */
export const libelleEtiquette = (e: string): string => LIBELLES_ETIQUETTES[e] ?? majuscule(e.replaceAll('_', ' '));

/**
 * Une recette de la bibliothèque présentée comme un repas, pour la fiche : portion de base (facteur 1), premier
 * créneau de la recette, cuisinée et prévue. Valeurs nutritives et coût (`evaluerRecette` : prix corrigés de
 * l'utilisateur `prix`, sinon prix par défaut), satiété du cœur. Lève une erreur si un ingrédient manque à la
 * référence (comme `evaluerRecette`).
 */
export function repasDeBibliotheque(
  r: Recette, ings: ReadonlyMap<string, Ingredient>, date: string, prix: Readonly<Record<string, number>> = {},
): RepasPlanifie {
  const { nutriments, coutEur, poidsG, legumesG } = evaluerRecette(r, ings, 1, prix);
  return {
    date, creneau: r.creneaux[0] ?? 'diner', recetteId: r.id, facteur: 1, nutriments, coutEur, poidsG, legumesG,
    satiete: scoreSatiete(nutriments, poidsG), origine: 'cuisine', statut: 'prevu',
  };
}
