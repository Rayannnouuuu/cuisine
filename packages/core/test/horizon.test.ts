import { describe, expect, it } from 'vitest';
import { construireRepas } from '../src/planificateur.ts';
import { facteurPourCible } from '../src/nutrition.ts';
import type { Preparation, Recette, RepasPlanifie } from '../src/types.ts';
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

describe('planifierHorizon : règles de placement', () => {
  it('place la portion sur un déjeuner emporté avant un créneau plus précoce', () => {
    const trois = DATES.slice(0, 3);
    const recettes = recettesFixture().map((r) => ({ ...r, transportable: true }));
    const prefs = { ...PREFS_TEST, joursDejeunerEmporte: [jourSemaine(trois[2] as string)] };
    const r = planifierHorizon(contexte({ recettes, preferences: prefs }), entree({ dates: trois }));
    const premier = r.preparations.find((p) => p.dateCuisson === trois[0]);
    expect(premier).toBeDefined();
    const m = repas(r).find((x) => x.date === trois[2] && x.creneau === 'dejeuner');
    expect(m?.origine).toBe('reste');
    expect(m?.preparationId).toBe(r.preparations.find((p) => p.dateCuisson === trois[0])?.id);
  });

  it('ne place aucune portion sur un créneau désactivé ou mangé ailleurs', () => {
    const ajustementsParDate = {
      [DATES[1] as string]: { ...AJUSTEMENTS_VIDES, desactives: ['dejeuner' as const] },
      [DATES[2] as string]: { ...AJUSTEMENTS_VIDES, mangeAilleurs: { diner: null } },
    };
    const r = planifierHorizon(contexte(), entree({ ajustementsParDate }));
    const restes = repas(r).filter((m) => m.origine === 'reste');
    expect(restes.some((m) => (m.date === DATES[1] && m.creneau === 'dejeuner') || (m.date === DATES[2] && m.creneau === 'diner'))).toBe(false);
    expect(restes.length).toBeGreaterThan(0);
  });

  it('une portion de reste ignore le temps de préparation du créneau où elle est mangée (I4)', () => {
    // Plats de 30 min : trop longs pour un déjeuner de semaine (20 min), mais une boîte se réchauffe.
    const recettes = recettesFixture().map((r) => (r.creneaux.includes('diner') ? { ...r, tempsCuissonMin: 20, transportable: true } : r));
    const r = planifierHorizon(contexte({ recettes }), entree({ dates: DATES.slice(0, 3) }));
    const dejeuners = repas(r).filter((m) => m.creneau === 'dejeuner');
    expect(dejeuners.length).toBeGreaterThan(0);
    expect(dejeuners.every((m) => m.origine === 'reste')).toBe(true);
  });

  it('conserve les préparations existantes passées en entrée', () => {
    const existante = { id: 'x@2026-11-30', recetteId: 'x', dateCuisson: '2026-11-30', facteurs: [1, 1], dateLimite: '2026-12-02' };
    const r = planifierHorizon(contexte(), entree({ preparations: [existante] }));
    expect(r.preparations).toContainEqual(existante);
  });
});

describe('deplacerReste', () => {
  const ctx = contexte();
  const [D0, D1, D2, D3, D4] = DATES as [string, string, string, string, string];
  const recettes = recettesFixture();
  const r = recettes.find((x) => x.creneaux.includes('dejeuner') && x.creneaux.includes('diner')) as Recette;
  const autre = recettes.find((x) => x.id !== r.id && x.creneaux.includes('dejeuner') && x.creneaux.includes('diner')) as Recette;
  const cible = (c: 'dejeuner' | 'diner') => ciblesRepas(besoinCalorique(PROFIL_TEST).cible, PROFIL_TEST.repartition, AJUSTEMENTS_VIDES).cibles[c] ?? 0;
  const f = (c: 'dejeuner' | 'diner') => facteurPourCible(r, ING, cible(c));
  const m = (rec: Recette, date: string, c: 'dejeuner' | 'diner', origine: 'cuisine' | 'reste', prep?: string) =>
    construireRepas(ctx, rec, c, date, rec === r ? f(c) : facteurPourCible(rec, ING, cible(c)), origine, prep);
  const horizonDe = (repasListe: RepasPlanifie[], prep: Preparation | undefined, dates = DATES.slice(0, 5)): PlanHorizon => ({
    jours: dates.map((d) => ({
      date: d, cibles: { cibleJourKcal: 0, cibles: {}, ecartKcal: 0, modifie: false },
      repas: repasListe.filter((x) => x.date === d), relachements: [], avertissements: [],
    })),
    preparations: prep ? [prep] : [],
  });
  const id0 = `${r.id}@${D0}`;
  const prep0 = (limite: string, facteurs: number[]): Preparation => ({ id: id0, recetteId: r.id, dateCuisson: D0, facteurs, dateLimite: limite });

  it('déplace la portion strictement après elle, dans la fenêtre, en remplaçant un repas cuisiné hors préparation', () => {
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const p1 = m(r, D1, 'dejeuner', 'reste', id0);
    const p2 = m(r, D2, 'dejeuner', 'reste', id0);
    const avantDateCuisson = m(autre, D0, 'dejeuner', 'cuisine');
    const cible3 = m(autre, D3, 'dejeuner', 'cuisine');
    const horsFenetre = m(autre, D4, 'dejeuner', 'cuisine');
    const h = horizonDe([avantDateCuisson, cuisine, p1, p2, cible3, horsFenetre], prep0(D3, [cuisine.facteur, p1.facteur, p2.facteur]));
    expect(p1.facteur).toBe(p2.facteur);
    const res = deplacerReste(ctx, h, D1, 'dejeuner', new Set());
    expect(res.perdue).toBe(false);
    const tous = repas(res.horizon);
    expect(tous.find((x) => x.date === D1 && x.creneau === 'dejeuner')).toBeUndefined();
    const nouveau = tous.find((x) => x.date === D3 && x.creneau === 'dejeuner');
    expect(nouveau).toMatchObject({ origine: 'reste', preparationId: id0, recetteId: r.id });
    expect(tous.find((x) => x.date === D4)?.origine).toBe('cuisine');
    const portions = tous.filter((x) => x.preparationId === id0 && x.origine === 'reste');
    expect(portions.map((x) => x.date)).toEqual([D2, D3]);
    expect(res.horizon.preparations[0]?.facteurs).toEqual([cuisine.facteur, ...portions.map((x) => x.facteur)]);
  });

  it('rejette les cibles antérieures à la portion, à la date de cuisson ou en dehors de la préparation', () => {
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const p2 = m(r, D2, 'dejeuner', 'reste', id0);
    const tot = m(autre, D1, 'diner', 'cuisine');          // avant la portion, après la cuisson, créneau plus tardif
    const memeJourCuisson = m(autre, D0, 'dejeuner', 'cuisine');
    const approvisionne = m(autre, D3, 'dejeuner', 'cuisine');
    const autrePrep = m(autre, D3, 'diner', 'cuisine', 'autre@2026-12-01');
    const h = horizonDe([memeJourCuisson, cuisine, tot, p2, approvisionne, autrePrep], prep0(D3, [cuisine.facteur, p2.facteur]));
    const res = deplacerReste(ctx, h, D2, 'dejeuner', new Set([D3]));
    expect(res.perdue).toBe(true);
    expect(repas(res.horizon).find((x) => x.date === D1 && x.creneau === 'diner')?.origine).toBe('cuisine');
    expect(repas(res.horizon).find((x) => x.date === D3 && x.creneau === 'dejeuner')?.origine).toBe('cuisine');
  });

  it('supprime la préparation quand la dernière portion est perdue', () => {
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const p1 = m(r, D1, 'dejeuner', 'reste', id0);
    const h = horizonDe([cuisine, p1], prep0(D3, [cuisine.facteur, p1.facteur]));
    const res = deplacerReste(ctx, h, D1, 'dejeuner', new Set());
    expect(res.perdue).toBe(true);
    expect(res.horizon.preparations).toEqual([]);
    expect(repas(res.horizon)).toHaveLength(1);
    expect(repas(res.horizon)[0]?.preparationId).toBeUndefined();
  });

  it('retire la bonne portion quand plusieurs facteurs sont égaux', () => {
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const p1 = { ...m(r, D1, 'dejeuner', 'reste', id0), facteur: cuisine.facteur + 0.1 };
    const p2 = { ...m(r, D2, 'dejeuner', 'reste', id0), facteur: cuisine.facteur };
    const h = horizonDe([cuisine, p1, p2], prep0(D3, [cuisine.facteur, p1.facteur, p2.facteur]));
    const res = deplacerReste(ctx, h, D2, 'dejeuner', new Set());
    expect(res.horizon.preparations[0]?.facteurs).toEqual([cuisine.facteur, p1.facteur]);
  });

  it('ignore une cible dont le créneau est désactivé à cette date', () => {
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const p1 = m(r, D1, 'dejeuner', 'reste', id0);
    const c3 = m(autre, D3, 'dejeuner', 'cuisine');
    const h = horizonDe([cuisine, p1, c3], prep0(D3, [cuisine.facteur, p1.facteur]));
    const aj = { [D3]: { ...AJUSTEMENTS_VIDES, desactives: ['dejeuner' as const] } };
    expect(deplacerReste(ctx, h, D1, 'dejeuner', new Set(), aj).perdue).toBe(true);
    expect(deplacerReste(ctx, h, D1, 'dejeuner', new Set()).perdue).toBe(false);
  });

  it('déplace une portion vers un déjeuner de semaine même si la recette dépasse son temps maximal (I4)', () => {
    const long = { ...r, tempsCuissonMin: 20, transportable: true };
    const ctxLong = contexte({ recettes: [...recettes.filter((x) => x.id !== r.id), long] });
    const cuisine = construireRepas(ctxLong, long, 'diner', D0, f('diner'), 'cuisine', id0);
    const p1 = construireRepas(ctxLong, long, 'dejeuner', D1, f('dejeuner'), 'reste', id0);
    const c3 = m(autre, D3, 'dejeuner', 'cuisine');
    const h = horizonDe([cuisine, p1, c3], prep0(D3, [cuisine.facteur, p1.facteur]));
    const res = deplacerReste(ctxLong, h, D1, 'dejeuner', new Set());
    expect(res.perdue).toBe(false);
    expect(repas(res.horizon).find((x) => x.date === D3 && x.creneau === 'dejeuner')).toMatchObject({ origine: 'reste', recetteId: r.id });
  });

  it('lève une erreur pour un repas qui n’est pas un reste', () => {
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const h = horizonDe([cuisine], prep0(D3, [cuisine.facteur]));
    expect(() => deplacerReste(ctx, h, D0, 'diner', new Set())).toThrow(/reste/);
    expect(() => deplacerReste(ctx, h, D1, 'dejeuner', new Set())).toThrow(/reste/);
    const orphelin = m(r, D1, 'dejeuner', 'reste', 'inconnu@x');
    expect(() => deplacerReste(ctx, horizonDe([orphelin], undefined), D1, 'dejeuner', new Set())).toThrow(/reste/);
  });
});
