import { describe, expect, it } from 'vitest';
import { ajouterJours, ecartJours, jourSemaine } from '../src/dates.ts';
import { deplacerReste, planifierHorizon } from '../src/horizon.ts';
import type { EntreeHorizon, PlanHorizon } from '../src/horizon.ts';
import type { ContextePlan } from '../src/planificateur.ts';
import { creerRng } from '../src/rng.ts';
import { ciblesRepas } from '../src/repartition.ts';
import { besoinCalorique } from '../src/calories.ts';
import { AJUSTEMENTS_VIDES, GOUT_VIDE } from '../src/types.ts';
import { ING, PREFS_TEST, PROFIL_TEST, recettesFixture } from './fixtures.ts';

const DEBUT = '2026-12-01';
const DATES = Array.from({ length: 14 }, (_, i) => ajouterJours(DEBUT, i));
const contexte = (o: Partial<ContextePlan> = {}): ContextePlan => ({
  profil: PROFIL_TEST, preferences: PREFS_TEST, recettes: recettesFixture(), ingredients: ING,
  prixUtilisateur: {}, gout: GOUT_VIDE, rng: creerRng(7), ...o,
});
const entree = (o: Partial<EntreeHorizon> = {}): EntreeHorizon => ({
  dates: DATES, historique: [], ajustementsParDate: {}, conserves: [], preparations: [], ...o,
});
const repas = (h: PlanHorizon) => h.jours.flatMap((j) => j.repas);
const cibleDe = (date: string, c: 'dejeuner' | 'diner'): number =>
  ciblesRepas(besoinCalorique(PROFIL_TEST).cible, PROFIL_TEST.repartition, AJUSTEMENTS_VIDES).cibles[c] ?? 0;

describe('planifierHorizon', () => {
  const h = planifierHorizon(contexte(), entree());

  it('planifie chaque date et crée au moins une préparation', () => {
    expect(h.jours.map((j) => j.date)).toEqual(DATES);
    expect(h.preparations.length).toBeGreaterThan(0);
    expect(repas(h).some((m) => m.origine === 'reste')).toBe(true);
  });

  it('respecte la fenêtre de conservation, une portion par date et la cible ±10 %', () => {
    for (const p of h.preparations) {
      expect(ecartJours(p.dateCuisson, p.dateLimite)).toBeLessThanOrEqual(3);
      expect(p.id).toBe(`${p.recetteId}@${p.dateCuisson}`);
      const liees = repas(h).filter((m) => m.preparationId === p.id);
      expect(liees.filter((m) => m.origine === 'cuisine')).toHaveLength(1);
      const portions = liees.filter((m) => m.origine === 'reste');
      expect(portions.length).toBeGreaterThan(0);
      expect(p.facteurs).toHaveLength(1 + portions.length);
      expect(new Set(liees.map((m) => m.date)).size).toBe(liees.length);
      for (const m of portions) {
        expect(m.date > p.dateCuisson && m.date <= p.dateLimite).toBe(true);
        const cible = cibleDe(m.date, m.creneau as 'dejeuner');
        expect(Math.abs(m.nutriments.kcal - cible)).toBeLessThanOrEqual(0.1 * cible);
      }
    }
  });

  it('est déterministe', () => {
    expect(planifierHorizon(contexte(), entree())).toEqual(h);
  });

  it('préfère les déjeuners des jours emportés', () => {
    const portions = repas(h).filter((m) => m.origine === 'reste');
    const emporte = portions.filter((m) => m.creneau === 'dejeuner' && PREFS_TEST.joursDejeunerEmporte.includes(jourSemaine(m.date)));
    expect(emporte.length).toBeGreaterThan(0);
  });

  it('ne produit aucun reste quand restes.actif = false', () => {
    const ctx = contexte({ preferences: { ...PREFS_TEST, restes: { ...PREFS_TEST.restes, actif: false } } });
    const r = planifierHorizon(ctx, entree());
    expect(r.preparations).toEqual([]);
    expect(repas(r).some((m) => m.origine === 'reste' || m.preparationId !== undefined)).toBe(false);
  });

  it('conserve à l’identique un jour approvisionné', () => {
    const conserves = h.jours[1]?.repas ?? [];
    const r = planifierHorizon(contexte({ rng: creerRng(99) }), entree({ conserves, preparations: [] }));
    expect(r.jours[1]?.repas).toEqual(conserves);
  });
});

describe('deplacerReste', () => {
  const ctx = contexte();
  const h = planifierHorizon(ctx, entree());
  const prep = h.preparations[0];
  const portion = repas(h).find((m) => m.origine === 'reste' && m.preparationId === prep?.id);

  it('déplace la portion sur un repas cuisiné libre ultérieur de la fenêtre', () => {
    if (!prep || !portion) throw new Error('préparation attendue');
    const r = deplacerReste(ctx, h, portion.date, portion.creneau, new Set());
    if (r.perdue) {
      expect(r.horizon.preparations.find((p) => p.id === prep.id)?.facteurs).toHaveLength(prep.facteurs.length - 1);
    } else {
      const apres = repas(r.horizon).filter((m) => m.preparationId === prep.id && m.origine === 'reste');
      expect(apres).toHaveLength(prep.facteurs.length - 1);
      expect(apres.every((m) => m.date <= prep.dateLimite)).toBe(true);
    }
  });

  it('renvoie perdue quand aucun créneau ultérieur n’est libre', () => {
    if (!prep || !portion) throw new Error('préparation attendue');
    const approvisionnes = new Set(DATES);
    const r = deplacerReste(ctx, h, portion.date, portion.creneau, approvisionnes);
    expect(r.perdue).toBe(true);
    expect(repas(r.horizon).some((m) => m.date === portion.date && m.creneau === portion.creneau)).toBe(false);
    expect(r.horizon.preparations.find((p) => p.id === prep.id)?.facteurs).toHaveLength(prep.facteurs.length - 1);
  });
});
