import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AJUSTEMENTS_VIDES, GOUT_VIDE, ajouterJours, besoinCalorique, chargerIngredients, ciblesRepas, creerRng, estAutorisee, planifierHorizon, recalculerApresReglages,
  verifierHorizon,
} from '../src/index.ts';
import { PREFS_A, PROFIL_A } from '../../../scripts/profils.ts';
import type {
  Accompagnement, ContextePlan, ExtraitCiqual, Ingredient, IngredientSource, PlanHorizon, Recette, RepasPlanifie,
} from '../src/index.ts';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data');
const lire = <T>(f: string): T => JSON.parse(readFileSync(join(racine, f), 'utf8')) as T;
const recettes: Recette[] = readdirSync(join(racine, 'recettes')).filter((f) => f.endsWith('.json')).sort()
  .flatMap((f) => lire<Recette[]>(`recettes/${f}`));
const ingredients = chargerIngredients(lire<IngredientSource[]>('ingredients.json'), lire<ExtraitCiqual>('ciqual-extrait.json'));
const accompagnements = lire<Accompagnement[]>('accompagnements.json');
const parId = new Map(recettes.map((r) => [r.id, r]));

/** Le brief cite `boeuf`, mais avec creerRng(7) aucun repas de ces 4 jours n'en contient : on exclut `soja`, présent dans J1. */
const FAMILLE = 'soja';
const J1 = '2026-12-07';
const DATES = [0, 1, 2, 3].map((i) => ajouterJours(J1, i));
const APPRO = new Set([J1]);
const ctxDe = (o: Partial<ContextePlan> & { poidsKg?: number; budget?: number; exclues?: string[] } = {}): ContextePlan => ({
  profil: {
    ...PROFIL_A, poidsKg: o.poidsKg ?? PROFIL_A.poidsKg,
    budgets: o.budget === undefined ? PROFIL_A.budgets
      : { petit_dejeuner: o.budget, dejeuner: o.budget, collation: o.budget, diner: o.budget },
  },
  preferences: { ...PREFS_A, famillesExclues: [...PREFS_A.famillesExclues, ...(o.exclues ?? [])] },
  recettes, ingredients, prixUtilisateur: {}, gout: GOUT_VIDE, rng: creerRng(7), accompagnements, ...(o.gout ? { gout: o.gout } : {}),
});
const tous = (h: PlanHorizon): RepasPlanifie[] => h.jours.flatMap((j) => j.repas);
const jour = (h: PlanHorizon, d: string) => h.jours.find((j) => j.date === d)!;
const contientFamille = (m: RepasPlanifie): boolean => (parId.get(m.recetteId) as Recette).lignes
  .some((l) => (ingredients.get(l.ingredientId) as Ingredient).familles.includes(FAMILLE));

describe('recalculerApresReglages (§4.4)', () => {
  let h: PlanHorizon;
  beforeAll(() => {
    h = planifierHorizon(ctxDe(), {
      dates: DATES, historique: [], ajustementsParDate: {}, conserves: [], preparations: [],
    });
  });
  const options = { joursApprovisionnes: APPRO, ingredientsAchetes: new Set<string>() };

  it('le plan de départ contient la famille exclue le premier jour (prérequis des tests)', () => {
    expect(jour(h, J1).repas.some(contientFamille)).toBe(true);
    expect(verifierHorizon(h)).toEqual([]);
  });

  it('goûts : horizon identique', () => {
    const r = recalculerApresReglages(ctxDe(), h, [], ['gouts'], options);
    expect(r.horizon).toBe(h);
    expect(recalculerApresReglages(ctxDe(), h, [], [], options).horizon).toBe(h);
  });

  it('nouvelle exclusion (famille soja : petit-déjeuner et déjeuner de J1)', () => {
    const r = recalculerApresReglages(ctxDe({ exclues: [FAMILLE] }), h, [], ['exclusions'], options);
    const apres = r.horizon;
    for (const d of DATES.slice(1)) for (const m of jour(apres, d).repas) expect(contientFamille(m), `${d} ${m.recetteId}`).toBe(false);
    const avant = jour(h, J1).repas;
    for (const m of avant) {
      const n = jour(apres, J1).repas.find((x) => x.creneau === m.creneau);
      if (contientFamille(m)) expect(n?.recetteId).not.toBe(m.recetteId);
      else expect(n).toEqual(m);
    }
    for (const m of jour(apres, J1).repas) expect(contientFamille(m)).toBe(false);
    expect(verifierHorizon(apres)).toEqual([]);
    expect(new Set(r.achatsEnPlus).size).toBe(r.achatsEnPlus.length);
    expect(r.achatsEnPlus.length).toBeGreaterThan(0);
  });

  it('cibles (poids 80 → 90)', () => {
    const ctx = ctxDe({ poidsKg: 90 });
    const r = recalculerApresReglages(ctx, h, [], ['cibles'], options);
    const apres = r.horizon;
    const nouvellesCibles = ciblesRepas(besoinCalorique(ctx.profil).cible, ctx.profil.repartition, AJUSTEMENTS_VIDES).cibles;
    const j1 = jour(apres, J1);
    expect(j1.repas.map((m) => m.recetteId)).toEqual(jour(h, J1).repas.map((m) => m.recetteId));
    expect(j1.repas.filter((m) => m.statut === 'prevu').some((m, i) => m.facteur !== jour(h, J1).repas[i]?.facteur)).toBe(true);
    expect(j1.cibles).not.toEqual(jour(h, J1).cibles);
    for (const d of DATES.slice(1)) {
      const j = jour(apres, d);
      for (const m of j.repas) {
        const cible = nouvellesCibles[m.creneau] as number; // PlanJour.cibles omet les créneaux imposés (restes)
        const ok = Math.abs(m.nutriments.kcal - cible) <= 0.1 * cible + 1e-9;
        expect(ok || j.relachements.includes('calories'), `${d} ${m.creneau} ${m.origine} ${m.nutriments.kcal} / ${cible} ${j.relachements}`).toBe(true);
      }
    }
    expect(verifierHorizon(apres)).toEqual([]);
  });

  it('budgets (5 € → 3 €)', () => {
    const r = recalculerApresReglages(ctxDe({ budget: 3 }), h, [], ['budgets'], options);
    expect(jour(r.horizon, J1)).toBe(jour(h, J1));
    for (const d of DATES.slice(1)) for (const m of jour(r.horizon, d).repas) {
      expect(m.coutEur, `${d} ${m.creneau}`).toBeLessThanOrEqual(3 * 1.25 + 1e-9);
    }
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });

  it('un repas mangé n\'est jamais modifié', () => {
    const cible = jour(h, J1).repas.find(contientFamille) as RepasPlanifie;
    const mange: PlanHorizon = {
      ...h, jours: h.jours.map((j) => (j.date !== J1 ? j : {
        ...j, repas: j.repas.map((m) => (m === cible ? { ...m, statut: 'mange' as const } : m)),
      })),
    };
    const r = recalculerApresReglages(ctxDe({ exclues: [FAMILLE] }), mange, [], ['exclusions'], options);
    expect(jour(r.horizon, J1).repas.find((m) => m.creneau === cible.creneau)).toEqual({ ...cible, statut: 'mange' });
  });

  it('C2 : les avertissements de planifierHorizon sont repris', () => {
    const ctx = ctxDe({ exclues: [FAMILLE] });
    const r = recalculerApresReglages(ctx, h, [], ['exclusions'], options);
    for (const a of r.horizon.avertissements ?? []) expect(r.avertissements).toContain(a);
  });

  it('un repas non prévu n\'est pas remplacé même s\'il est interdit', () => {
    const cible = jour(h, J1).repas.find(contientFamille) as RepasPlanifie;
    const ailleurs: PlanHorizon = {
      ...h, jours: h.jours.map((j) => (j.date !== J1 ? j : {
        ...j, repas: j.repas.map((m) => (m === cible ? { ...m, statut: 'mange_ailleurs' as const } : m)),
      })),
    };
    const ctx = ctxDe({ exclues: [FAMILLE] });
    const r = recalculerApresReglages(ctx, ailleurs, [], ['exclusions'], options);
    expect(jour(r.horizon, J1).repas.find((m) => m.creneau === cible.creneau)).toEqual({ ...cible, statut: 'mange_ailleurs' });
    expect(estAutorisee(parId.get(cible.recetteId) as Recette, cible.creneau, J1, ctx.preferences, ingredients, GOUT_VIDE).ok).toBe(false);
  });
});
