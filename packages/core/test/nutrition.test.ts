import { describe, expect, it } from 'vitest';
import { evaluerRecette, facteurPourCible, FACTEUR_MAX, FACTEUR_MIN, grammes, prixEffectif } from '../src/nutrition.ts';
import { besoinCalorique } from '../src/calories.ts';
import { ciblesRepas } from '../src/repartition.ts';
import { AJUSTEMENTS_VIDES } from '../src/types.ts';
import type { Ingredient } from '../src/types.ts';
import { bowlPoulet, ING, PROFIL_TEST, patesBeurre, recetteDeuxOeufs, recettesFixture } from './fixtures.ts';

describe('nutrition', () => {
  it('bornes de facteur', () => {
    expect([FACTEUR_MIN, FACTEUR_MAX]).toEqual([0.75, 1.5]);
  });
  it('evaluerRecette à facteur 1', () => {
    const e = evaluerRecette(bowlPoulet, ING, 1);
    expect(e.nutriments.kcal).toBeCloseTo(603, 1);
    expect(e.nutriments.proteines).toBeCloseTo(46.1, 1);
    expect(e.nutriments.fibres).toBeCloseTo(8.0, 1);
    expect(e.coutEur).toBeCloseTo(2.548, 3);
    expect(e.poidsG).toBe(440);
    expect(e.legumesG).toBe(200);
  });
  it('seules les lignes ajustables sont mises à l\'échelle', () => {
    expect(evaluerRecette(bowlPoulet, ING, 1.2).nutriments.kcal).toBeCloseTo(158 + 1.2 * 445, 1);
  });
  it('facteurPourCible borné', () => {
    expect(facteurPourCible(bowlPoulet, ING, 700)).toBeCloseTo(1.218, 3);
    expect(facteurPourCible(bowlPoulet, ING, 828)).toBe(1.5);
    expect(facteurPourCible(bowlPoulet, ING, 300)).toBe(0.75);
  });
  it('facteurPourCible vaut 1 sans ligne ajustable', () => {
    const fixe = { ...bowlPoulet, lignes: bowlPoulet.lignes.map((l) => ({ ...l, ajustable: false })) };
    expect(facteurPourCible(fixe, ING, 900)).toBe(1);
  });
  it('coût des unités et prix utilisateur', () => {
    expect(evaluerRecette(recetteDeuxOeufs, ING, 1).coutEur).toBeCloseTo(0.6, 2);
    expect(evaluerRecette(bowlPoulet, ING, 1, { poulet: 9 }).coutEur).toBeCloseTo(2.548 - 1.65 + 1.35, 3);
    expect(prixEffectif(ING.get('poulet') as Ingredient, { poulet: 9 })).toBe(9);
  });
  it('prix utilisateur invalide ignoré', () => {
    for (const p of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(evaluerRecette(bowlPoulet, ING, 1, { poulet: p }).coutEur).toBeCloseTo(2.548, 3);
    }
  });
  it('unité sans poidsUnitaireG : erreur explicite', () => {
    const sansPoids = new Map(ING);
    sansPoids.set('oeuf', { ...(ING.get('oeuf') as Ingredient), poidsUnitaireG: undefined });
    expect(() => evaluerRecette(recetteDeuxOeufs, sansPoids, 1)).toThrow(/oeuf/);
    expect(() => grammes(recetteDeuxOeufs.lignes[0]!, sansPoids.get('oeuf') as Ingredient)).toThrow(/oeuf/);
  });
  it('poids unitaire infini rejeté, y compris pour le coût', () => {
    const inf = new Map(ING);
    inf.set('oeuf', { ...(ING.get('oeuf') as Ingredient), poidsUnitaireG: Number.POSITIVE_INFINITY });
    expect(() => evaluerRecette(recetteDeuxOeufs, inf, 1)).toThrow(/oeuf/);
    const gramme = { ...recetteDeuxOeufs, lignes: [{ ingredientId: 'oeuf', quantite: 100, unite: 'g' as const, ajustable: true }] };
    expect(() => evaluerRecette(gramme, inf, 1)).toThrow(/oeuf/);
  });
  it('ml vaut 1 g', () => {
    expect(grammes({ ingredientId: 'lait', quantite: 250, unite: 'ml', ajustable: true }, ING.get('lait') as Ingredient)).toBe(250);
  });
  it('unité pèse quantité × poidsUnitaireG', () => {
    expect(grammes({ ingredientId: 'oeuf', quantite: 2, unite: 'unite', ajustable: true }, ING.get('oeuf') as Ingredient)).toBe(120);
    expect(grammes({ ingredientId: 'banane', quantite: 1, unite: 'unite', ajustable: false }, ING.get('banane') as Ingredient)).toBe(120);
  });
  it('coût, poids et légumes suivent le facteur sur les lignes ajustables', () => {
    const e = evaluerRecette(bowlPoulet, ING, 1.2);
    expect(e.coutEur).toBeCloseTo(2.548 + 0.2 * (1.65 + 0.208), 4);
    expect(e.poidsG).toBeCloseTo(486, 6);
    expect(e.legumesG).toBe(200);
    const courgette = { ...bowlPoulet, lignes: [{ ingredientId: 'courgette', quantite: 200, unite: 'g' as const, ajustable: true }] };
    expect(evaluerRecette(courgette, ING, 1.5).legumesG).toBeCloseTo(300, 6);
  });
});

describe('fixtures', () => {
  const recettes = recettesFixture();
  it('composition', () => {
    expect(recettes.filter((r) => r.creneaux.includes('dejeuner')).length).toBe(17);
    expect(recettes.filter((r) => r.creneaux[0] === 'petit_dejeuner').length).toBe(8);
    expect(recettes.filter((r) => r.creneaux[0] === 'collation').length).toBe(8);
    expect(new Set(recettes.map((r) => r.id)).size).toBe(recettes.length);
  });
  it('tous les ingrédients existent', () => {
    for (const r of recettes) for (const l of r.lignes) expect(ING.has(l.ingredientId)).toBe(true);
  });
  it('les petits-déjeuners atteignent la cible de PROFIL_TEST (±10 %, facteur ≤ 1,5)', () => {
    const cible = ciblesRepas(besoinCalorique(PROFIL_TEST).cible, PROFIL_TEST.repartition, AJUSTEMENTS_VIDES).cibles.petit_dejeuner as number;
    for (const r of recettes.filter((x) => x.creneaux[0] === 'petit_dejeuner')) {
      const f = facteurPourCible(r, ING, cible);
      expect(f).toBeLessThanOrEqual(1.5);
      expect(Math.abs(evaluerRecette(r, ING, f).nutriments.kcal - cible)).toBeLessThanOrEqual(cible * 0.1);
    }
  });
});
