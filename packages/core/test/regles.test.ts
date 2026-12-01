import { describe, expect, it } from 'vitest';
import { estAutorisee, famillesExclues, FAMILLES_PAR_REGIME } from '../src/regles.ts';
import { GOUT_VIDE } from '../src/types.ts';
import type { Preferences, Recette } from '../src/types.ts';
import { ING, PREFS_TEST, recettesFixture } from './fixtures.ts';

const MARDI = '2026-12-01';
const SAMEDI = '2026-12-05';
const recettes = recettesFixture();
const trouver = (id: string): Recette => {
  const r = recettes.find((x) => x.id === id);
  if (!r) throw new Error(id);
  return r;
};
const poulet = trouver('plat-poulet-riz_complet-brocoli');
const saumon = trouver('plat-saumon-riz_complet-brocoli');
const pdj = trouver('pdj-porridge-banane');
const prefs = (p: Partial<Preferences>): Preferences => ({ ...PREFS_TEST, ...p });

describe('exclusions strictes', () => {
  it('familles par régime', () => {
    expect(FAMILLES_PAR_REGIME.vegan).toEqual(['viande', 'poisson', 'fruits_de_mer', 'oeuf', 'laitier', 'miel']);
    expect(famillesExclues(prefs({ regime: 'sans_porc', famillesExclues: ['poisson'] }))).toEqual(new Set(['porc', 'poisson']));
  });

  it('végétarien exclut le poulet', () => {
    const r = estAutorisee(poulet, 'diner', MARDI, prefs({ regime: 'vegetarien' }), ING, GOUT_VIDE);
    expect(r.ok).toBe(false);
    expect(r.raisons).toEqual(['famille:viande']);
  });

  it('famille exclue : poisson', () => {
    expect(estAutorisee(saumon, 'diner', MARDI, prefs({ famillesExclues: ['poisson'] }), ING, GOUT_VIDE).raisons).toContain('famille:poisson');
  });

  it('ingrédient exclu', () => {
    expect(estAutorisee(poulet, 'diner', MARDI, prefs({ ingredientsExclus: ['brocoli'] }), ING, GOUT_VIDE).raisons).toEqual(['ingredient:brocoli']);
  });

  it('matériel manquant', () => {
    expect(estAutorisee(saumon, 'diner', MARDI, prefs({ materiel: ['plaques'] }), ING, GOUT_VIDE).raisons).toContain('materiel:four');
  });

  it('temps : 40 min au dîner en semaine, ok le week-end', () => {
    const long = { ...poulet, tempsPreparationMin: 20, tempsCuissonMin: 20 };
    expect(estAutorisee(long, 'diner', MARDI, PREFS_TEST, ING, GOUT_VIDE).raisons).toEqual(['temps']);
    expect(estAutorisee(long, 'diner', SAMEDI, PREFS_TEST, ING, GOUT_VIDE).ok).toBe(true);
  });

  it('transportable : déjeuner du mardi seulement', () => {
    const fixe = { ...poulet, transportable: false, tempsPreparationMin: 5, tempsCuissonMin: 10 };
    expect(estAutorisee(fixe, 'dejeuner', MARDI, PREFS_TEST, ING, GOUT_VIDE).raisons).toEqual(['transportable']);
    expect(estAutorisee(fixe, 'diner', MARDI, PREFS_TEST, ING, GOUT_VIDE).ok).toBe(true);
    expect(estAutorisee(fixe, 'dejeuner', SAMEDI, PREFS_TEST, ING, GOUT_VIDE).ok).toBe(true);
  });

  it('recette exclue par le goût', () => {
    expect(estAutorisee(poulet, 'diner', MARDI, PREFS_TEST, ING, { ...GOUT_VIDE, exclues: [poulet.id] }).raisons).toEqual(['exclue']);
  });

  it('mauvais créneau', () => {
    expect(estAutorisee(pdj, 'diner', MARDI, PREFS_TEST, ING, GOUT_VIDE).raisons).toContain('creneau');
  });

  it('cas valide', () => {
    expect(estAutorisee(poulet, 'diner', MARDI, PREFS_TEST, ING, GOUT_VIDE)).toEqual({ ok: true, raisons: [] });
  });

  it('pas de doublon et ingrédient inconnu toléré', () => {
    const r = { ...poulet, lignes: [...poulet.lignes, { ingredientId: 'inconnu', quantite: 1, unite: 'g' as const, ajustable: false }, ...poulet.lignes] };
    expect(estAutorisee(r, 'diner', MARDI, prefs({ regime: 'vegetarien' }), ING, GOUT_VIDE).raisons).toEqual(['famille:viande']);
  });
});
