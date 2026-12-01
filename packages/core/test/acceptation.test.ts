import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AJUSTEMENTS_VIDES, GOUT_VIDE, besoinCalorique, chargerIngredients, ciblesRepas,
  creerRng, ecartJours, famillesExclues, ajouterJours, grammes, listeCourses, objectifsJour,
  planifierHorizon, validerIngredient, validerRecette,
} from '../src/index.ts';
import { PREFS_A, PREFS_B, PROFIL_A, PROFIL_B } from './profils-acceptation.ts';
import type {
  ContextePlan, ExtraitCiqual, Ingredient, IngredientSource, PlanHorizon, Preferences, Profil, Recette, RepasPlanifie,
} from '../src/index.ts';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data');
const lire = <T>(f: string): T => JSON.parse(readFileSync(join(racine, f), 'utf8')) as T;

const extrait = lire<ExtraitCiqual>('ciqual-extrait.json');
const sources = lire<IngredientSource[]>('ingredients.json');
const recettes: Recette[] = readdirSync(join(racine, 'recettes')).filter((f) => f.endsWith('.json')).sort()
  .flatMap((f) => lire<Recette[]>(`recettes/${f}`));
const ingredients = chargerIngredients(sources, extrait);
const parId = new Map(recettes.map((r) => [r.id, r]));

const DEBUT = '2026-12-07';
const DATES = Array.from({ length: 30 }, (_, i) => ajouterJours(DEBUT, i));
interface Cas { nom: 'A' | 'B'; profil: Profil; preferences: Preferences; exclues: string[]; part: number }

const CAS: Cas[] = [
  { nom: 'A', profil: PROFIL_A, preferences: PREFS_A, exclues: ['poisson', 'fruits_de_mer'], part: 0.1 },
  { nom: 'B', profil: PROFIL_B, preferences: PREFS_B, exclues: ['viande', 'poisson', 'fruits_a_coque'], part: 0.2 },
];

const planifier = (c: Cas): { ctx: ContextePlan; h: PlanHorizon } => {
  const ctx: ContextePlan = {
    profil: c.profil, preferences: c.preferences, recettes, ingredients, prixUtilisateur: {}, gout: GOUT_VIDE, rng: creerRng(2026),
  };
  const h = planifierHorizon(ctx, { dates: DATES, historique: [], ajustementsParDate: {}, conserves: [], preparations: [] });
  return { ctx, h };
};

describe('critère 11 : données', () => {
  it('chaque ingrédient et chaque recette sont valides, reliés à Ciqual et à un prix', () => {
    for (const s of sources) {
      expect(validerIngredient(s, extrait), s.id).toEqual([]);
      expect(Object.hasOwn(extrait, s.ciqualCode), s.id).toBe(true);
      expect(s.prix, s.id).toBeGreaterThan(0);
    }
    for (const r of recettes) expect(validerRecette(r, ingredients), r.id).toEqual([]);
  });
});

describe.each(CAS)('profil $nom : 30 jours sur les vraies données', (c) => {
  let ctx: ContextePlan;
  let h: PlanHorizon;
  let tous: RepasPlanifie[];
  beforeAll(() => {
    ({ ctx, h } = planifier(c));
    tous = h.jours.flatMap((j) => j.repas);
  });

  it('planifie 30 jours de 4 repas', () => {
    expect(h.jours).toHaveLength(30);
    for (const j of h.jours) {
      expect(j.avertissements, j.date).toEqual([]);
      expect(j.repas, j.date).toHaveLength(4);
    }
  });

  it('critère 2 : calories du jour à ±5 %, ou ±10 % avec relâchement calories', () => {
    const cible = besoinCalorique(c.profil).cible;
    for (const j of h.jours) {
      const kcal = j.repas.reduce((s, m) => s + m.nutriments.kcal, 0);
      const ecart = Math.abs(kcal - cible) / cible;
      const ok = ecart <= 0.05 || (j.relachements.includes('calories') && ecart <= 0.1);
      expect(ok, `${j.date} : ${kcal.toFixed(0)} / ${cible} (${(ecart * 100).toFixed(1)} %)`).toBe(true);
    }
  });

  it('critère 3 : budget par repas', () => {
    for (const j of h.jours) {
      for (const m of j.repas) {
        const b = c.profil.budgets[m.creneau];
        const msg = `${j.date} ${m.creneau} ${m.recetteId} ${m.coutEur.toFixed(2)} / ${b}`;
        expect(m.coutEur <= b * 1.25 + 1e-9, msg).toBe(true);
        if (m.coutEur > b * 1.1 + 1e-9) expect(j.relachements, msg).toContain('budget');
      }
    }
  });

  it('critère 4 : aucune famille exclue', () => {
    const exclues = famillesExclues(c.preferences);
    for (const f of c.exclues) expect(exclues.has(f)).toBe(true);
    for (const m of tous) {
      const r = parId.get(m.recetteId) as Recette;
      for (const l of r.lignes) {
        const fam = (ingredients.get(l.ingredientId) as Ingredient).familles;
        for (const f of c.exclues) expect(fam.includes(f), `${m.date} ${r.id} ${l.ingredientId}`).toBe(false);
      }
    }
  });

  it('critère 5 : variété sur les 14 premiers jours', () => {
    const jours = h.jours.slice(0, 14);
    const derniere = new Map<string, string>();
    for (const j of jours) {
      if (j.relachements.includes('variete')) { for (const m of j.repas) if (m.origine === 'cuisine') derniere.set(m.recetteId, j.date); continue; }
      for (const m of j.repas) {
        if (m.origine !== 'cuisine') continue;
        const prec = derniere.get(m.recetteId);
        if (prec !== undefined) expect(ecartJours(prec, j.date), `${m.recetteId} ${prec} → ${j.date}`).toBeGreaterThanOrEqual(7);
        derniere.set(m.recetteId, j.date);
      }
    }
    const principaux = jours.flatMap((j) => j.repas.filter((m) => m.creneau === 'dejeuner' || m.creneau === 'diner')
      .sort((a, b) => (a.creneau === 'dejeuner' ? -1 : 1) - (b.creneau === 'dejeuner' ? -1 : 1)).map((m) => ({ j, m })));
    for (let i = 1; i < principaux.length; i++) {
      const a = principaux[i - 1], b = principaux[i];
      if (!a || !b || b.j.relachements.includes('variete') || a.m.origine === 'reste' || b.m.origine === 'reste') continue;
      const pa = (parId.get(a.m.recetteId) as Recette).proteinePrincipale;
      const pb = (parId.get(b.m.recetteId) as Recette).proteinePrincipale;
      expect(pa === pb, `${a.m.date} ${a.m.creneau} → ${b.m.date} ${b.m.creneau} : ${pa}`).toBe(false);
    }
  });

  it('critère 6 : satiété', () => {
    const principaux = tous.filter((m) => m.creneau === 'dejeuner' || m.creneau === 'diner');
    const ok = principaux.filter((m) => m.nutriments.proteines >= 25 && m.nutriments.fibres >= 7).length / principaux.length;
    expect(ok).toBeGreaterThanOrEqual(0.9);
    const jOk = h.jours.filter((j) => objectifsJour(j.repas, c.profil.poidsKg).fibres && j.repas.reduce((s, m) => s + m.nutriments.fibres, 0) >= 30).length / 30;
    expect(jOk).toBeGreaterThanOrEqual(0.8);
  });

  it('relâchements rares', () => {
    const rel = h.jours.filter((j) => j.relachements.length > 0).length / 30;
    expect(rel).toBeLessThan(c.part);
  });

  it('est déterministe', () => {
    expect(planifier(c).h).toEqual(h);
  });
});

describe('critère 13 : restes sur les vraies données (profil A)', () => {
  const { h } = planifier(CAS[0] as Cas);
  const tous = h.jours.flatMap((j) => j.repas);
  const cibleCreneau = (date: string, cr: 'dejeuner' | 'diner'): number =>
    ciblesRepas(besoinCalorique(PROFIL_A).cible, PROFIL_A.repartition, AJUSTEMENTS_VIDES).cibles[cr] ?? 0;

  it('produit des restes', () => {
    expect(h.preparations.length).toBeGreaterThan(0);
    expect(tous.some((m) => m.origine === 'reste')).toBe(true);
  });

  it('portions dans la fenêtre, jamais deux le même jour, à ±10 % de la cible', () => {
    for (const p of h.preparations) {
      expect(ecartJours(p.dateCuisson, p.dateLimite)).toBeLessThanOrEqual(3);
      const liees = tous.filter((m) => m.preparationId === p.id);
      expect(new Set(liees.map((m) => m.date)).size, p.id).toBe(liees.length);
      for (const m of liees.filter((x) => x.origine === 'reste')) {
        expect(m.date > p.dateCuisson && m.date <= p.dateLimite, `${p.id} ${m.date}`).toBe(true);
        expect(m.creneau === 'dejeuner' || m.creneau === 'diner').toBe(true);
        const cible = cibleCreneau(m.date, m.creneau as 'dejeuner');
        expect(Math.abs(m.nutriments.kcal - cible), `${p.id} ${m.date}`).toBeLessThanOrEqual(0.1 * cible);
      }
    }
  });

  it('la liste de courses compte la quantité cuisinée une seule fois', () => {
    const p = h.preparations.find((x) => tous.filter((m) => m.preparationId === x.id).length >= 2);
    expect(p).toBeDefined();
    if (!p) return;
    const r = parId.get(p.recetteId) as Recette;
    const liees = tous.filter((m) => m.preparationId === p.id);
    const liste = listeCourses(liees, [p], parId, ingredients, {}, new Set(), DEBUT, ajouterJours(DEBUT, 29));
    const l = r.lignes.find((x) => x.ajustable);
    expect(l).toBeDefined();
    if (!l) return;
    const ing = ingredients.get(l.ingredientId) as Ingredient;
    const attendu = grammes(l, ing) * p.facteurs.reduce((s, f) => s + f, 0);
    const obtenu = liste.lignes.find((x) => x.ingredientId === l.ingredientId)?.grammes ?? 0;
    expect(obtenu).toBeCloseTo(attendu, 6);
    expect(liees.length).toBeGreaterThanOrEqual(2);
  });
});
