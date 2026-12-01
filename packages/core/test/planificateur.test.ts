import { describe, expect, it } from 'vitest';
import { evaluerRecette } from '../src/nutrition.ts';
import { construireRepas, planifierJour } from '../src/planificateur.ts';
import type { ContextePlan, EntreeJour } from '../src/planificateur.ts';
import { creerRng } from '../src/rng.ts';
import { scoreSatiete } from '../src/satiete.ts';
import { AJUSTEMENTS_VIDES, CRENEAUX, GOUT_VIDE } from '../src/types.ts';
import type { PlanJour, Profil, Recette } from '../src/types.ts';
import { ING, PREFS_TEST, PROFIL_TEST, bowlPoulet, recettesFixture } from './fixtures.ts';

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
    const ctx = contexte({
      preferences: { ...PREFS_TEST, famillesExclues: ['viande'] },
      profil: { ...PROFIL_TEST, budgets: budgets(1.5) },
    });
    const p = planifierJour(ctx, entree());
    expect(p.repas.length).toBeGreaterThan(0);
    const recettes = new Map(ctx.recettes.map((r) => [r.id, r]));
    for (const m of p.repas) {
      for (const l of recettes.get(m.recetteId)?.lignes ?? []) expect(ING.get(l.ingredientId)?.familles).not.toContain('viande');
    }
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
    const p = planifierJour(contexte({ preferences: { ...PREFS_TEST, materiel: [] } }), entree());
    expect(p.avertissements).toContain('aucune_recette:dejeuner');
    expect(p.avertissements).toContain('aucune_recette:diner');
    expect(p.repas.map((m) => m.creneau)).toEqual(['petit_dejeuner', 'collation']);
    expect(p.relachements).toEqual(['variete', 'budget', 'calories']);
  });

  it('un reste imposé au déjeuner n’est pas remplacé ; seuls les 3 autres créneaux sont planifiés', () => {
    const ctx = contexte({ recettes: [...recettesFixture(), bowlPoulet] });
    const reste = construireRepas(ctx, bowlPoulet, 'dejeuner', DATE, 1.2, 'reste', 'bowl-poulet@2026-11-30');
    const p = planifierJour(ctx, entree({ imposes: [reste] }));
    expect(p.repas.map((m) => m.creneau)).toEqual(CRENEAUX);
    expect(p.repas[1]).toEqual(reste);
    expect(p.repas.filter((m) => m.origine === 'cuisine').map((m) => m.creneau)).toEqual(['petit_dejeuner', 'collation', 'diner']);
  });

  it('avertissements journee_depassee / journee_allegee (écart des cibles arrondi)', () => {
    const mange = planifierJour(contexte(), entree({ ajustements: { ...AJUSTEMENTS_VIDES, mangeAilleurs: { dejeuner: 2500 } } }));
    expect(mange.avertissements).toContain('journee_depassee:996');
    const seulDiner = { ...AJUSTEMENTS_VIDES, desactives: ['petit_dejeuner' as const, 'dejeuner' as const, 'collation' as const] };
    const leger = planifierJour(contexte(), entree({ ajustements: seulDiner }));
    expect(leger.avertissements).toContain('journee_allegee:1518');
  });

  it('performance : 300 recettes en moins de 1000 ms', () => {
    const ctx = contexte({ recettes: recettesDupliquees(300) });
    const debut = performance.now();
    const p = planifierJour(ctx, entree());
    expect(performance.now() - debut).toBeLessThan(1000);
    expect(p.repas.length).toBeGreaterThan(0);
  });
});
