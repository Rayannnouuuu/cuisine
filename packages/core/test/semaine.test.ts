import { describe, expect, it } from 'vitest';
import { listeCourses } from '../src/courses.ts';
import { ajouterJours } from '../src/dates.ts';
import { remplacerDansHorizon, verifierHorizon } from '../src/edition.ts';
import { planifierHorizon } from '../src/horizon.ts';
import type { EntreeHorizon, PlanHorizon } from '../src/horizon.ts';
import { facteurPourCible } from '../src/nutrition.ts';
import { construireRepas } from '../src/planificateur.ts';
import { recalculerApresReglages } from '../src/recalcul.ts';
import type { ContextePlan } from '../src/planificateur.ts';
import { creerRng } from '../src/rng.ts';
import {
  BONUS_PANIER, ESSAIS_SEMAINE, FACTEUR_PORTIONS, SEUIL_SEMAINE, avecBudgetsDeduits, bonusPanier, budgetsRepas,
  planifierSemaine, totalSemaine,
} from '../src/semaine.ts';
import type { FenetreCourses } from '../src/semaine.ts';
import { GOUT_VIDE } from '../src/types.ts';
import type { Ingredient, Profil, Recette, RepasPlanifie } from '../src/types.ts';
import { ING, PREFS_TEST, PROFIL_TEST, ZERO, recettesFixture } from './fixtures.ts';

const DU = '2026-12-08';
const SEMAINE: FenetreCourses = { du: DU, au: ajouterJours(DU, 6) };
const DATES = Array.from({ length: 7 }, (_, i) => ajouterJours(DU, i));
const fixture = (id: string): Recette => recettesFixture().find((r) => r.id === id) as Recette;

// Deux légumes jumeaux (le brocoli sous deux noms) : deux recettes ne diffèrent que par celui qu'elles utilisent.
const brocoli = ING.get('brocoli') as Ingredient;
const INGS = new Map([...ING, ['x1', { ...brocoli, id: 'x1', nom: 'x1' }], ['x2', { ...brocoli, id: 'x2', nom: 'x2' }]]);
const avec = (r: Recette, id: string, legume: string, o: Partial<Recette> = {}): Recette => ({
  ...r, id, lignes: r.lignes.map((l) => (l.ingredientId === 'brocoli' ? { ...l, ingredientId: legume } : l)), ...o,
});
const A = avec(fixture('plat-poulet-riz_complet-brocoli'), 'jumeau-a', 'x1', { creneaux: ['diner'] });
const B = avec(fixture('plat-poulet-riz_complet-brocoli'), 'jumeau-b', 'x2', { creneaux: ['diner'] });
const C = avec(fixture('plat-boeuf-riz_complet-brocoli'), 'panier-c', 'x1', { creneaux: ['dejeuner'] });
/** Plats de la fixture réservés au déjeuner : au dîner, seuls les jumeaux (et Q) sont possibles. */
const DEJEUNERS = recettesFixture().map((r) => (r.creneaux.includes('diner') ? { ...r, creneaux: ['dejeuner' as const] } : r));

const contexte = (o: Partial<ContextePlan> = {}): ContextePlan => ({
  profil: PROFIL_TEST, preferences: PREFS_TEST, recettes: recettesFixture(), ingredients: INGS,
  prixUtilisateur: {}, gout: GOUT_VIDE, rng: creerRng(5), ...o,
});
const entree = (o: Partial<EntreeHorizon> = {}): EntreeHorizon & { semaine: FenetreCourses } => ({
  dates: DATES, historique: [], ajustementsParDate: {}, conserves: [], preparations: [], semaine: SEMAINE, ...o,
});
const repas = (recetteId: string, o: Partial<RepasPlanifie> = {}): RepasPlanifie => ({
  date: DU, creneau: 'dejeuner', recetteId, facteur: 1, nutriments: ZERO, coutEur: 0, poidsG: 0, legumesG: 0, satiete: 0,
  origine: 'cuisine', statut: 'prevu', ...o,
});
/** Fabrique de générateurs à graine fixe, qui compte ses appels (un par replanification). */
const compteur = (graine: number) => {
  const f = { appels: 0, fabrique: (): (() => number) => { f.appels++; return creerRng(graine); } };
  return f;
};
const nbRepas = (h: PlanHorizon): number => h.jours.reduce((s, j) => s + j.repas.length, 0);

describe('constantes de la semaine', () => {
  it('valeurs de départ tirées des essais', () => {
    expect([FACTEUR_PORTIONS, BONUS_PANIER, ESSAIS_SEMAINE, SEUIL_SEMAINE]).toEqual([0.75, 4, 3, 0.05]);
  });
});

describe('budgetsRepas', () => {
  it('sans budget de la semaine : les budgets enregistrés', () => {
    expect(budgetsRepas(PROFIL_TEST)).toEqual(PROFIL_TEST.budgets);
    expect(avecBudgetsDeduits(PROFIL_TEST)).toEqual(PROFIL_TEST);
  });

  it('70 €/semaine, répartition 25/35/10/30 : 1,88 / 2,63 / 0,75 / 2,25 (7,50 € par jour)', () => {
    const p: Profil = { ...PROFIL_TEST, budgetSemaineEur: 70 };
    expect(budgetsRepas(p)).toEqual({ petit_dejeuner: 1.88, dejeuner: 2.63, collation: 0.75, diner: 2.25 });
    expect(avecBudgetsDeduits(p)).toEqual({ ...p, budgets: budgetsRepas(p) });
  });

  it('une part à 0 donne un budget de 0', () => {
    const p: Profil = { ...PROFIL_TEST, budgetSemaineEur: 70, repartition: { petit_dejeuner: 0, dejeuner: 40, collation: 20, diner: 40 } };
    expect(budgetsRepas(p)).toEqual({ petit_dejeuner: 0, dejeuner: 3, collation: 1.5, diner: 3 });
  });
});

describe('bonusPanier', () => {
  const ctx = contexte({ recettes: [...recettesFixture(), A, B, C] });
  it('0 pour un panier vide, BONUS_PANIER quand tous les ingrédients hors placard y sont', () => {
    expect(bonusPanier(ctx, [])(A)).toBe(0);
    expect(bonusPanier(ctx, [repas(A.id)])(A)).toBeCloseTo(BONUS_PANIER, 9);
  });

  it('part en coût au prorata (facteur 1) des ingrédients hors placard déjà dans le panier', () => {
    // A : poulet 150 g (1,65 €), riz 100 g (0,26 €), x1 200 g (0,60 €) ; C apporte riz et x1, pas le poulet.
    expect(bonusPanier(ctx, [repas(C.id)])(A)).toBeCloseTo((4 * 0.86) / 2.51, 9);
    expect(bonusPanier(ctx, [repas(C.id)])(B)).toBeCloseTo((4 * 0.26) / 2.51, 9);
  });

  it('les restes n’apportent que leur accompagnement ; repas mangés ailleurs ou désactivés ignorés', () => {
    const accomp = { id: 'pain', ingredientId: 'poulet', quantite: 1, unite: 'g' as const, nutriments: ZERO, coutEur: 0, poidsG: 1 };
    expect(bonusPanier(ctx, [repas(A.id, { origine: 'reste', preparationId: 'p' })])(A)).toBe(0);
    expect(bonusPanier(ctx, [repas('inconnue', { origine: 'reste', accompagnement: accomp })])(A)).toBeCloseTo((4 * 1.65) / 2.51, 9);
    for (const statut of ['mange_ailleurs', 'desactive'] as const) expect(bonusPanier(ctx, [repas(A.id, { statut })])(A)).toBe(0);
    expect(bonusPanier(ctx, [repas(A.id, { statut: 'mange' })])(A)).toBeCloseTo(BONUS_PANIER, 9);
  });

  it('0 pour une recette sans ingrédient hors placard', () => {
    const huile: Recette = { ...A, id: 'huile', lignes: [{ ingredientId: 'huile_olive', quantite: 10, unite: 'ml', ajustable: false }] };
    expect(bonusPanier(ctx, [repas(huile.id)])(huile)).toBe(0);
  });
});

describe('planifierHorizon avec la semaine de courses', () => {
  // Le 08/12, seuls les jumeaux A (x1) et B (x2) peuvent faire le dîner ; le déjeuner du 09/12, déjà fixé, est C (x1).
  const dinerDu8 = (semaine?: FenetreCourses, graine = 1): string | undefined => {
    const ctx = contexte({ recettes: [...DEJEUNERS, A, B, C], rng: creerRng(graine) });
    const c9 = construireRepas(ctx, C, 'dejeuner', ajouterJours(DU, 1), facteurPourCible(C, INGS, 966), 'cuisine');
    const h = planifierHorizon(ctx, { ...entree({ dates: [DU], conserves: [c9] }), semaine });
    return h.jours[0]?.repas.find((m) => m.creneau === 'diner')?.recetteId;
  };
  const graines = [1, 2, 3, 4, 5, 6, 7, 8];

  it('un candidat qui réutilise le panier passe devant à score égal par ailleurs', () => {
    expect(graines.map((g) => dinerDu8(SEMAINE, g))).toEqual(graines.map(() => A.id));
    // sans semaine, le tirage aléatoire départage les jumeaux
    expect(graines.map((g) => dinerDu8(undefined, g))).toContain(B.id);
  });

  it('hors de la fenêtre, aucun bonus', () => {
    const ailleurs: FenetreCourses = { du: ajouterJours(DU, 1), au: ajouterJours(DU, 7) };
    expect(graines.map((g) => dinerDu8(ailleurs, g))).toEqual(graines.map((g) => dinerDu8(undefined, g)));
  });
});

describe('remplacerDansHorizon avec la semaine de courses', () => {
  it('« Autre chose » favorise les ingrédients des autres jours de la semaine', () => {
    // le 09/12, déjeuner C (x1) et dîner Q2 fixés : aucun jumeau n'y est déjà, la variété ne départage pas A et B
    const Q = { ...fixture('plat-lentilles-pates-courgette'), id: 'q', creneaux: ['diner' as const] };
    const Q2 = { ...Q, id: 'q2' };
    const choisi = (semaine: FenetreCourses | undefined, graine: number, appro = new Set<string>()): string | undefined => {
      const ctx = contexte({ recettes: [...DEJEUNERS, A, B, C, Q, Q2], rng: creerRng(graine) });
      const J9 = ajouterJours(DU, 1);
      const q8 = construireRepas(ctx, Q, 'diner', DU, facteurPourCible(Q, INGS, 828), 'cuisine');
      const c9 = construireRepas(ctx, C, 'dejeuner', J9, facteurPourCible(C, INGS, 966), 'cuisine');
      const q9 = construireRepas(ctx, Q2, 'diner', J9, facteurPourCible(Q2, INGS, 828), 'cuisine');
      const h = planifierHorizon(ctx, { ...entree({ dates: [DU, J9], conserves: [q8, c9, q9] }), semaine: undefined });
      const r = remplacerDansHorizon(ctx, h, DU, 'diner', [], { joursApprovisionnes: appro, ...(semaine ? { semaine } : {}) });
      expect(verifierHorizon(r.horizon)).toEqual([]);
      return r.horizon.jours[0]?.repas.find((m) => m.creneau === 'diner')?.recetteId;
    };
    const graines = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(graines.map((g) => choisi(SEMAINE, g))).toEqual(graines.map(() => A.id));
    expect(graines.map((g) => choisi(undefined, g))).toContain(B.id);
    // jour approvisionné : seuls les ingrédients achetés comptent (aucun ici), pas le panier de la semaine
    const appro = new Set([DU]);
    expect(graines.map((g) => choisi(SEMAINE, g, appro))).toEqual(graines.map((g) => choisi(undefined, g, appro)));
  });
});

describe('recalculerApresReglages avec la semaine de courses', () => {
  it('budget de la semaine fixé : le recalcul passe par le contrôle de la semaine', () => {
    const h = planifierHorizon(contexte(), entree());
    // budget généreux : un seul passage, sous le budget, sans avertissement
    const large = compteur(5);
    const ctxLarge = contexte({ profil: avecBudgetsDeduits({ ...PROFIL_TEST, budgetSemaineEur: 1000 }), fabriqueRng: large.fabrique });
    const r1 = recalculerApresReglages(ctxLarge, h, [], ['budgets'], { semaine: SEMAINE });
    expect(large.appels).toBe(0);
    expect(totalSemaine(ctxLarge, r1.horizon, SEMAINE)).toBeLessThanOrEqual(1000 * (1 + SEUIL_SEMAINE));
    expect(r1.avertissements.some((a) => a.startsWith('budget_semaine_depasse'))).toBe(false);
    // budget trop bas : replanifications, puis budget_semaine_depasse:<total> renvoyé par le recalcul
    const bas = compteur(5);
    const ctxBas = contexte({ profil: avecBudgetsDeduits({ ...PROFIL_TEST, budgetSemaineEur: 20 }), fabriqueRng: bas.fabrique });
    const r2 = recalculerApresReglages(ctxBas, h, [], ['budgets'], { semaine: SEMAINE });
    const total = totalSemaine(ctxBas, r2.horizon, SEMAINE);
    expect(bas.appels).toBeGreaterThanOrEqual(1);
    expect(total).toBeGreaterThan(20 * (1 + SEUIL_SEMAINE));
    expect(r2.avertissements).toContain(`budget_semaine_depasse:${total.toFixed(2)}`);
    expect(r2.horizon.avertissements).toContain(`budget_semaine_depasse:${total.toFixed(2)}`);
    expect(verifierHorizon(r2.horizon)).toEqual([]);
  });

  it('la replanification des jours non approvisionnés favorise le panier de la semaine', () => {
    const Q2 = { ...fixture('plat-lentilles-pates-courgette'), id: 'q2', creneaux: ['diner' as const] };
    const choisi = (semaine: FenetreCourses | undefined, graine: number): string | undefined => {
      const ctx = contexte({ recettes: [...DEJEUNERS, A, B, C, Q2], rng: creerRng(graine) });
      const J9 = ajouterJours(DU, 1);
      // repas du 09/12 déjà notés : recalculerApresReglages les garde tels quels
      const c9 = { ...construireRepas(ctx, C, 'dejeuner', J9, facteurPourCible(C, INGS, 966), 'cuisine'), statut: 'mange' as const };
      const q9 = { ...construireRepas(ctx, Q2, 'diner', J9, facteurPourCible(Q2, INGS, 828), 'cuisine'), statut: 'mange' as const };
      const h = planifierHorizon(ctx, { ...entree({ dates: [DU, J9], conserves: [c9, q9] }), semaine: undefined });
      const r = recalculerApresReglages(ctx, h, [], ['budgets'], semaine ? { semaine } : {});
      return r.horizon.jours[0]?.repas.find((m) => m.creneau === 'diner')?.recetteId;
    };
    const graines = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(graines.map((g) => choisi(SEMAINE, g))).toEqual(graines.map(() => A.id));
    expect(graines.map((g) => choisi(undefined, g))).toContain(B.id);
  });
});

describe('totalSemaine', () => {
  it('total de la liste de courses sur la fenêtre, jours approvisionnés exclus', () => {
    const ctx = contexte();
    const h = planifierHorizon(ctx, entree());
    const tous = h.jours.flatMap((j) => j.repas);
    const recettes = new Map(ctx.recettes.map((r) => [r.id, r]));
    const appro = new Set([DU]);
    expect(totalSemaine(ctx, h, SEMAINE)).toBe(listeCourses(tous, h.preparations, recettes, INGS, {}, new Set(), SEMAINE.du, SEMAINE.au).totalEur);
    expect(totalSemaine(ctx, h, SEMAINE, appro)).toBe(listeCourses(tous, h.preparations, recettes, INGS, {}, appro, SEMAINE.du, SEMAINE.au).totalEur);
    expect(totalSemaine(ctx, h, SEMAINE, appro)).toBeLessThan(totalSemaine(ctx, h, SEMAINE));
  });
});

describe('planifierSemaine', () => {
  it('sans budget de la semaine : un seul passage, celui de planifierHorizon', () => {
    const f = compteur(5);
    const h = planifierSemaine(contexte({ fabriqueRng: f.fabrique }), entree());
    expect(h).toEqual(planifierHorizon(contexte(), entree()));
    expect(f.appels).toBe(0);
  });

  it('budget tenu au premier passage : aucune replanification, aucun avertissement', () => {
    const f = compteur(5);
    const ctx = contexte({ profil: { ...PROFIL_TEST, budgetSemaineEur: 1000 }, fabriqueRng: f.fabrique });
    const h = planifierSemaine(ctx, entree());
    expect(h).toEqual(planifierHorizon({ ...ctx, rng: creerRng(5) }, entree()));
    expect((h.avertissements ?? []).some((a) => a.startsWith('budget_semaine_depasse'))).toBe(false);
    expect(f.appels).toBe(0);
  });

  it('replanifie avec des budgets réduits au-delà de 5 %, au plus 3 essais, et garde le moins cher', () => {
    // budgets par repas de 5 € (≈ 50 € de courses) pour un budget de la semaine artificiellement bas de 20 €
    const f = compteur(5);
    const ctx = contexte({ profil: { ...PROFIL_TEST, budgetSemaineEur: 20 }, rng: creerRng(5), fabriqueRng: f.fabrique });
    const premier = planifierHorizon(contexte({ profil: ctx.profil, rng: creerRng(5) }), entree());
    const totalPremier = totalSemaine(ctx, premier, SEMAINE);
    expect(totalPremier).toBeGreaterThan(20 * (1 + SEUIL_SEMAINE));
    const h = planifierSemaine(ctx, entree());
    expect(f.appels).toBeGreaterThanOrEqual(1);
    expect(f.appels).toBeLessThanOrEqual(ESSAIS_SEMAINE);
    const total = totalSemaine(ctx, h, SEMAINE);
    expect(total).toBeLessThan(totalPremier);
    expect(nbRepas(h)).toBe(nbRepas(premier)); // jamais moins de repas pour gagner de l'argent
    expect(verifierHorizon(h)).toEqual([]);
    // rejeu à l'identique : même graine, même plan
    expect(planifierSemaine({ ...ctx, rng: creerRng(5), fabriqueRng: compteur(5).fabrique }, entree())).toEqual(h);
    // sans fabrique, ctx.rng sert à toutes les replanifications
    expect(planifierSemaine({ ...ctx, rng: creerRng(5), fabriqueRng: undefined }, entree()).jours).toHaveLength(7);
  });

  it('Review Focus 2 : budget de 10 €, le plan se fait quand même et budget_semaine_depasse arrive', () => {
    const f = compteur(5);
    const ctx = contexte({ profil: avecBudgetsDeduits({ ...PROFIL_TEST, budgetSemaineEur: 10 }), fabriqueRng: f.fabrique });
    const h = planifierSemaine(ctx, entree());
    expect(h.jours.map((j) => j.date)).toEqual(DATES);
    expect(h.jours.every((j) => j.repas.length > 0)).toBe(true);
    const total = totalSemaine(ctx, h, SEMAINE);
    expect(total).toBeGreaterThan(10 * (1 + SEUIL_SEMAINE));
    expect(h.avertissements).toContain(`budget_semaine_depasse:${total.toFixed(2)}`);
    expect(f.appels).toBeLessThanOrEqual(ESSAIS_SEMAINE);
    expect(verifierHorizon(h)).toEqual([]);
  });

  it('budget trop bas pour un créneau : hausse des budgets, et le plan aux repas complets l’emporte même plus cher', () => {
    // déjeuner à 0,70 € (plafond 0,88 €) : aucun déjeuner au premier passage (le moins cher coûte 1,17 €), la liste
    // tient pourtant le budget de la semaine ; après une ou deux hausses de × 1,5, les déjeuners reviennent.
    const profil = { ...PROFIL_TEST, budgets: { ...PROFIL_TEST.budgets, dejeuner: 0.7 }, budgetSemaineEur: 1000 };
    const premier = planifierHorizon(contexte({ profil, rng: creerRng(5) }), entree());
    const manquants = (h: PlanHorizon) => h.jours.flatMap((j) => j.avertissements).filter((a) => a.startsWith('aucune_recette'));
    expect(manquants(premier)).toEqual(DATES.map(() => 'aucune_recette:dejeuner'));
    const f = compteur(5);
    const ctx = contexte({ profil, fabriqueRng: f.fabrique });
    const h = planifierSemaine(ctx, entree());
    expect(f.appels).toBeGreaterThanOrEqual(1);
    expect(f.appels).toBeLessThanOrEqual(ESSAIS_SEMAINE);
    expect(manquants(h)).toEqual([]);
    expect(nbRepas(h)).toBe(nbRepas(premier) + 7);
    expect(totalSemaine(ctx, h, SEMAINE)).toBeGreaterThan(totalSemaine(ctx, premier, SEMAINE));
    expect(h.avertissements ?? []).toEqual([]);
  });

  it('manque structurel (budget à 0 €, aucune recette autorisée) : aucune replanification inutile', () => {
    const sansCollation = recettesFixture().filter((r) => !r.creneaux.includes('collation'));
    const cas: [Partial<ContextePlan>, string][] = [
      [{ profil: { ...PROFIL_TEST, budgets: { ...PROFIL_TEST.budgets, petit_dejeuner: 0 }, budgetSemaineEur: 1000 } }, 'aucune_recette:petit_dejeuner'],
      [{ profil: { ...PROFIL_TEST, budgetSemaineEur: 1000 }, recettes: sansCollation }, 'aucune_recette:collation'],
    ];
    for (const [o, manque] of cas) {
      const f = compteur(5);
      const h = planifierSemaine(contexte({ ...o, fabriqueRng: f.fabrique }), entree());
      expect(f.appels, manque).toBe(0);
      expect(h.jours.every((j) => j.avertissements.includes(manque)), manque).toBe(true);
      expect(h.avertissements ?? []).toEqual([]);
    }
  });

  it('un seul passage quand un jour de la fenêtre est approvisionné ou qu’aucun repas n’y est à planifier', () => {
    const profil = { ...PROFIL_TEST, budgetSemaineEur: 20 };
    const plan = planifierHorizon(contexte({ profil }), entree());
    const cas: Partial<EntreeHorizon>[] = [
      { joursApprovisionnes: new Set([ajouterJours(DU, 4)]) },
      { conserves: plan.jours.flatMap((j) => j.repas), preparations: plan.preparations }, // fenêtre déjà toute planifiée
      { dates: [ajouterJours(DU, 7), ajouterJours(DU, 8)] },                             // fenêtre hors de l'horizon
    ];
    for (const o of cas) {
      const f = compteur(5);
      const h = planifierSemaine(contexte({ profil, fabriqueRng: f.fabrique }), entree(o));
      expect(f.appels).toBe(0);
      expect(h).toEqual(planifierHorizon(contexte({ profil }), entree(o)));
    }
  });

  it('jours déjà planifiés ou hors de l’horizon : la boucle vaut pour les repas à planifier, les conservés comptent sans changer', () => {
    const profil = { ...PROFIL_TEST, budgetSemaineEur: 20 };
    const stocke = construireRepas(contexte({ profil }), fixture('plat-lentilles-pates-courgette'), 'diner', ajouterJours(DU, 3), 1, 'cuisine');
    for (const o of [{ conserves: [stocke] }, { dates: DATES.slice(1) }] as Partial<EntreeHorizon>[]) {
      const f = compteur(5);
      const ctx = contexte({ profil, fabriqueRng: f.fabrique });
      const premier = planifierHorizon(contexte({ profil }), entree(o));
      const h = planifierSemaine(ctx, entree(o));
      expect(f.appels).toBeGreaterThanOrEqual(1);
      expect(f.appels).toBeLessThanOrEqual(ESSAIS_SEMAINE);
      expect(totalSemaine(ctx, h, SEMAINE)).toBeLessThan(totalSemaine(ctx, premier, SEMAINE));
      // le repas conservé reste tel quel (au plus relié à la préparation de ses restes)
      for (const m of o.conserves ?? []) {
        expect(h.jours.flatMap((j) => j.repas).find((x) => x.date === m.date && x.creneau === m.creneau)).toEqual({ ...m, preparationId: expect.anything() });
      }
      expect(verifierHorizon(h)).toEqual([]);
    }
  });

  it('nuit : un seul jour de plus à planifier, au plus 4 passages et les jours gardés ne changent pas', () => {
    const preferences = { ...PREFS_TEST, restes: { ...PREFS_TEST.restes, actif: false } };
    const profil = { ...PROFIL_TEST, budgetSemaineEur: 20 };
    const six = planifierHorizon(contexte({ profil, preferences }), entree({ dates: DATES.slice(0, 6) }));
    const conserves = six.jours.flatMap((j) => j.repas);
    const f = compteur(5);
    const h = planifierSemaine(contexte({ profil, preferences, fabriqueRng: f.fabrique }), entree({ conserves }));
    expect(f.appels).toBeGreaterThanOrEqual(1);
    expect(f.appels).toBeLessThanOrEqual(ESSAIS_SEMAINE);
    expect(h.jours.slice(0, 6).map((j) => j.repas)).toEqual(six.jours.map((j) => j.repas));
    expect(h.jours[6]?.repas.length).toBeGreaterThan(0);
  });
});
