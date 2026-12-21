import { describe, expect, it } from 'vitest';
import { PENALITE_ACCOMPAGNEMENT, avecAccompagnement, choisirAccompagnements } from '../src/accompagnement.ts';
import { evaluerRecette, facteurPourCible } from '../src/nutrition.ts';
import {
  BONUS_PLAISIR, BUDGET_PLAISIR, PLAISIR_ECART_JOURS, POIDS_PROTEINES, construireRepas, estPlaisir, planifierJour,
} from '../src/planificateur.ts';
import type { ContextePlan, EntreeJour } from '../src/planificateur.ts';
import { creerRng } from '../src/rng.ts';
import { objectifsJour, scoreSatiete } from '../src/satiete.ts';
import { AJUSTEMENTS_VIDES, CRENEAUX, GOUT_VIDE } from '../src/types.ts';
import type { Accompagnement, Creneau, PlanJour, Profil, Recette, RepasPlanifie } from '../src/types.ts';
import { CATALOGUE_ACCOMP, ING, PREFS_TEST, PROFIL_TEST, bowlPoulet, recettesFixture } from './fixtures.ts';

const DATE = '2026-12-01';

const contexte = (o: Partial<ContextePlan> = {}): ContextePlan => ({
  profil: PROFIL_TEST, preferences: PREFS_TEST, recettes: recettesFixture(), ingredients: ING,
  prixUtilisateur: {}, gout: GOUT_VIDE, rng: creerRng(1), ...o,
});
const entree = (o: Partial<EntreeJour> = {}): EntreeJour => ({
  date: DATE, ajustements: AJUSTEMENTS_VIDES, historique: [], imposes: [], ...o,
});
const budgets = (v: number): Profil['budgets'] => ({ petit_dejeuner: v, dejeuner: v, collation: v, diner: v });
const totalKcal = (p: PlanJour): number => p.repas.reduce((s, m) => s + m.nutriments.kcal, 0);

const CIBLES: Record<Creneau, number> = { petit_dejeuner: 690, dejeuner: 966, collation: 276, diner: 828 };
const recette = (id: string): Recette => recettesFixture().find((r) => r.id === id) as Recette;
const proteineDe = (p: PlanJour, c: Creneau, recettes: readonly Recette[]): string | undefined =>
  recettes.find((r) => r.id === p.repas.find((m) => m.creneau === c)?.recetteId)?.proteinePrincipale;

/** Recette locale d'un seul ingrédient non ajustable : kcal fixes, sans temps ni matériel, protéine et cuisine propres. */
function fixe(id: string, c: Creneau, kcal: number, ingredientId: 'lentilles' | 'pates' = 'lentilles'): Recette {
  const kcal100 = ING.get(ingredientId)?.pour100g.kcal ?? 1;
  return {
    id, nom: id, creneaux: [c], lignes: [{ ingredientId, quantite: (100 * kcal) / kcal100, unite: 'g', ajustable: false }],
    etapes: [], tempsPreparationMin: 0, tempsCuissonMin: 0, materiel: [], cuisine: id, etiquettes: [], proteinePrincipale: id,
    transportable: true, portionsMax: 1, conservationJours: 0, source: 'manuelle',
  };
}
const favoris = (ids: string[]) => ({ ...GOUT_VIDE, recette: Object.fromEntries(ids.map((id) => [id, 10])) });

/** 300 recettes : les fixtures recopiées avec de nouveaux id. */
function recettesDupliquees(n: number): Recette[] {
  const base = recettesFixture();
  return Array.from({ length: n }, (_, i) => {
    const r = base[i % base.length] as Recette;
    return { ...r, id: `${r.id}#${i}` };
  });
}

describe('construireRepas', () => {
  it('reprend les valeurs calculées de la recette mise à l’échelle', () => {
    const ctx = contexte({ prixUtilisateur: { poulet: 20 } });
    const m = construireRepas(ctx, bowlPoulet, 'diner', DATE, 1.2, 'reste', 'bowl-poulet@2026-11-30');
    const ev = evaluerRecette(bowlPoulet, ING, 1.2, { poulet: 20 });
    expect(m).toEqual({
      date: DATE, creneau: 'diner', recetteId: 'bowl-poulet', facteur: 1.2,
      nutriments: ev.nutriments, coutEur: ev.coutEur, poidsG: ev.poidsG, legumesG: ev.legumesG,
      satiete: scoreSatiete(ev.nutriments, ev.poidsG),
      origine: 'reste', preparationId: 'bowl-poulet@2026-11-30', statut: 'prevu',
    });
    expect('preparationId' in construireRepas(ctx, bowlPoulet, 'diner', DATE, 1, 'cuisine')).toBe(false);
  });
});

describe('planifierJour', () => {
  it('déterminisme : même graine, même plan', () => {
    expect(planifierJour(contexte(), entree())).toEqual(planifierJour(contexte(), entree()));
  });

  it('journée normale : 4 repas, sans relâchement, dans les tolérances', () => {
    const p = planifierJour(contexte(), entree());
    expect(p.repas.map((m) => m.creneau)).toEqual(CRENEAUX);
    expect(p.relachements).toEqual([]);
    expect(Math.abs(totalKcal(p) - 2760)).toBeLessThanOrEqual(138);
    for (const m of p.repas) {
      const cible = p.cibles.cibles[m.creneau] as number;
      expect(Math.abs(m.nutriments.kcal - cible)).toBeLessThanOrEqual(0.1 * cible);
      expect(m.coutEur).toBeLessThanOrEqual(5.5);
      expect(m).toMatchObject({ date: DATE, origine: 'cuisine', statut: 'prevu' });
    }
    expect(p.avertissements).toEqual([]);
  });

  it('les exclusions strictes ne sont jamais relâchées', () => {
    // Viande à prix cassé : seule l'exclusion, et non le budget, écarte les plats de viande.
    const ctx = contexte({
      preferences: { ...PREFS_TEST, famillesExclues: ['viande'] },
      profil: { ...PROFIL_TEST, budgets: budgets(1) },
      prixUtilisateur: { poulet: 0.5, boeuf: 0.5 },
    });
    const p = planifierJour(ctx, entree());
    expect(p.repas.length).toBeGreaterThan(0);
    const recettes = new Map(ctx.recettes.map((r) => [r.id, r]));
    for (const m of p.repas) {
      for (const l of recettes.get(m.recetteId)?.lignes ?? []) expect(ING.get(l.ingredientId)?.familles).not.toContain('viande');
    }
    expect(p.relachements).toContain('budget');
  });

  it('budget relâché : au plus budget × 1,25', () => {
    // 1 € (et non 2 € comme dans le plan) : avec les plats de 20 min (R8), 2 € laisse une journée au niveau 0.
    const p = planifierJour(contexte({ profil: { ...PROFIL_TEST, budgets: budgets(1) } }), entree());
    const relache = p.relachements.includes('budget') || p.avertissements.some((a) => a.startsWith('aucune_recette:'));
    expect(relache).toBe(true);
    for (const m of p.repas) expect(m.coutEur).toBeLessThanOrEqual(1.25);
  });

  it('Review Focus 3 : rien à planifier → plan vide, avertissement aucun_repas_a_planifier', () => {
    const zero = { petit_dejeuner: 0, dejeuner: 0, collation: 0, diner: 0 };
    const p = planifierJour(contexte({ profil: { ...PROFIL_TEST, repartition: zero } }), entree());
    expect(p.repas).toEqual([]);
    expect(p.avertissements).toEqual(['aucun_repas_a_planifier']);

    const tousDesactives = { ...AJUSTEMENTS_VIDES, desactives: [...CRENEAUX] };
    const q = planifierJour(contexte(), entree({ ajustements: tousDesactives }));
    expect(q.repas).toEqual([]);
    expect(q.avertissements).toEqual(['aucun_repas_a_planifier']);
  });

  it('tous les créneaux imposés → le plan reprend les imposés', () => {
    const ctx = contexte();
    const pdj = ctx.recettes.find((r) => r.id === 'pdj-porridge-banane') as Recette;
    const col = ctx.recettes.find((r) => r.id === 'col-pomme-skyr') as Recette;
    const imposes = [
      construireRepas(ctx, bowlPoulet, 'diner', DATE, 1, 'reste', 'p1'),
      construireRepas(ctx, pdj, 'petit_dejeuner', DATE, 1, 'cuisine'),
      construireRepas(ctx, bowlPoulet, 'dejeuner', DATE, 1, 'reste', 'p0'),
      construireRepas(ctx, col, 'collation', DATE, 1, 'cuisine'),
    ];
    const p = planifierJour(ctx, entree({ imposes }));
    expect(p.repas).toEqual([imposes[1], imposes[2], imposes[3], imposes[0]]);
    expect(p.avertissements).toEqual(['aucun_repas_a_planifier']);
  });

  it('Review Focus 4 : sans matériel, aucune_recette pour les plats, les autres créneaux restent planifiés', () => {
    // Plats impossibles : écartés d'emblée, le petit-déjeuner et la collation sont planifiés sans relâchement. Leur
    // donner la part des plats (1242 kcal au petit-déjeuner) les rendrait impossibles : ils gardent leurs cibles.
    const p = planifierJour(contexte({ preferences: { ...PREFS_TEST, materiel: [] } }), entree());
    expect(p.repas.map((m) => m.creneau)).toEqual(['petit_dejeuner', 'collation']);
    expect(p.relachements).toEqual([]);
    expect(p.cibles).toMatchObject({ cibles: { petit_dejeuner: CIBLES.petit_dejeuner, collation: CIBLES.collation }, modifie: true });
    const allege = Math.round(2760 - totalKcal(p));
    expect(p.avertissements).toEqual(['aucune_recette:dejeuner', 'aucune_recette:diner', `journee_allegee:${allege}`]);
  });

  it('un reste imposé au déjeuner n’est pas remplacé ; seuls les 3 autres créneaux sont planifiés, la journée reste à ±5 %', () => {
    for (let graine = 1; graine <= 5; graine++) {
      const ctx = contexte({ recettes: [...recettesFixture(), bowlPoulet], rng: creerRng(graine) });
      const reste = construireRepas(ctx, bowlPoulet, 'dejeuner', DATE, 1.2, 'reste', 'bowl-poulet@2026-11-30');
      const p = planifierJour(ctx, entree({ imposes: [reste] }));
      expect(p.repas.map((m) => m.creneau)).toEqual(CRENEAUX);
      expect(p.repas[1]).toEqual(reste);
      expect(p.repas.filter((m) => m.origine === 'cuisine').map((m) => m.creneau)).toEqual(['petit_dejeuner', 'collation', 'diner']);
      expect(p.relachements).toEqual([]);
      expect(Math.abs(totalKcal(p) - 2760)).toBeLessThanOrEqual(138);
    }
  });

  it('jamais une cuisson le jour d\'un reste de la même recette, même variété relâchée (jamais deux fois le même plat)', () => {
    const x: Recette = { ...fixe('plat-x', 'diner', 828), creneaux: ['dejeuner', 'diner'] };
    const recettes = [...recettesFixture().filter((r) => !r.creneaux.includes('diner')), x];
    for (let graine = 1; graine <= 3; graine++) {
      const ctx = contexte({ recettes, rng: creerRng(graine) });
      const reste = construireRepas(ctx, x, 'dejeuner', DATE, 1, 'reste', 'plat-x@2026-11-29');
      const p = planifierJour(ctx, entree({ imposes: [reste] }));
      expect(p.repas.filter((m) => m.recetteId === 'plat-x')).toEqual([reste]);
      expect(p.avertissements).toContain('aucune_recette:diner');
      // un reste mangé ailleurs ne compte pas : rien n'a été cuisiné
      const ailleurs = { ...reste, statut: 'mange_ailleurs' as const };
      const q = planifierJour(ctx, entree({ imposes: [ailleurs] }));
      expect(q.repas.find((m) => m.creneau === 'diner')?.recetteId).toBe('plat-x');
    }
  });

  it('variété vers l’avant : pas de déjeuner de la même protéine qu’un dîner imposé', () => {
    const recettes = recettesFixture().filter((r) => !r.creneaux.includes('dejeuner') || r.proteinePrincipale === 'poulet');
    const diner = recette('plat-poulet-pates-brocoli');
    for (let graine = 1; graine <= 5; graine++) {
      const ctx = contexte({ recettes, rng: creerRng(graine) });
      const reste = construireRepas(ctx, diner, 'diner', DATE, facteurPourCible(diner, ING, 828), 'reste', 'p');
      const p = planifierJour(ctx, entree({ imposes: [reste] }));
      if (p.relachements.length === 0) expect(proteineDe(p, 'dejeuner', recettes)).not.toBe('poulet');
      expect(p.relachements).toContain('variete'); // seuls des plats au poulet : le niveau 0 est impossible
    }
  });

  it('variété vers l’avant : pas de dîner de la même protéine que le déjeuner du lendemain', () => {
    const boeuf = recette('plat-boeuf-riz_complet-brocoli');
    const poulet = recette('plat-poulet-pates-brocoli');
    const recettes = [...recettesFixture().filter((r) => !r.creneaux.includes('diner') || r.proteinePrincipale === 'poulet'), boeuf];
    for (let graine = 1; graine <= 5; graine++) {
      const ctx = contexte({ recettes, rng: creerRng(graine) });
      const imposes = [construireRepas(ctx, boeuf, 'dejeuner', DATE, facteurPourCible(boeuf, ING, 966), 'reste', 'b')];
      const lendemain = [construireRepas(ctx, poulet, 'dejeuner', '2026-12-02', 1, 'reste', 'p')];
      const p = planifierJour(ctx, entree({ imposes, lendemain }));
      if (p.relachements.length === 0) expect(proteineDe(p, 'diner', recettes)).not.toBe('poulet');
      expect(p.relachements).toContain('variete'); // dîner : bœuf après bœuf ou poulet avant poulet
    }
  });

  it('variété vers l’avant : aucun plat déjà cuisiné dans les jours planifiés après la date (futurs)', () => {
    const sans = planifierJour(contexte(), entree());
    const plat = (c: Creneau) => sans.repas.find((m) => m.creneau === c) as RepasPlanifie;
    const futurs = [{ ...plat('dejeuner'), date: '2026-12-04' }, { ...plat('diner'), date: '2026-12-07' }];
    const avec = planifierJour(contexte(), entree({ futurs }));
    expect(avec.relachements).toEqual([]);
    expect(avec.repas.find((m) => m.creneau === 'dejeuner')?.recetteId).not.toBe(plat('dejeuner').recetteId);
    expect(avec.repas.find((m) => m.creneau === 'diner')?.recetteId).not.toBe(plat('diner').recetteId);
    // à 7 jours ou plus, ou en reste au-delà du lendemain (invariant des jours consécutifs), le plat redevient possible
    const loin = planifierJour(contexte(), entree({
      futurs: [{ ...plat('dejeuner'), date: '2026-12-08' }, { ...plat('diner'), date: '2026-12-03', origine: 'reste' }],
    }));
    expect(loin).toEqual(sans);
  });

  it('contrôle de la journée : les passes d’amélioration ramènent la journée à ±5 % sans relâchement', () => {
    // Le glouton prend les favoris à +9 % (Σ = +248 kcal) ; deux passes remplacent le déjeuner puis le dîner.
    const recettes = CRENEAUX.flatMap((c) => [fixe(`${c}-favori`, c, 1.09 * CIBLES[c]), fixe(`${c}-juste`, c, CIBLES[c])]);
    const p = planifierJour(contexte({ recettes, gout: favoris(CRENEAUX.map((c) => `${c}-favori`)) }), entree());
    expect(p.relachements).toEqual([]);
    expect(Math.abs(totalKcal(p) - 2760)).toBeLessThanOrEqual(138);
    expect(p.repas.map((m) => m.recetteId)).toEqual(['petit_dejeuner-favori', 'dejeuner-juste', 'collation-favori', 'diner-juste']);
    expect(p.avertissements).toEqual([]);
  });

  it('objectifs de satiété du jour : les passes remplacent les repas les moins contributifs', () => {
    // Le glouton prend les pâtes favorites (92 g de protéines, 23 g de fibres < 96 g / 30 g).
    const recettes = CRENEAUX.flatMap((c) => [fixe(`${c}-pates`, c, CIBLES[c], 'pates'), fixe(`${c}-lentilles`, c, CIBLES[c])]);
    const p = planifierJour(contexte({ recettes, gout: favoris(CRENEAUX.map((c) => `${c}-pates`)) }), entree());
    expect(objectifsJour(p.repas, 1.2 * PROFIL_TEST.poidsKg)).toEqual({ proteines: true, fibres: true });
    expect(p.repas.map((m) => m.recetteId)).toEqual(['petit_dejeuner-lentilles', 'dejeuner-pates', 'collation-lentilles', 'diner-pates']);
    expect(p.relachements).toEqual([]);
    for (const m of p.repas) {
      expect(Math.abs(m.nutriments.kcal - CIBLES[m.creneau])).toBeLessThanOrEqual(0.1 * CIBLES[m.creneau]);
      expect(m.coutEur).toBeLessThanOrEqual(5.5);
    }
  });

  it('journée encore hors ±10 % après tous les relâchements : avertissement journee_hors_tolerance', () => {
    const recettes = CRENEAUX.map((c) => fixe(`${c}-leger`, c, 0.85 * CIBLES[c]));
    const p = planifierJour(contexte({ recettes }), entree());
    expect(p.repas).toHaveLength(4);
    expect(p.relachements).toEqual(['variete', 'budget', 'calories']);
    expect(p.avertissements).toEqual(['journee_hors_tolerance:-414']);
  });

  it('jour modifié : journee_depassee / journee_allegee sur les kcal réelles (planifiées + mangées ailleurs)', () => {
    const mange = planifierJour(contexte(), entree({ ajustements: { ...AJUSTEMENTS_VIDES, mangeAilleurs: { dejeuner: 2500 } } }));
    const depasse = Math.round(totalKcal(mange) + 2500 - 2760);
    expect(depasse).toBeGreaterThan(138);
    expect(mange.avertissements).toEqual([`journee_depassee:${depasse}`]);
    const seulDiner = { ...AJUSTEMENTS_VIDES, desactives: ['petit_dejeuner' as const, 'dejeuner' as const, 'collation' as const] };
    const leger = planifierJour(contexte(), entree({ ajustements: seulDiner }));
    const allege = Math.round(2760 - totalKcal(leger));
    expect(allege).toBeGreaterThan(138);
    expect(leger.avertissements).toEqual([`journee_allegee:${allege}`]);
  });

  it('jour modifié : journée allégée signalée même quand les cibles couvrent la journée (I1)', () => {
    // Petit-déjeuner sauté : cibles 1242 / 380 / 1139 (Σ = 2760) mais les plats n'atteignent que 85 %.
    const cibles = { dejeuner: 1242, collation: 380, diner: 1139 };
    const recettes = (['dejeuner', 'collation', 'diner'] as const).map((c) => fixe(`${c}-court`, c, 0.85 * cibles[c]));
    const ajustements = { ...AJUSTEMENTS_VIDES, desactives: ['petit_dejeuner' as const] };
    const p = planifierJour(contexte({ recettes }), entree({ ajustements }));
    expect(p.cibles.cibles).toEqual(cibles);
    expect(p.repas).toHaveLength(3);
    expect(p.avertissements).toEqual([`journee_allegee:${Math.round(2760 - totalKcal(p))}`]);
  });

  it('jour modifié à la cible réelle : aucun avertissement ; un repas mangé ailleurs sans kcal compte sa part normale', () => {
    const recettes = (['petit_dejeuner', 'collation', 'diner'] as const).map((c) => fixe(`${c}-juste`, c, CIBLES[c]));
    const ajustements = { ...AJUSTEMENTS_VIDES, mangeAilleurs: { dejeuner: null } };
    const p = planifierJour(contexte({ recettes }), entree({ ajustements }));
    expect(p.repas).toHaveLength(3);
    expect(p.avertissements).toEqual([]);
  });

  it('performance : 300 recettes en moins de 1000 ms, variantes avec accompagnement comprises', () => {
    const ctx = (): ContextePlan => contexte({ recettes: recettesDupliquees(300), accompagnements: CATALOGUE_ACCOMP });
    // journée normale, puis petit-déjeuner sauté : déjeuners et dîners courts, chaque recette donne ses variantes
    for (const ajustements of [AJUSTEMENTS_VIDES, { ...AJUSTEMENTS_VIDES, desactives: ['petit_dejeuner' as const] }]) {
      const debut = performance.now();
      const p = planifierJour(ctx(), entree({ ajustements }));
      expect(performance.now() - debut).toBeLessThan(1000);
      expect(p.repas.length).toBeGreaterThan(0);
    }
    // le second cas génère bien des variantes : la plupart des plats sont courts face à un déjeuner de 1242 kcal
    const courts = ctx().recettes.filter((r) => r.creneaux.includes('dejeuner')).filter((r) => choisirAccompagnements(
      ctx(), construireRepas(ctx(), r, 'dejeuner', DATE, facteurPourCible(r, ING, 1242), 'cuisine'), 1242, 5 * 1.25,
    ).length > 0);
    expect(courts.length).toBeGreaterThan(100);
  });
});

describe('planifierJour : plancher de variété (jamais le même plat deux jours de suite)', () => {
  const VEILLE = '2026-11-30';
  const sansCollation = recettesFixture().filter((r) => !r.creneaux.includes('collation'));
  const colA = fixe('col-a', 'collation', CIBLES.collation);
  const colB = fixe('col-b', 'collation', CIBLES.collation);
  const cuisine = (r: Recette, date: string): RepasPlanifie => construireRepas(contexte(), r, 'collation', date, 1, 'cuisine');
  const collation = (p: PlanJour) => p.repas.find((m) => m.creneau === 'collation');

  it('variété relâchée : la collation de la veille est écartée au profit d’une autre', () => {
    // col-a hier, col-b avant-hier : la règle des 3 jours bloque les deux, la variété est relâchée.
    const historique = [cuisine(colB, '2026-11-29'), cuisine(colA, VEILLE)];
    for (let graine = 1; graine <= 5; graine++) {
      const p = planifierJour(contexte({ recettes: [...sansCollation, colA, colB], rng: creerRng(graine) }), entree({ historique }));
      expect(p.relachements).toContain('variete');
      expect(collation(p)?.recetteId).toBe('col-b');
    }
  });

  it('variété relâchée : le plat déjà fixé le lendemain est écarté aussi', () => {
    const historique = [cuisine(colB, '2026-11-29')];
    const lendemain = [cuisine(colA, '2026-12-02')];
    const p = planifierJour(contexte({ recettes: [...sansCollation, colA, colB] }), entree({ historique, lendemain }));
    expect(collation(p)?.recetteId).toBe('col-b');
  });

  it('aucune autre recette : le créneau reste vide avec aucune_recette plutôt que de répéter', () => {
    const p = planifierJour(contexte({ recettes: [...sansCollation, colA] }), entree({ historique: [cuisine(colA, VEILLE)] }));
    expect(collation(p)).toBeUndefined();
    expect(p.avertissements).toContain('aucune_recette:collation');
    expect(p.repas.map((m) => m.creneau)).toEqual(['petit_dejeuner', 'dejeuner', 'diner']);
  });

  it('un reste de la veille ou du lendemain compte aussi, à n’importe quel créneau', () => {
    const reste = (date: string): RepasPlanifie => ({ ...cuisine(colA, date), creneau: 'dejeuner', origine: 'reste', preparationId: 'x' });
    const ctx = contexte({ recettes: [...sansCollation, colA] });
    for (const e of [entree({ historique: [reste(VEILLE)] }), entree({ lendemain: [reste('2026-12-02')] })]) {
      const p = planifierJour(ctx, e);
      expect(collation(p)).toBeUndefined();
      expect(p.avertissements).toContain('aucune_recette:collation');
    }
  });

  it('un repas mangé ailleurs ou désactivé de la veille ou du lendemain ne compte pas (règle 1 non plus)', () => {
    const ctx = contexte({ recettes: [...sansCollation, colA] });
    for (const statut of ['mange_ailleurs', 'desactive'] as const) {
      const veille = { ...cuisine(colA, VEILLE), statut };
      const lendemain = { ...cuisine(colA, '2026-12-02'), statut };
      for (const e of [entree({ historique: [veille] }), entree({ lendemain: [lendemain], futurs: [lendemain] })]) {
        const p = planifierJour(ctx, e);
        expect(collation(p)?.recetteId, statut).toBe('col-a');
        expect(p.relachements, statut).not.toContain('variete');
      }
    }
  });
});

describe('planifierJour : un créneau impossible ne relâche pas les autres', () => {
  // Déjeuner et dîner grossissent (1242 / 1139 kcal) : les accompagnements les complètent.
  const sansPdj = { ...PROFIL_TEST, budgets: { ...PROFIL_TEST.budgets, petit_dejeuner: 0 } };

  it('budget du petit-déjeuner à 0 € : aucune_recette, sa part va aux autres repas, sans relâchement', () => {
    for (let graine = 1; graine <= 5; graine++) {
      const p = planifierJour(contexte({ profil: sansPdj, accompagnements: CATALOGUE_ACCOMP, rng: creerRng(graine) }), entree());
      expect(p.avertissements).toEqual(['aucune_recette:petit_dejeuner']);
      expect(p.relachements).toEqual([]);
      expect(p.repas.map((m) => m.creneau)).toEqual(['dejeuner', 'collation', 'diner']);
      expect(p.cibles.cibles.petit_dejeuner).toBeUndefined();
      expect(p.cibles.modifie).toBe(false);
      expect(Math.abs(totalKcal(p) - 2760)).toBeLessThanOrEqual(138);
    }
  });

  it('variété respectée au déjeuner, au dîner et à la collation d’un jour à l’autre', () => {
    const ctx = contexte({ profil: sansPdj, accompagnements: CATALOGUE_ACCOMP });
    const veille = planifierJour(ctx, entree({ date: '2026-11-30' }));
    const p = planifierJour(ctx, entree({ historique: veille.repas }));
    expect(p.avertissements).toEqual(['aucune_recette:petit_dejeuner']);
    expect(p.relachements).toEqual([]);
    for (const m of p.repas) expect(veille.repas.map((x) => x.recetteId)).not.toContain(m.recetteId);
  });

  it('tous les créneaux impossibles : aucun repas, un avertissement par créneau, sans relâchement', () => {
    const p = planifierJour(contexte({ profil: { ...PROFIL_TEST, budgets: budgets(0) } }), entree());
    expect(p.repas).toEqual([]);
    expect(p.relachements).toEqual([]);
    expect(p.avertissements.filter((a) => a.startsWith('aucune_recette:'))).toEqual(CRENEAUX.map((c) => `aucune_recette:${c}`));
  });
});

describe('planifierJour : accompagnement (§4.12)', () => {
  // Petit-déjeuner sauté : déjeuner 1242, collation 380, dîner 1139 ; le déjeuner n'atteint que 75 % de sa cible.
  const SANS_PDJ = { ...AJUSTEMENTS_VIDES, desactives: ['petit_dejeuner' as const] };
  const CIBLES_SANS_PDJ = { dejeuner: 1242, collation: 380, diner: 1139 };
  const court = [
    fixe('dejeuner-court', 'dejeuner', 0.75 * CIBLES_SANS_PDJ.dejeuner),
    fixe('collation-juste', 'collation', CIBLES_SANS_PDJ.collation),
    fixe('diner-juste', 'diner', CIBLES_SANS_PDJ.diner),
  ];
  const repasDe = (p: PlanJour, c: Creneau): RepasPlanifie | undefined => p.repas.find((m) => m.creneau === c);

  it('un plat trop court reçoit un accompagnement', () => {
    const p = planifierJour(contexte({ recettes: court, accompagnements: CATALOGUE_ACCOMP }), entree({ ajustements: SANS_PDJ }));
    expect(p.cibles.cibles).toEqual(CIBLES_SANS_PDJ);
    const dej = repasDe(p, 'dejeuner') as RepasPlanifie;
    expect(dej.recetteId).toBe('dejeuner-court');
    expect(dej.accompagnement).toBeDefined();
    expect(Math.abs(dej.nutriments.kcal - CIBLES_SANS_PDJ.dejeuner)).toBeLessThanOrEqual(0.1 * CIBLES_SANS_PDJ.dejeuner);
    expect(dej.coutEur).toBeLessThanOrEqual(5.5);
    // seulement si nécessaire : les plats qui tiennent leur cible n'en reçoivent pas
    expect(repasDe(p, 'diner')?.accompagnement).toBeUndefined();
    expect(repasDe(p, 'collation')?.accompagnement).toBeUndefined();
    expect(p.avertissements).toEqual([]);
  });

  it('jamais deux fois le même accompagnement dans la journée', () => {
    // Déjeuner et dîner courts : pour chacun, pris seul, le pain est le meilleur accompagnement.
    const recettes = [
      fixe('petit_dejeuner-juste', 'petit_dejeuner', CIBLES.petit_dejeuner), fixe('collation-juste', 'collation', CIBLES.collation),
      fixe('dejeuner-court', 'dejeuner', 0.78 * CIBLES.dejeuner), fixe('diner-court', 'diner', 0.82 * CIBLES.diner),
    ];
    const deux = CATALOGUE_ACCOMP.filter((a) => a.id === 'pain' || a.id === 'fruit');
    const seul = CATALOGUE_ACCOMP.filter((a) => a.id === 'pain');
    const ctx2 = contexte({ recettes, accompagnements: deux });
    for (const c of ['dejeuner', 'diner'] as const) {
      const r = recettes.find((x) => x.id === `${c}-court`) as Recette;
      const plat = construireRepas(ctx2, r, c, DATE, 1, 'cuisine');
      expect(choisirAccompagnements(ctx2, plat, CIBLES[c], 5 * 1.25)[0]?.accompagnement?.id, c).toBe('pain');
    }

    const p = planifierJour(ctx2, entree());
    const ids = p.repas.flatMap((m) => m.accompagnement?.id ?? []);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);

    // Un seul accompagnement au catalogue : un seul repas le porte, même variété relâchée.
    const q = planifierJour(contexte({ recettes, accompagnements: seul }), entree());
    expect(q.repas).toHaveLength(4);
    expect(q.repas.filter((m) => m.accompagnement !== undefined)).toHaveLength(1);
    expect(q.relachements).toContain('variete');
  });

  it('variante au budget strict : la dose qui tient budget × 1,1 est proposée sans relâcher le budget', () => {
    // Déjeuner à 72 % (0,63 €), budget 0,95 € : 4 tranches de pain, au plus près de la cible, coûtent 1,11 € (> 1,045 €,
    // ≤ 1,1875 €) ; 3 tranches (0,99 €) laissent le repas à −6 %.
    const recettes = CRENEAUX.map((c) => fixe(`${c}-plat`, c, c === 'dejeuner' ? 0.72 * CIBLES.dejeuner : CIBLES[c]));
    const profil = { ...PROFIL_TEST, budgets: { ...budgets(5), dejeuner: 0.95 } };
    const p = planifierJour(contexte({ recettes, profil, accompagnements: CATALOGUE_ACCOMP.filter((a) => a.id === 'pain') }), entree());
    expect(p.relachements).toEqual([]);
    const dej = repasDe(p, 'dejeuner') as RepasPlanifie;
    expect(dej.accompagnement).toMatchObject({ id: 'pain', quantite: 90 });
    expect(dej.coutEur).toBeLessThanOrEqual(0.95 * 1.1);
  });

  it('les accompagnements des repas imposés actifs ne prennent pas les places de variantes', () => {
    // Déjeuner à 81 % : ses deux meilleures variantes (skyr, fruit) sont déjà portées par le petit-déjeuner et le dîner
    // imposés ; le pain, troisième, convient.
    const ctx = contexte({
      recettes: [fixe('dejeuner-court', 'dejeuner', 0.81 * CIBLES.dejeuner), fixe('collation-juste', 'collation', CIBLES.collation)],
      accompagnements: CATALOGUE_ACCOMP,
    });
    const [skyr, fruit] = ['skyr', 'fruit'].map((id) => CATALOGUE_ACCOMP.find((a) => a.id === id) as Accompagnement) as [
      Accompagnement, Accompagnement,
    ];
    const impose = (c: Creneau, kcal: number, a: Accompagnement, n: number): RepasPlanifie =>
      avecAccompagnement(ctx, construireRepas(ctx, fixe(`${c}-impose`, c, kcal), c, DATE, 1, 'cuisine'), a, n);
    const imposes = [impose('petit_dejeuner', CIBLES.petit_dejeuner - 189, skyr, 3), impose('diner', CIBLES.diner - 162, fruit, 2)];
    const plat = construireRepas(ctx, ctx.recettes[0] as Recette, 'dejeuner', DATE, 1, 'cuisine');
    expect(choisirAccompagnements(ctx, plat, CIBLES.dejeuner, 5 * 1.25).map((v) => v.accompagnement?.id)).toEqual(['skyr', 'fruit']);
    const p = planifierJour(ctx, entree({ imposes }));
    expect(p.cibles.cibles).toEqual({ dejeuner: CIBLES.dejeuner, collation: CIBLES.collation });
    expect(repasDe(p, 'dejeuner')?.accompagnement?.id).toBe('pain');
    expect(p.relachements).toEqual([]);
  });

  it('un repas désactivé ne bloque pas son accompagnement pour le reste du jour', () => {
    // Petit-déjeuner désactivé qui portait du skyr (seul accompagnement du catalogue) ; le déjeuner, à 87 %, peut en prendre.
    const skyr = CATALOGUE_ACCOMP.filter((a) => a.id === 'skyr');
    const recettes = [fixe('dejeuner-court', 'dejeuner', 0.87 * CIBLES_SANS_PDJ.dejeuner), ...court.slice(1)];
    const ctx = contexte({ recettes, accompagnements: skyr });
    const pdj = construireRepas(ctx, fixe('pdj', 'petit_dejeuner', 500), 'petit_dejeuner', DATE, 1, 'cuisine');
    const desactive = { ...avecAccompagnement(ctx, pdj, skyr[0] as Accompagnement, 3), statut: 'desactive' as const };
    const p = planifierJour(ctx, entree({ ajustements: SANS_PDJ, imposes: [desactive] }));
    expect(repasDe(p, 'dejeuner')?.accompagnement?.id).toBe('skyr');
    expect(p.relachements).toEqual([]);
  });

  it('le plat seul reste préféré : un plat qui tient sa cible passe avant un plat court accompagné (C6)', () => {
    // Déjeuner : « seul » à 95 % de la cible, « court » à 78 % (+ 3 tranches de pain : −0,2 %). Sans pénalité, le plat
    // accompagné, plus proche de la cible, l'emporterait (d'environ 0,15 point de score).
    const recettes = [
      ...(['petit_dejeuner', 'collation', 'diner'] as const).map((c) => fixe(`${c}-juste`, c, CIBLES[c])),
      fixe('dejeuner-seul', 'dejeuner', 0.95 * CIBLES.dejeuner), fixe('dejeuner-court', 'dejeuner', 0.78 * CIBLES.dejeuner),
    ];
    const pain = CATALOGUE_ACCOMP.filter((a) => a.id === 'pain');
    const p = planifierJour(contexte({ recettes, accompagnements: pain, rng: () => 0.5 }), entree());
    expect(repasDe(p, 'dejeuner')).toMatchObject({ recetteId: 'dejeuner-seul' });
    expect(repasDe(p, 'dejeuner')?.accompagnement).toBeUndefined();
    expect(p.relachements).toEqual([]);
    expect(PENALITE_ACCOMPAGNEMENT).toBe(0.25);
  });

  it('sans catalogue, aucun accompagnement', () => {
    const p = planifierJour(contexte({ recettes: court }), entree({ ajustements: SANS_PDJ }));
    expect(p.repas.some((m) => m.accompagnement !== undefined)).toBe(false);
    expect(planifierJour(contexte({ recettes: court, accompagnements: [] }), entree({ ajustements: SANS_PDJ }))).toEqual(p);
    // et un catalogue présent ne change rien quand aucun plat n'est court
    expect(planifierJour(contexte({ accompagnements: CATALOGUE_ACCOMP }), entree())).toEqual(planifierJour(contexte(), entree()));
  });
});

describe('planifierJour : plats plaisir (§6.8)', () => {
  const plaisir = (id: string): Recette => ({ ...fixe(id, 'diner', CIBLES.diner), etiquettes: ['plaisir'] });
  const plaisirA = plaisir('plaisir-a');
  const plaisirB = plaisir('plaisir-b');
  const dinerX = fixe('diner-x', 'diner', CIBLES.diner);
  const autres = (['petit_dejeuner', 'dejeuner', 'collation'] as const).map((c) => fixe(`${c}-juste`, c, CIBLES[c]));
  // Les deux plats plaisir sont favoris : sans la règle, ils prennent le dîner dès qu'ils sont permis.
  const gout = favoris(['plaisir-a', 'plaisir-b']);
  const ctx = (o: Partial<ContextePlan> = {}): ContextePlan => contexte({ recettes: [...autres, dinerX, plaisirA, plaisirB], gout, ...o });
  const cuisine = (r: Recette, date: string, c: Creneau = 'diner'): RepasPlanifie => construireRepas(contexte(), r, c, date, 1, 'cuisine');
  const diner = (p: PlanJour): string | undefined => p.repas.find((m) => m.creneau === 'diner')?.recetteId;
  const plaisirs = (p: PlanJour, recettes: readonly Recette[]): RepasPlanifie[] =>
    p.repas.filter((m) => estPlaisir(recettes.find((r) => r.id === m.recetteId) as Recette));

  it('estPlaisir : étiquette plaisir ; sans plaisir récent ni voisin, le plaisir favori est choisi', () => {
    expect(estPlaisir(plaisirA)).toBe(true);
    expect(estPlaisir(dinerX)).toBe(false);
    expect(PLAISIR_ECART_JOURS).toBe(6);
    for (let graine = 1; graine <= 3; graine++) expect(diner(planifierJour(ctx({ rng: creerRng(graine) }), entree()))).toMatch(/^plaisir-/);
  });

  it('plaisir la veille (historique) : aucun plaisir ce jour, même variété relâchée', () => {
    // diner-x cuisiné il y a 3 jours : la règle 1 l'écarte au niveau 0, seul le relâchement de la variété le rend possible.
    const historique = [cuisine(dinerX, '2026-11-28'), cuisine(plaisirA, '2026-11-30')];
    for (let graine = 1; graine <= 5; graine++) {
      const p = planifierJour(ctx({ rng: creerRng(graine) }), entree({ historique }));
      expect(p.relachements).toContain('variete');
      expect(diner(p)).toBe('diner-x');
    }
    // aucun autre plat de dîner : le créneau reste vide plutôt que de servir un plaisir, à tous les niveaux
    const q = planifierJour(contexte({ recettes: [...autres, plaisirA, plaisirB], gout }), entree({ historique: [cuisine(plaisirA, '2026-11-30')] }));
    expect(diner(q)).toBeUndefined();
    expect(q.avertissements).toContain('aucune_recette:diner');
  });

  it('un plaisir de la veille mangé ailleurs ou désactivé ne compte pas', () => {
    for (const statut of ['mange_ailleurs', 'desactive'] as const) {
      const p = planifierJour(ctx(), entree({ historique: [{ ...cuisine(plaisirA, '2026-11-30'), statut }] }));
      expect(diner(p), statut).toMatch(/^plaisir-/);
    }
  });

  it('plaisir le lendemain (lendemain ou futurs) : aucun plaisir ce jour', () => {
    const demain = cuisine(plaisirA, '2026-12-02');
    for (const e of [entree({ lendemain: [demain] }), entree({ futurs: [demain] })]) {
      for (let graine = 1; graine <= 3; graine++) expect(diner(planifierJour(ctx({ rng: creerRng(graine) }), e))).toBe('diner-x');
    }
  });

  it('jamais deux plaisirs le même jour (imposé ou choisi)', () => {
    // Plats plaisir ajustables, au déjeuner comme au dîner : le déjeuner, planifié d'abord, en prend un.
    const ajustable = (r: Recette): Recette => ({
      ...r, creneaux: ['dejeuner', 'diner'], lignes: r.lignes.map((l) => ({ ...l, ajustable: true })),
    });
    const recettes = [...autres, dinerX, ajustable(plaisirA), ajustable(plaisirB)];
    for (let graine = 1; graine <= 5; graine++) {
      const p = planifierJour(contexte({ recettes, gout, rng: creerRng(graine) }), entree());
      expect(plaisirs(p, recettes)).toHaveLength(1);
      expect(p.repas).toHaveLength(4);
    }
    // un plaisir imposé au déjeuner (reste, repas passé) ferme le dîner aux plaisirs
    const impose = { ...cuisine(plaisirB, DATE, 'dejeuner'), origine: 'reste' as const, preparationId: 'p' };
    expect(diner(planifierJour(ctx(), entree({ imposes: [impose] })))).toBe('diner-x');
  });

  it('deux plaisirs à au moins PLAISIR_ECART_JOURS jours : un plaisir il y a 5 jours ferme, il y a 6 jours, non', () => {
    // Variété courte (2 jours) : seule la règle des plaisirs peut écarter plaisir-a et plaisir-b.
    const preferences = { ...PREFS_TEST, varieteJours: 2, varieteJoursFavori: 2 };
    for (let graine = 1; graine <= 3; graine++) {
      const c = ctx({ preferences, rng: creerRng(graine) });
      expect(diner(planifierJour(c, entree({ historique: [cuisine(plaisirA, '2026-11-26')] }))), `graine ${graine}`).toBe('diner-x');
      expect(diner(planifierJour(c, entree({ historique: [cuisine(plaisirA, '2026-11-25')] }))), `graine ${graine}`).toMatch(/^plaisir-/);
      // un plaisir mangé ailleurs il y a 3 jours ne compte pas
      const ailleurs = { ...cuisine(plaisirA, '2026-11-28'), statut: 'mange_ailleurs' as const };
      expect(diner(planifierJour(c, entree({ historique: [ailleurs] }))), `graine ${graine}`).toMatch(/^plaisir-/);
    }
  });

  it('plaisir déjà planifié plus loin (futurs) : refusé à 3 et 5 jours, permis à 6 ; l\'écart vaut des deux côtés', () => {
    const preferences = { ...PREFS_TEST, varieteJours: 2, varieteJoursFavori: 2 };
    for (let graine = 1; graine <= 3; graine++) {
      const c = ctx({ preferences, rng: creerRng(graine) });
      const futur = (date: string): string | undefined => diner(planifierJour(c, entree({ futurs: [cuisine(plaisirA, date)] })));
      expect(futur('2026-12-04'), `graine ${graine}`).toBe('diner-x');
      expect(futur('2026-12-06'), `graine ${graine}`).toBe('diner-x');
      expect(futur('2026-12-07'), `graine ${graine}`).toMatch(/^plaisir-/);
      // jour replanifié au milieu de l'horizon : plaisirs 6 jours avant et 6 jours après, permis ; 5 jours après, refusé
      const milieu = (date: string): EntreeJour => entree({ historique: [cuisine(plaisirB, '2026-11-25')], futurs: [cuisine(plaisirA, date)] });
      expect(diner(planifierJour(c, milieu('2026-12-07'))), `graine ${graine}`).toMatch(/^plaisir-/);
      expect(diner(planifierJour(c, milieu('2026-12-06'))), `graine ${graine}`).toBe('diner-x');
    }
  });

  it('plaisir permis ce jour : il reçoit BONUS_PLAISIR (à égalité, il est choisi)', () => {
    expect(BONUS_PLAISIR).toBeGreaterThan(0);
    // diner-x et plaisir-a ont les mêmes kcal, le même ingrédient, un goût neutre et le même tirage ; diner-x vient d'abord.
    const c = contexte({ recettes: [...autres, dinerX, plaisirA, plaisirB], rng: () => 0.5 });
    expect(diner(planifierJour(c, entree()))).toBe('plaisir-a');
    // un plaisir il y a 3 jours : plaisir refusé
    expect(diner(planifierJour(c, entree({ historique: [cuisine(plaisirB, '2026-11-28')] })))).toBe('diner-x');
    // il y a 6 jours : plaisir permis, avec le bonus
    expect(diner(planifierJour(c, entree({ historique: [cuisine(plaisirB, '2026-11-25')] })))).toBe('plaisir-a');
  });
});

describe('planifierJour : marge de budget des plats plaisir (BUDGET_PLAISIR)', () => {
  // Dîner : un plaisir favori (lentilles) et un dîner ordinaire moins cher (pâtes, 0,41 €) ; le budget du dîner est
  // réglé sur le coût du plaisir (0,75 €) divisé par le multiple voulu. Budgets des repas déduits d'un budget de la
  // semaine (budgetSemaineEur présent), sauf mention contraire.
  const plaisir: Recette = { ...fixe('plaisir-a', 'diner', CIBLES.diner), etiquettes: ['plaisir'] };
  const ordinaireCher = fixe('diner-cher', 'diner', CIBLES.diner);
  const dinerPates = fixe('diner-pates', 'diner', CIBLES.diner, 'pates');
  const autres = (['petit_dejeuner', 'dejeuner', 'collation'] as const).map((c) => fixe(`${c}-juste`, c, CIBLES[c]));
  const cout = evaluerRecette(plaisir, ING, 1).coutEur;
  const plan = (cher: Recette, multiple: number, semaine: Pick<Profil, 'budgetSemaineEur'> = { budgetSemaineEur: 60 }): PlanJour =>
    planifierJour(contexte({
      recettes: [...autres, dinerPates, cher], gout: favoris([cher.id]),
      profil: { ...PROFIL_TEST, ...semaine, budgets: { ...budgets(5), diner: cout / multiple } },
    }), entree());
  const diner = (p: PlanJour): string | undefined => p.repas.find((m) => m.creneau === 'diner')?.recetteId;

  it('un plaisir à 1,8 × le budget du dîner est planifié quand il est le meilleur ; à 2,2 ×, jamais', () => {
    expect(BUDGET_PLAISIR).toBe(2);
    expect(evaluerRecette(dinerPates, ING, 1).coutEur).toBeLessThanOrEqual(cout / 1.8);
    const a = plan(plaisir, 1.8);
    expect(diner(a)).toBe('plaisir-a');
    expect(a.relachements).toEqual([]);
    expect(diner(plan(plaisir, 2.2))).toBe('diner-pates');
  });

  it('un plat ordinaire au même coût reste au budget du niveau (× 1,25 au plus)', () => {
    expect(diner(plan(ordinaireCher, 1.8))).toBe('diner-pates');
  });

  it('sans budget de la semaine (budgets des repas fixés à la main, sans contrôle de la semaine) : pas de marge', () => {
    expect(diner(plan(plaisir, 1.8, {}))).toBe('diner-pates');
  });
});

describe('planifierJour : priorité aux protéines (§6.6)', () => {
  const proteines = (p: PlanJour): number => p.repas.reduce((s, m) => s + m.nutriments.proteines, 0);

  it('prioriteProteines et 150 g : protéines du jour ≥ sans priorité (même graine), journée dans la tolérance', () => {
    expect(POIDS_PROTEINES).toBeGreaterThan(0);
    let plus = 0;
    for (let graine = 1; graine <= 10; graine++) {
      const sans = planifierJour(contexte({ rng: creerRng(graine) }), entree());
      const avec = planifierJour(contexte({ rng: creerRng(graine), prioriteProteines: true, objectifProteinesG: 150 }), entree());
      expect(proteines(avec), `graine ${graine}`).toBeGreaterThanOrEqual(proteines(sans));
      if (proteines(avec) > proteines(sans)) plus++;
      const tolerance = avec.relachements.includes('calories') ? 0.1 : 0.05;
      expect(Math.abs(totalKcal(avec) - 2760), `graine ${graine}`).toBeLessThanOrEqual(tolerance * 2760);
      expect(avec.repas).toHaveLength(4);
    }
    expect(plus).toBeGreaterThan(0);
  });
});
