import { describe, expect, it } from 'vitest';
import { listeCourses } from '../src/courses.ts';
import type { ContextePlan } from '../src/planificateur.ts';
import { achatsEnPlus } from '../src/remplacement.ts';
import { GOUT_VIDE } from '../src/types.ts';
import type { AccompagnementPlanifie, Ingredient, Preparation, Recette, RepasPlanifie } from '../src/types.ts';
import { ING, PREFS_TEST, PROFIL_TEST, bowlPoulet, patesBeurre, ZERO } from './fixtures.ts';

const recettes = new Map<string, Recette>([[bowlPoulet.id, bowlPoulet], [patesBeurre.id, patesBeurre]]);

function repas(date: string, recetteId: string, o: Partial<RepasPlanifie> = {}): RepasPlanifie {
  return {
    date, creneau: 'dejeuner', recetteId, facteur: 1, nutriments: ZERO, coutEur: 2, poidsG: 400, legumesG: 200,
    satiete: 1, origine: 'cuisine', statut: 'prevu', ...o,
  };
}
const liste = (r: RepasPlanifie[], p: Preparation[] = [], ings = ING, appro = new Set<string>(), du = '2026-12-07', au = '2026-12-13', prix = {}) =>
  listeCourses(r, p, recettes, ings, prix, appro, du, au);
const ligne = (l: ReturnType<typeof liste>, id: string) => l.lignes.find((x) => x.ingredientId === id);
/** Accompagnement de `g` grammes de pain (pain_accomp, 4 €/kg). */
const pain = (g: number, ingredientId = 'pain_accomp'): AccompagnementPlanifie => ({
  id: 'pain', ingredientId, quantite: g, unite: 'g', nutriments: ZERO, coutEur: (4 * g) / 1000, poidsG: g,
});

describe('listeCourses', () => {
  it('additionne le poulet de deux repas (150 g + 195 g)', () => {
    const l = liste([repas('2026-12-07', 'bowl-poulet'), repas('2026-12-10', 'bowl-poulet', { facteur: 1.3 })]);
    expect(ligne(l, 'poulet')?.grammes).toBeCloseTo(345, 9);
    expect(ligne(l, 'brocoli')?.grammes).toBe(400);
  });

  it('arrondit aux conditionnements entiers : 900 g de riz en sachets de 500 g', () => {
    const riz: Ingredient = { ...(ING.get('riz_complet') as Ingredient), conditionnement: { quantite: 500, unite: 'g' } };
    const ings = new Map(ING).set('riz_complet', riz);
    const r = Array.from({ length: 3 }, (_, i) => repas(`2026-12-0${7 + i}`, 'bowl-poulet', { facteur: 3.75 }));
    const l = liste(r, [], ings);
    expect(ligne(l, 'riz_complet')?.grammes).toBeCloseTo(900, 9);
    expect(ligne(l, 'riz_complet')?.conditionnements).toBe(2);
    expect(ligne(l, 'riz_complet')?.coutEstimeEur).toBe(2.6);
  });

  it('conditionnement en unite via poidsUnitaireG, null si inconnu', () => {
    const base = ING.get('riz_complet') as Ingredient;
    const sansPoids: Ingredient = { ...base, conditionnement: { quantite: 2, unite: 'unite' } };
    const l1 = liste([repas('2026-12-07', 'bowl-poulet')], [], new Map(ING).set('riz_complet', sansPoids));
    expect(ligne(l1, 'riz_complet')?.conditionnements).toBeNull();
    expect(ligne(l1, 'riz_complet')?.coutEstimeEur).toBe(0.21);
    const avecPoids: Ingredient = { ...base, poidsUnitaireG: 100, conditionnement: { quantite: 2, unite: 'unite' } };
    const l2 = liste([repas('2026-12-07', 'bowl-poulet')], [], new Map(ING).set('riz_complet', avecPoids));
    expect(ligne(l2, 'riz_complet')?.conditionnements).toBe(1);
  });

  it('ingrédient vendu à l’unité sans conditionnement : arrondi à l’unité entière, coût = unités × prix (M9)', () => {
    const banane: Recette = { ...patesBeurre, id: 'banane', lignes: [{ ingredientId: 'banane', quantite: 1, unite: 'unite', ajustable: true }] };
    const r = new Map([[banane.id, banane]]);
    const l = listeCourses([repas('2026-12-07', 'banane', { facteur: 1.5 })], [], r, ING, {}, new Set(), '2026-12-07', '2026-12-13');
    expect(ligne(l, 'banane')).toMatchObject({ grammes: 180, conditionnements: 2, coutEstimeEur: 0.5 });
    const deux = listeCourses([repas('2026-12-07', 'banane', { facteur: 1.5 }), repas('2026-12-08', 'banane', { facteur: 1.5 })],
      [], r, ING, {}, new Set(), '2026-12-07', '2026-12-13');
    expect(ligne(deux, 'banane')).toMatchObject({ conditionnements: 3, coutEstimeEur: 0.75 });
  });

  it('une préparation compte Σ facteurs (ajustables) et le nombre de portions (fixes) ; le reste est ignoré', () => {
    const prep: Preparation = { id: 'p1', recetteId: 'bowl-poulet', dateCuisson: '2026-12-07', facteurs: [1.2, 1.1], dateLimite: '2026-12-10' };
    const l = liste([
      repas('2026-12-07', 'bowl-poulet', { facteur: 1.2, preparationId: 'p1' }),
      repas('2026-12-08', 'bowl-poulet', { facteur: 1.1, preparationId: 'p1', origine: 'reste' }),
    ], [prep]);
    expect(ligne(l, 'poulet')?.grammes).toBeCloseTo(345, 9);
    expect(ligne(l, 'brocoli')?.grammes).toBe(400);
  });

  it('préparation inconnue : traité comme un repas sans préparation', () => {
    const l = liste([repas('2026-12-07', 'bowl-poulet', { facteur: 1.2, preparationId: 'fantome' })]);
    expect(ligne(l, 'poulet')?.grammes).toBeCloseTo(180, 9);
    expect(ligne(l, 'brocoli')?.grammes).toBe(200);
  });

  it('critère 9 : approvisionné lundi-jeudi, la liste jeudi-dimanche ignore les repas du jeudi', () => {
    const appro = new Set(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']);
    const r = [repas('2026-12-10', 'pates-beurre'), repas('2026-12-11', 'bowl-poulet')];
    const l = liste(r, [], ING, appro, '2026-12-10', '2026-12-13');
    expect(l.lignes.map((x) => x.ingredientId)).not.toContain('pates');
    expect(l.lignes.map((x) => x.ingredientId)).not.toContain('beurre');
    expect(ligne(l, 'poulet')).toBeDefined();
    expect(l.totalPortionsEur).toBe(2);
  });

  it('filtre plage, statut et origine', () => {
    const l = liste([
      repas('2026-12-06', 'bowl-poulet'), repas('2026-12-14', 'bowl-poulet'),
      repas('2026-12-08', 'bowl-poulet', { statut: 'mange' }),
      repas('2026-12-09', 'bowl-poulet', { origine: 'reste' }),
    ]);
    expect(l.lignes).toEqual([]);
    expect(l.totalPortionsEur).toBe(2);
  });

  it('placard : ligne marquée, hors totalEur', () => {
    const l = liste([repas('2026-12-07', 'bowl-poulet')]);
    const huile = ligne(l, 'huile_olive');
    expect(huile?.placard).toBe(true);
    const somme = l.lignes.filter((x) => !x.placard).reduce((s, x) => s + x.coutEstimeEur, 0);
    expect(l.totalEur).toBeCloseTo(somme, 2);
  });

  it('utilise le prix utilisateur et trie par rayon puis nom', () => {
    const l = liste([repas('2026-12-07', 'bowl-poulet')], [], ING, new Set(), '2026-12-07', '2026-12-13', { poulet: 20 });
    expect(ligne(l, 'poulet')?.coutEstimeEur).toBe(3);
    expect(l.lignes.map((x) => x.rayon)).toEqual(['fruits_legumes', 'boucherie', 'epicerie', 'epicerie']);
    expect(l.lignes.map((x) => x.ingredientId).slice(2)).toEqual(['huile_olive', 'riz_complet']);
  });

  it('totalEur >= totalPortionsEur avec conditionnements', () => {
    const riz: Ingredient = { ...(ING.get('riz_complet') as Ingredient), conditionnement: { quantite: 1000, unite: 'g' } };
    const poulet: Ingredient = { ...(ING.get('poulet') as Ingredient), conditionnement: { quantite: 500, unite: 'g' } };
    const ings = new Map(ING).set('riz_complet', riz).set('poulet', poulet);
    const l = liste([repas('2026-12-07', 'bowl-poulet', { coutEur: 1.5 })], [], ings);
    expect(l.totalEur).toBeGreaterThanOrEqual(l.totalPortionsEur);
  });

  it('ignore ingrédient inconnu et recette inconnue', () => {
    const ings = new Map(ING);
    ings.delete('brocoli');
    const l = liste([repas('2026-12-07', 'bowl-poulet'), repas('2026-12-07', 'inconnue')], [], ings);
    expect(ligne(l, 'brocoli')).toBeUndefined();
    expect(ligne(l, 'poulet')).toBeDefined();
  });

  it('les accompagnements sont achetés, y compris sur un reste', () => {
    const prep: Preparation = { id: 'p1', recetteId: 'bowl-poulet', dateCuisson: '2026-12-07', facteurs: [1, 1], dateLimite: '2026-12-10' };
    const l = liste([
      repas('2026-12-07', 'bowl-poulet', { preparationId: 'p1', accompagnement: pain(90), coutEur: 2.36 }),
      repas('2026-12-08', 'bowl-poulet', { preparationId: 'p1', origine: 'reste', accompagnement: pain(60), coutEur: 2.24 }),
      repas('2026-12-09', 'pates-beurre', { accompagnement: pain(30) }),
      // hors liste : repas non prévu, hors plage
      repas('2026-12-10', 'pates-beurre', { statut: 'mange', accompagnement: pain(120) }),
      repas('2026-12-14', 'pates-beurre', { accompagnement: pain(120) }),
    ], [prep]);
    expect(ligne(l, 'pain_accomp')).toMatchObject({ rayon: 'boulangerie', placard: false, conditionnements: null, coutEstimeEur: 0.72 });
    expect(ligne(l, 'pain_accomp')?.grammes).toBeCloseTo(180, 9);
    expect(ligne(l, 'poulet')?.grammes).toBeCloseTo(300, 9); // le reste n'est pas recompté
    expect(l.totalPortionsEur).toBe(6.6); // coutEur des repas, accompagnement compris
    // un ingrédient d'accompagnement inconnu est ignoré, comme une ligne de recette
    const inconnu = liste([repas('2026-12-07', 'bowl-poulet', { accompagnement: pain(90, 'inconnu') })]);
    expect(ligne(inconnu, 'inconnu')).toBeUndefined();
  });
});

describe('achatsEnPlus', () => {
  const ctx: ContextePlan = {
    profil: PROFIL_TEST, preferences: PREFS_TEST, recettes: [bowlPoulet, patesBeurre], ingredients: ING,
    prixUtilisateur: {}, gout: GOUT_VIDE, rng: () => 0.5,
  };

  it('achatsEnPlus inclut l’accompagnement', () => {
    const m = repas('2026-12-07', 'bowl-poulet', { accompagnement: pain(90) });
    expect(achatsEnPlus(ctx, [m], new Set(['poulet']))).toEqual(['riz_complet', 'brocoli', 'pain_accomp']);
    expect(achatsEnPlus(ctx, [m], new Set(['poulet', 'pain_accomp']))).toEqual(['riz_complet', 'brocoli']);
    // ingrédient « placard » : jamais listé ; doublon avec une ligne de recette : une seule fois
    const huile = repas('2026-12-07', 'bowl-poulet', { accompagnement: pain(10, 'huile_olive') });
    expect(achatsEnPlus(ctx, [huile], new Set())).toEqual(['poulet', 'riz_complet', 'brocoli']);
    const riz = repas('2026-12-07', 'bowl-poulet', { accompagnement: pain(50, 'riz_complet') });
    expect(achatsEnPlus(ctx, [riz], new Set())).toEqual(['poulet', 'riz_complet', 'brocoli']);
  });
});
