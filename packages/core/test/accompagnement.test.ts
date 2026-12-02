import { describe, expect, it } from 'vitest';
import { SEUIL_ACCOMPAGNEMENT, avecAccompagnement, choisirAccompagnements } from '../src/accompagnement.ts';
import type { ContextePlan } from '../src/planificateur.ts';
import { GOUT_VIDE } from '../src/types.ts';
import type { Accompagnement, Creneau, RepasPlanifie } from '../src/types.ts';
import { CATALOGUE_ACCOMP, ING, PREFS_TEST, PROFIL_TEST, ZERO } from './fixtures.ts';

const ctx = (surcharge: Partial<ContextePlan> = {}): ContextePlan => ({
  profil: PROFIL_TEST, preferences: PREFS_TEST, recettes: [], ingredients: ING, prixUtilisateur: {},
  gout: GOUT_VIDE, rng: () => 0.5, accompagnements: CATALOGUE_ACCOMP, ...surcharge,
});
const repas = (kcal: number, creneau: Creneau = 'dejeuner'): RepasPlanifie => ({
  date: '2026-12-07', creneau, recetteId: 'bowl-poulet', facteur: 1.2,
  nutriments: { ...ZERO, kcal, proteines: 40, fibres: 6 }, coutEur: 2, poidsG: 450, legumesG: 200, satiete: 60,
  origine: 'cuisine', statut: 'prevu',
});
const CIBLE = 1240;
const pain = CATALOGUE_ACCOMP[0] as Accompagnement;

describe('choisirAccompagnements', () => {
  it('seuil de 10 %', () => expect(SEUIL_ACCOMPAGNEMENT).toBe(0.1));

  it('aucun accompagnement quand le plat tient la cible', () => {
    expect(choisirAccompagnements(ctx(), repas(0.92 * CIBLE), CIBLE, 10)).toEqual([]);
  });
  it('rien sans catalogue', () => {
    expect(choisirAccompagnements(ctx({ accompagnements: undefined }), repas(900), CIBLE, 10)).toEqual([]);
  });
  it('jamais à la collation', () => {
    expect(choisirAccompagnements(ctx(), repas(100, 'collation'), CIBLE, 10)).toEqual([]);
  });

  it('dose la plus proche de la cible', () => {
    const base = repas(900);
    const r = choisirAccompagnements(ctx({ accompagnements: [pain] }), base, CIBLE, 10);
    expect(r).toHaveLength(1);
    const a = r[0]!.accompagnement!;
    expect(a.quantite).toBe(120);
    expect(a.unite).toBe('g');
    expect(r[0]!.nutriments.kcal).toBeCloseTo(900 + 4 * 70.2, 1);
    expect(r[0]!.facteur).toBe(base.facteur);
    expect(r[0]!.legumesG).toBe(base.legumesG);
    expect(r[0]!.coutEur).toBeCloseTo(base.coutEur + (4 / 1000) * 30 * 4, 6);
    expect(r[0]!.poidsG).toBe(base.poidsG + 120);
    expect(a.poidsG).toBe(120);
    expect(a.coutEur).toBeCloseTo(0.48, 6);
  });

  it('exclusions strictes', () => {
    const fruit = CATALOGUE_ACCOMP[1] as Accompagnement;
    // Catalogue réduit à un seul accompagnement : le résultat ne dépend pas du tri ni du plafond de 2 variantes.
    const seul = (a: Accompagnement, preferences = PREFS_TEST): RepasPlanifie[] =>
      choisirAccompagnements(ctx({ accompagnements: [a], preferences }), repas(900), CIBLE, 10);
    expect(seul(pain)).toHaveLength(1);
    expect(seul(pain, { ...PREFS_TEST, famillesExclues: ['gluten'] })).toEqual([]);
    expect(seul(fruit)).toHaveLength(1);
    expect(seul(fruit, { ...PREFS_TEST, ingredientsExclus: ['fruit_accomp'] })).toEqual([]);
    expect(seul(fruit, { ...PREFS_TEST, famillesExclues: ['fruit'] })).toEqual([]);
  });

  it('plafond de budget', () => {
    // pain à 4 pas : 0,48 € ; fruit à 2 unités : 0,9 € ; skyr à 3 pas : 1,35 €
    const ids = choisirAccompagnements(ctx(), repas(900), CIBLE, 2.6).map((v) => v.accompagnement!.id);
    expect(ids).toContain('pain');
    expect(ids).not.toContain('skyr');
    expect(choisirAccompagnements(ctx(), repas(900), CIBLE, 2.01)).toEqual([]);
  });

  it('plafond de budget : dose choisie parmi celles qui tiennent', () => {
    // pain : 0,12 € le pas ; plat à 2 € ; plafond 2,3 € : seuls 1 et 2 pas tiennent (le meilleur, 4 pas, non)
    const r = choisirAccompagnements(ctx({ accompagnements: [pain] }), repas(900), CIBLE, 2.3);
    expect(r).toHaveLength(1);
    expect(r[0]!.accompagnement!.quantite).toBe(60);
    expect(r[0]!.coutEur).toBeLessThanOrEqual(2.3);
  });

  it('interdits', () => {
    const ids = choisirAccompagnements(ctx(), repas(900), CIBLE, 10, new Set(['pain'])).map((v) => v.accompagnement!.id);
    expect(ids).not.toContain('pain');
    expect(ids.length).toBeGreaterThan(0);
  });

  it('ignore un ingrédient absent et un autre créneau', () => {
    const autres: Accompagnement[] = [
      { ...pain, id: 'x', ingredientId: 'inconnu' }, { ...pain, id: 'y', creneaux: ['diner'] },
    ];
    expect(choisirAccompagnements(ctx({ accompagnements: autres }), repas(900), CIBLE, 10)).toEqual([]);
  });

  it('au plus 2 variantes, triées par écart puis satiété', () => {
    const r = choisirAccompagnements(ctx(), repas(900), CIBLE, 10);
    expect(r.length).toBeLessThanOrEqual(2);
    expect(r.length).toBe(2);
    const ecarts = r.map((v) => Math.abs(v.nutriments.kcal - CIBLE));
    expect(ecarts[0]!).toBeLessThanOrEqual(ecarts[1]!);
    // égalité d'écart : satiété décroissante puis id
    const egal = choisirAccompagnements(
      ctx({ accompagnements: [{ ...pain, id: 'b' }, { ...pain, id: 'a' }] }), repas(900), CIBLE, 10,
    );
    expect(egal.map((v) => v.accompagnement!.id)).toEqual(['a', 'b']);
  });
});

describe('avecAccompagnement', () => {
  it('ajoute n pas et recalcule la satiété sur le total', () => {
    const base = repas(900);
    const v = avecAccompagnement(ctx(), base, pain, 2);
    expect(v.accompagnement).toMatchObject({ id: 'pain', ingredientId: 'pain_accomp', quantite: 60, unite: 'g', poidsG: 60 });
    expect(v.nutriments.kcal).toBeCloseTo(900 + 2 * 70.2, 6);
    expect(v.poidsG).toBe(510);
    expect(v.satiete).not.toBe(base.satiete);
  });
  it('unité : poids = quantité × poidsUnitaireG', () => {
    const v = avecAccompagnement(ctx(), repas(900), CATALOGUE_ACCOMP[1] as Accompagnement, 2);
    expect(v.accompagnement).toMatchObject({ quantite: 2, unite: 'unite', poidsG: 300 });
  });
});
