import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AJUSTEMENTS_VIDES, GOUT_VIDE, ajouterJours, besoinCalorique, changerStatutRepas, chargerIngredients, ciblesRepas, creerRng,
  estAutorisee, planifierHorizon, recalculerApresReglages, verifierHorizon,
} from '../src/index.ts';
import { avecAccompagnement } from '../src/accompagnement.ts';
import { PREFS_A, PROFIL_A } from '../../../scripts/profils.ts';
import type {
  Accompagnement, ChangementReglages, ContextePlan, ExtraitCiqual, Ingredient, IngredientSource, PlanHorizon, Recette,
  RepasPlanifie,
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
const ctxDe = (o: Partial<ContextePlan> & { poidsKg?: number; budget?: number; exclues?: string[]; ingredientsExclus?: string[] } = {}): ContextePlan => ({
  profil: {
    ...PROFIL_A, poidsKg: o.poidsKg ?? PROFIL_A.poidsKg,
    budgets: o.budget === undefined ? PROFIL_A.budgets
      : { petit_dejeuner: o.budget, dejeuner: o.budget, collation: o.budget, diner: o.budget },
  },
  preferences: {
    ...PREFS_A, famillesExclues: [...PREFS_A.famillesExclues, ...(o.exclues ?? [])],
    ingredientsExclus: o.ingredientsExclus ?? [],
  },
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
  it('exclusions + cibles ensemble : repas interdits remplacés, autres repas prévus réajustés', () => {
    const ctx = ctxDe({ exclues: [FAMILLE], poidsKg: 90 });
    const r = recalculerApresReglages(ctx, h, [], ['exclusions', 'cibles'], options);
    const avant = jour(h, J1).repas;
    const apres = jour(r.horizon, J1).repas;
    expect(apres.some(contientFamille)).toBe(false);
    for (const m of avant) {
      const n = apres.find((x) => x.creneau === m.creneau) as RepasPlanifie;
      if (contientFamille(m)) expect(n.recetteId).not.toBe(m.recetteId);
      else {
        expect(n.recetteId).toBe(m.recetteId);
        expect(n.facteur).not.toBe(m.facteur);
      }
    }
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });

  it('C2/C11 : les avertissements de planifierHorizon sont repris, avant ceux des remplacements', () => {
    const ctx = ctxDe({ budget: 0.3, exclues: [FAMILLE] });
    const r = recalculerApresReglages(ctx, h, [], ['budgets', 'exclusions'], options);
    const venus = r.horizon.avertissements ?? [];
    expect(venus.some((a) => a.startsWith('portions_achetees_perdues:'))).toBe(true);
    expect(r.avertissements.slice(0, venus.length)).toEqual(venus);
  });
});

describe('recalculerApresReglages : accompagnement devenu interdit (C10)', () => {
  const appro = new Set([J1]);
  const POMME = 'pomme';
  let h: PlanHorizon;
  beforeAll(() => {
    const ctx = ctxDe();
    const base = planifierHorizon(ctx, { dates: DATES, historique: [], ajustementsParDate: {}, conserves: [], preparations: [] });
    const a = accompagnements.find((x) => x.ingredientId === POMME) as Accompagnement;
    h = {
      ...base, jours: base.jours.map((j) => (j.date !== J1 ? j : {
        ...j, repas: j.repas.map((m) => (m.creneau === 'diner' ? avecAccompagnement(ctx, m, a, a.pasMin) : m)),
      })),
    };
  });

  it('un accompagnement exclu est reconstruit, la recette reste', () => {
    const diner = jour(h, J1).repas.find((m) => m.creneau === 'diner') as RepasPlanifie;
    expect(diner.accompagnement?.ingredientId).toBe(POMME);
    expect((parId.get(diner.recetteId) as Recette).lignes.some((l) => l.ingredientId === POMME)).toBe(false);
    const res = recalculerApresReglages(ctxDe({ ingredientsExclus: [POMME] }), h, [], ['exclusions'], { joursApprovisionnes: appro });
    for (const m of tous(res.horizon).filter((x) => x.statut === 'prevu')) {
      expect(m.accompagnement?.ingredientId, `${m.date} ${m.creneau}`).not.toBe(POMME);
    }
    expect(jour(res.horizon, J1).repas.find((x) => x.creneau === 'diner')?.recetteId).toBe(diner.recetteId);
    expect(verifierHorizon(res.horizon)).toEqual([]);
  });
});

describe('recalculerApresReglages : reste non prévu d\'un lot replanifié (I-1)', () => {
  // Aucun jour approvisionné : la cuisson, prévue, est replanifiée ; son lot n'est donc pas gardé.
  const sansAppro = { joursApprovisionnes: new Set<string>() };
  const ctx = ctxDe();
  const h = planifierHorizon(ctx, { dates: DATES, historique: [], ajustementsParDate: {}, conserves: [], preparations: [] });
  const reste = tous(h).find((m) => m.origine === 'reste' && m.date > J1) as RepasPlanifie;
  const ajustementsParDate = { [reste.date]: { ...AJUSTEMENTS_VIDES, mangeAilleurs: { [reste.creneau]: null } } };
  const ailleurs = changerStatutRepas(ctx, h, reste.date, reste.creneau, 'mange_ailleurs', [], { ajustementsParDate }).horizon;

  it('prérequis : un reste après J1, dont la cuisson est prévue dans l\'horizon', () => {
    expect(reste).toBeDefined();
    expect(tous(h).find((m) => m.preparationId === reste.preparationId && m.origine === 'cuisine')?.statut).toBe('prevu');
    expect(jour(ailleurs, reste.date).repas.find((m) => m.creneau === reste.creneau)?.statut).toBe('mange_ailleurs');
  });

  const cas: [ChangementReglages, ContextePlan][] = [
    ['exclusions', ctxDe({ exclues: [FAMILLE] })], ['cibles', ctxDe({ poidsKg: 90 })], ['budgets', ctxDe({ budget: 3 })],
  ];
  it.each(cas)('%s : le jour garde ses 4 repas, le reste garde son statut, horizon cohérent', (changement, nouveau) => {
    const r = recalculerApresReglages(nouveau, ailleurs, [], [changement], { ...sansAppro, ajustementsParDate });
    const j = jour(r.horizon, reste.date);
    expect(j.repas.map((m) => m.creneau)).toEqual(['petit_dejeuner', 'dejeuner', 'collation', 'diner']);
    const m = j.repas.find((x) => x.creneau === reste.creneau);
    expect(m).toMatchObject({ recetteId: reste.recetteId, statut: 'mange_ailleurs', facteur: reste.facteur });
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });
});

describe('recalculerApresReglages : reste d\'un jour approvisionné dont la cuisson est replanifiée', () => {
  it('le reste (jour approvisionné) est gardé, détaché, avec son statut ; l\'horizon est cohérent', () => {
    const ctx = ctxDe();
    const h = planifierHorizon(ctx, { dates: DATES, historique: [], ajustementsParDate: {}, conserves: [], preparations: [] });
    const reste = tous(h).find((m) => m.origine === 'reste' && m.date > J1) as RepasPlanifie;
    const joursApprovisionnes = new Set([reste.date]); // la cuisson, sur un jour non approvisionné, sera replanifiée
    expect(joursApprovisionnes.has(tous(h).find((m) => m.preparationId === reste.preparationId && m.origine === 'cuisine')!.date)).toBe(false);
    const r = recalculerApresReglages(ctxDe({ poidsKg: 90 }), h, [], ['cibles'], { joursApprovisionnes, ingredientsAchetes: new Set<string>() });
    expect(verifierHorizon(r.horizon)).toEqual([]);
    const m = jour(r.horizon, reste.date).repas.find((x) => x.creneau === reste.creneau)!;
    expect(m).toBeDefined();
    expect(m.origine).toBe('cuisine');
    expect(m.preparationId).toBeUndefined();
    expect(m.statut).toBe(reste.statut);
  });
});

describe('recalculerApresReglages : reste prévu d\'une cuisson déjà faite (relecture finale du plan 4)', () => {
  // La cuisson est mangée : ses portions sont dans le frigo. Aucun jour approvisionné : sans protection, le reste
  // prévu serait replanifié avec les nouveaux budgets ou la règle J + 2, et perdu (`portions_achetees_perdues`).
  const sansAppro = { joursApprovisionnes: new Set<string>() };
  const ctx = ctxDe();
  const h = planifierHorizon(ctx, { dates: DATES, historique: [], ajustementsParDate: {}, conserves: [], preparations: [] });
  const reste = tous(h).find((m) => m.origine === 'reste' && m.date > J1) as RepasPlanifie;
  const cuisson = tous(h).find((m) => m.preparationId === reste.preparationId && m.origine === 'cuisine') as RepasPlanifie;
  const mangee = changerStatutRepas(ctx, h, cuisson.date, cuisson.creneau, 'mange', []).horizon;

  it('prérequis : la cuisson est mangée, son reste est prévu plus tard', () => {
    expect(jour(mangee, cuisson.date).repas.find((m) => m.creneau === cuisson.creneau)?.statut).toBe('mange');
    expect(jour(mangee, reste.date).repas.find((m) => m.creneau === reste.creneau)).toMatchObject({ statut: 'prevu', origine: 'reste' });
  });

  const cas: [ChangementReglages, ContextePlan][] = [
    ['budgets', ctxDe({ budget: 0.5 })], ['cibles', ctxDe({ poidsKg: 90 })],
  ];
  it.each(cas)('%s : le reste reste en place, mêmes portion et préparation, sans portion perdue', (changement, nouveau) => {
    const r = recalculerApresReglages(nouveau, mangee, [], [changement], sansAppro);
    const m = jour(r.horizon, reste.date).repas.find((x) => x.creneau === reste.creneau);
    expect(m).toMatchObject({ recetteId: reste.recetteId, origine: 'reste', preparationId: reste.preparationId, facteur: reste.facteur, statut: 'prevu' });
    expect(r.avertissements.filter((a) => a.startsWith('portions_achetees_perdues:'))).toEqual([]);
    expect(r.horizon.preparations.find((p) => p.id === reste.preparationId)?.facteurs.length)
      .toBe(h.preparations.find((p) => p.id === reste.preparationId)?.facteurs.length);
  });

  it('cuisson dans l\'historique : le reste prévu est gardé de même', () => {
    const avant = tous(mangee).filter((m) => m.date < reste.date);
    const suite: PlanHorizon = { jours: mangee.jours.filter((j) => j.date >= reste.date), preparations: mangee.preparations };
    const r = recalculerApresReglages(ctxDe({ budget: 0.5 }), suite, avant, ['budgets'], sansAppro);
    expect(jour(r.horizon, reste.date).repas.find((x) => x.creneau === reste.creneau))
      .toMatchObject({ recetteId: reste.recetteId, origine: 'reste', preparationId: reste.preparationId });
  });

  it('exclusion de la recette elle-même : le reste interdit part, la perte est signalée', () => {
    const exclue = ctxDe({ gout: { ...GOUT_VIDE, exclues: [reste.recetteId] } });
    const r = recalculerApresReglages(exclue, mangee, [], ['exclusions'], sansAppro);
    expect(tous(r.horizon).some((m) => m.date > cuisson.date && m.recetteId === reste.recetteId && m.statut === 'prevu')).toBe(false);
    expect(r.avertissements.some((a) => a.startsWith(`portions_achetees_perdues:${reste.preparationId}:`))).toBe(true);
  });
});
