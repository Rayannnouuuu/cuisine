import { describe, expect, it } from 'vitest';
import { evaluerRecette, scoreSatiete } from '@cuisine/core';
import type { Ingredient, Nutriments, Recette } from '@cuisine/core';
import {
  etiquettesDe, filtrerRecettes, FILTRES_VIDES, libelleEtiquette, normaliser, repasDeBibliotheque,
} from '../src/bibliotheque.ts';
import type { FiltresRecettes } from '../src/bibliotheque.ts';
import type { EtatRecettes } from '../src/etatRecettes.ts';

const nut = (kcal: number, proteines = 10): Nutriments => ({ kcal, proteines, glucides: 20, lipides: 5, sucres: 3, fibres: 4 });
const ING = (id: string, o: Partial<Ingredient> = {}): Ingredient => ({
  id, nom: id, ciqualCode: '0', prix: 4, unitePrix: 'kg', rayon: 'epicerie', placard: false, familles: [], pour100g: nut(200), ...o,
});
const recette = (id: string, nom: string, o: Partial<Recette> = {}): Recette => ({
  id, nom, creneaux: ['diner'], lignes: [{ ingredientId: 'riz', quantite: 100, unite: 'g', ajustable: true }], etapes: ['Cuire.'],
  tempsPreparationMin: 10, tempsCuissonMin: 10, materiel: [], cuisine: 'francaise', etiquettes: [], proteinePrincipale: 'aucune',
  transportable: true, portionsMax: 2, conservationJours: 2, source: 'amorcage', ...o,
});

const RECETTES: Recette[] = [
  recette('creme', 'Crème brûlée au skyr', { creneaux: ['collation'], tempsPreparationMin: 10, tempsCuissonMin: 0, etiquettes: ['sucre', 'rapide'] }),
  recette('chili', 'Chili de bœuf', { creneaux: ['dejeuner', 'diner'], tempsPreparationMin: 15, tempsCuissonMin: 30, etiquettes: ['sale', 'riche_proteines'] }),
  recette('epinards', 'Épinards à la crème', { creneaux: ['diner'], tempsPreparationMin: 10, tempsCuissonMin: 15, etiquettes: ['vegetarien', 'sale'] }),
  recette('flan', 'Flan pâtissier', { creneaux: ['collation'], tempsPreparationMin: 15, tempsCuissonMin: 40, etiquettes: ['sucre'] }),
  recette('avoine', 'Avoine du matin', { creneaux: ['petit_dejeuner'], tempsPreparationMin: 5, tempsCuissonMin: 5, etiquettes: ['sucre', 'vegetarien'] }),
  recette('dahl', 'Dahl de lentilles', { creneaux: ['diner'], tempsPreparationMin: 15, tempsCuissonMin: 15, etiquettes: ['vegetarien', 'sale'] }),
];
const VIDE: EtatRecettes = { favoris: new Set(), exclues: new Set() };
const ids = (rs: readonly Recette[]): string[] => rs.map((r) => r.id);
const filtres = (o: Partial<FiltresRecettes>): FiltresRecettes => ({ ...FILTRES_VIDES, ...o });

describe('normaliser', () => {
  it('minuscules, sans accents', () => {
    expect(normaliser('Crème brûlée')).toBe('creme brulee');
    expect(normaliser('ÉPINARDS')).toBe('epinards');
  });
  it('les ligatures œ et æ s\'écrivent oe et ae (« boeuf » trouve « bœuf »)', () => {
    expect(normaliser('Bœuf')).toBe('boeuf');
    expect(normaliser('Ex æquo')).toBe('ex aequo');
  });
});

describe('filtrerRecettes', () => {
  it('sans filtre : toutes les recettes, triées par nom à la française (É avec E)', () => {
    expect(ids(filtrerRecettes(RECETTES, FILTRES_VIDES, VIDE))).toEqual(['avoine', 'chili', 'creme', 'dahl', 'epinards', 'flan']);
  });

  it('recherche sans accents ni casse : « creme » trouve « Crème… » et « Épinards à la crème »', () => {
    expect(ids(filtrerRecettes(RECETTES, filtres({ texte: 'creme' }), VIDE))).toEqual(['creme', 'epinards']);
    expect(ids(filtrerRecettes(RECETTES, filtres({ texte: '  BRÛLÉE ' }), VIDE))).toEqual(['creme']);
  });

  it('plusieurs mots : chacun doit se trouver dans le nom, dans n\'importe quel ordre', () => {
    expect(ids(filtrerRecettes(RECETTES, filtres({ texte: 'boeuf chili' }), VIDE))).toEqual(['chili']);
    expect(ids(filtrerRecettes(RECETTES, filtres({ texte: 'chili lentilles' }), VIDE))).toEqual([]);
  });

  it('type de repas', () => {
    expect(ids(filtrerRecettes(RECETTES, filtres({ creneau: 'diner' }), VIDE))).toEqual(['chili', 'dahl', 'epinards']);
    expect(ids(filtrerRecettes(RECETTES, filtres({ creneau: 'petit_dejeuner' }), VIDE))).toEqual(['avoine']);
  });

  it('temps total maximal : préparation + cuisson ≤ maximum', () => {
    expect(ids(filtrerRecettes(RECETTES, filtres({ tempsMax: 30 }), VIDE))).toEqual(['avoine', 'creme', 'dahl', 'epinards']);
    expect(ids(filtrerRecettes(RECETTES, filtres({ tempsMax: 10 }), VIDE))).toEqual(['avoine', 'creme']);
  });

  it('étiquette', () => {
    expect(ids(filtrerRecettes(RECETTES, filtres({ etiquette: 'vegetarien' }), VIDE))).toEqual(['avoine', 'dahl', 'epinards']);
  });

  it('filtres cumulés', () => {
    expect(ids(filtrerRecettes(RECETTES, filtres({ creneau: 'collation', etiquette: 'sucre', tempsMax: 30 }), VIDE))).toEqual(['creme']);
  });

  const etat: EtatRecettes = { favoris: new Set(['dahl', 'chili']), exclues: new Set(['flan', 'chili']) };

  it('vue « toutes » : les recettes exclues n\'y sont pas', () => {
    expect(ids(filtrerRecettes(RECETTES, FILTRES_VIDES, etat))).toEqual(['avoine', 'creme', 'dahl', 'epinards']);
  });

  it('vue « exclues » : seulement les exclues', () => {
    expect(ids(filtrerRecettes(RECETTES, filtres({ vue: 'exclues' }), etat))).toEqual(['chili', 'flan']);
  });

  it('vue « favoris » : les favoris non exclus', () => {
    expect(ids(filtrerRecettes(RECETTES, filtres({ vue: 'favoris' }), etat))).toEqual(['dahl']);
  });

  it('la recherche s\'applique aussi aux vues', () => {
    expect(ids(filtrerRecettes(RECETTES, filtres({ vue: 'exclues', texte: 'flan' }), etat))).toEqual(['flan']);
  });
});

describe('etiquettesDe', () => {
  it('triées, sans doublon', () => {
    expect(etiquettesDe(RECETTES)).toEqual(['rapide', 'riche_proteines', 'sale', 'sucre', 'vegetarien']);
  });
});

describe('libelleEtiquette', () => {
  it('libellés français des étiquettes connues, sinon l\'étiquette lisible', () => {
    expect(libelleEtiquette('riche_proteines')).toBe('Riche en protéines');
    expect(libelleEtiquette('vegetarien')).toBe('Végétarien');
    expect(libelleEtiquette('sans_cuisson')).toBe('Sans cuisson');
    expect(libelleEtiquette('fait_maison')).toBe('Fait maison');
  });
});

describe('repasDeBibliotheque', () => {
  const ings = new Map([ING('riz'), ING('oeuf', { unitePrix: 'unite', poidsUnitaireG: 50, prix: 0.3, familles: ['legume'] })].map((i) => [i.id, i]));
  const r = recette('bol', 'Bol', {
    creneaux: ['dejeuner', 'diner'],
    lignes: [
      { ingredientId: 'riz', quantite: 100, unite: 'g', ajustable: true },
      { ingredientId: 'oeuf', quantite: 2, unite: 'unite', ajustable: false },
    ],
  });

  it('portion de base (facteur 1), premier créneau, cuisiné, prévu, chiffres du cœur', () => {
    const repas = repasDeBibliotheque(r, ings, '2026-12-09');
    const ev = evaluerRecette(r, ings, 1);
    expect(repas).toEqual({
      date: '2026-12-09', creneau: 'dejeuner', recetteId: 'bol', facteur: 1, origine: 'cuisine', statut: 'prevu',
      nutriments: ev.nutriments, coutEur: ev.coutEur, poidsG: ev.poidsG, legumesG: ev.legumesG,
      satiete: scoreSatiete(ev.nutriments, ev.poidsG),
    });
    expect(repas.coutEur).toBeCloseTo(0.4 + 0.6);
    expect(repas.nutriments.kcal).toBeCloseTo(400);
  });
});
