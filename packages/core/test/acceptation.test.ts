import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AJUSTEMENTS_VIDES, CRENEAUX_PRINCIPAUX, GOUT_VIDE, VARIETE_PETITS_JOURS, avecBudgetsDeduits, besoinCalorique, chargerIngredients, ciblesRepas,
  creerRng, ecartJours, estPlaisir, famillesExclues, ajouterJours, grammes, listeCourses, objectifProteines, objectifsJour,
  planifierHorizon, planifierJour, planifierSemaine, regenererJour, regenererJourDansHorizon, remplacerDansHorizon, remplacerRepas,
  validerIngredient, validerRecette, verifierHorizon,
} from '../src/index.ts';
import { PREFS_A, PREFS_B, PROFIL_A, PROFIL_B } from '../../../scripts/profils.ts';
import type {
  Accompagnement, AjustementsJour, ContextePlan, ExtraitCiqual, Ingredient, IngredientSource, LigneRecette, ModeleGout,
  PlanHorizon, PlanJour, Preferences, Preparation, Profil, Recette, RepasPlanifie,
} from '../src/index.ts';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data');
const lire = <T>(f: string): T => JSON.parse(readFileSync(join(racine, f), 'utf8')) as T;

const extrait = lire<ExtraitCiqual>('ciqual-extrait.json');
const sources = lire<IngredientSource[]>('ingredients.json');
const recettes: Recette[] = readdirSync(join(racine, 'recettes')).filter((f) => f.endsWith('.json')).sort()
  .flatMap((f) => lire<Recette[]>(`recettes/${f}`));
const ingredients = chargerIngredients(sources, extrait);
const parId = new Map(recettes.map((r) => [r.id, r]));
const accompagnements = lire<Accompagnement[]>('accompagnements.json');

const DEBUT = '2026-12-07';
const DATES = Array.from({ length: 30 }, (_, i) => ajouterJours(DEBUT, i));
interface Cas { nom: 'A' | 'B'; profil: Profil; preferences: Preferences; exclues: string[]; part: number }

const CAS: Cas[] = [
  { nom: 'A', profil: PROFIL_A, preferences: PREFS_A, exclues: ['poisson', 'fruits_de_mer'], part: 0.1 },
  { nom: 'B', profil: PROFIL_B, preferences: PREFS_B, exclues: ['viande', 'poisson', 'fruits_a_coque'], part: 0.2 },
];

const planifier = (
  c: Cas, catalogue?: readonly Accompagnement[], ajustementsParDate: Readonly<Record<string, AjustementsJour>> = {},
): { ctx: ContextePlan; h: PlanHorizon } => {
  const ctx: ContextePlan = {
    profil: c.profil, preferences: c.preferences, recettes, ingredients, prixUtilisateur: {}, gout: GOUT_VIDE, rng: creerRng(2026),
    ...(catalogue ? { accompagnements: catalogue } : {}),
  };
  const h = planifierHorizon(ctx, { dates: DATES, historique: [], ajustementsParDate, conserves: [], preparations: [] });
  return { ctx, h };
};

/** Recettes présentes (repas actifs, cuisson ou reste, tout créneau) deux jours de suite : `recette@date` du second. */
const consecutifs = (h: PlanHorizon): string[] => h.jours.slice(1).flatMap((j, i) => {
  const actif = (m: RepasPlanifie): boolean => m.statut !== 'mange_ailleurs' && m.statut !== 'desactive';
  const hier = new Set((h.jours[i]?.repas ?? []).filter(actif).map((m) => m.recetteId));
  return j.repas.filter((m) => actif(m) && hier.has(m.recetteId)).map((m) => `${m.recetteId}@${j.date}`);
});

/** Critère 2 : calories du jour à ±5 %, ou ±10 % avec relâchement calories. */
function verifierCritere2(c: Cas, h: PlanHorizon): void {
  const cible = besoinCalorique(c.profil).cible;
  for (const j of h.jours) {
    const kcal = j.repas.reduce((s, m) => s + m.nutriments.kcal, 0);
    const ecart = Math.abs(kcal - cible) / cible;
    const ok = ecart <= 0.05 || (j.relachements.includes('calories') && ecart <= 0.1);
    expect(ok, `${j.date} : ${kcal.toFixed(0)} / ${cible} (${(ecart * 100).toFixed(1)} %)`).toBe(true);
  }
}

/** Critère 3 : budget par repas, accompagnement compris (+10 %, ou +25 % avec relâchement budget). */
function verifierCritere3(c: Cas, h: PlanHorizon): void {
  for (const j of h.jours) {
    for (const m of j.repas) {
      const b = c.profil.budgets[m.creneau];
      const msg = `${j.date} ${m.creneau} ${m.recetteId} ${m.coutEur.toFixed(2)} / ${b}`;
      expect(m.coutEur <= b * 1.25 + 1e-9, msg).toBe(true);
      if (m.coutEur > b * 1.1 + 1e-9) expect(j.relachements, msg).toContain('budget');
    }
  }
}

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
    expect(verifierHorizon(h)).toEqual([]);
    expect(h.jours).toHaveLength(30);
    for (const j of h.jours) {
      expect(j.avertissements, j.date).toEqual([]);
      expect(j.repas, j.date).toHaveLength(4);
    }
  });

  it('critère 2 : calories du jour à ±5 %, ou ±10 % avec relâchement calories', () => verifierCritere2(c, h));

  it('critère 3 : budget par repas', () => verifierCritere3(c, h));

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
    // Petit-déjeuner et collation : VARIETE_PETITS_JOURS (3 jours) ; déjeuner et dîner : varieteJours (7 jours).
    const seuil = (m: RepasPlanifie): number => (CRENEAUX_PRINCIPAUX.includes(m.creneau)
      ? c.preferences.varieteJours : Math.min(VARIETE_PETITS_JOURS, c.preferences.varieteJours));
    for (const j of jours) {
      if (j.relachements.includes('variete')) { for (const m of j.repas) if (m.origine === 'cuisine') derniere.set(m.recetteId, j.date); continue; }
      for (const m of j.repas) {
        if (m.origine !== 'cuisine') continue;
        const prec = derniere.get(m.recetteId);
        if (prec !== undefined) expect(ecartJours(prec, j.date), `${m.recetteId} ${prec} → ${j.date}`).toBeGreaterThanOrEqual(seuil(m));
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

  it('invariant : jamais la même recette deux jours de suite, cuisson ou reste, même variété relâchée', () => {
    expect(consecutifs(h)).toEqual([]);
  });

  it('critère 6 : satiété', () => {
    const principaux = tous.filter((m) => m.creneau === 'dejeuner' || m.creneau === 'diner');
    const ok = principaux.filter((m) => m.nutriments.proteines >= 25 && m.nutriments.fibres >= 7).length / principaux.length;
    expect(ok).toBeGreaterThanOrEqual(0.9);
    const jOk = h.jours.filter((j) => objectifsJour(j.repas, 1.2 * c.profil.poidsKg).fibres && j.repas.reduce((s, m) => s + m.nutriments.fibres, 0) >= 30).length / 30;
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

describe('critère 4 : non-vacuité', () => {
  it('chaque famille exclue pour B existe dans au moins une recette de la base', () => {
    for (const f of ['viande', 'fruits_a_coque']) {
      const presente = recettes.some((r) => r.lignes.some((l) => (ingredients.get(l.ingredientId) as Ingredient).familles.includes(f)));
      expect(presente, f).toBe(true);
    }
    const exclues = famillesExclues(PREFS_B);
    expect(exclues.has('viande') && exclues.has('fruits_a_coque')).toBe(true);
  });

  it('A : un poisson et des fruits de mer très attractifs ajoutés aux candidats ne sont jamais planifiés', () => {
    // La base ne contient volontairement aucun poisson : on injecte deux plats de test, sur le modèle d'un vrai plat.
    const modele = parId.get('plat-poulet-curry-pois-chiches-epinards') as Recette;
    const poulet = ingredients.get('blanc_poulet') as Ingredient;
    const synthIng = (id: string, famille: string): Ingredient => ({
      ...poulet, id, nom: id, familles: [famille], prix: 1, unitePrix: 'kg', conditionnement: { quantite: 1000, unite: 'g' },
    });
    const synthPlat = (id: string, ing: string): Recette => ({
      ...modele, id, nom: id, proteinePrincipale: id, creneaux: ['dejeuner', 'diner'], transportable: true,
      tempsPreparationMin: 5, tempsCuissonMin: 10, source: 'manuelle',
      lignes: modele.lignes.map((l) => (l.ingredientId === 'blanc_poulet' ? { ...l, ingredientId: ing } : l)),
    });
    const ingsA = new Map(ingredients);
    ingsA.set('poisson_test', synthIng('poisson_test', 'poisson'));
    ingsA.set('crevette_test', synthIng('crevette_test', 'fruits_de_mer'));
    const plats = [synthPlat('plat-poisson-test', 'poisson_test'), synthPlat('plat-fruits-de-mer-test', 'crevette_test')];
    const gout: ModeleGout = { ...GOUT_VIDE, recette: { 'plat-poisson-test': 10, 'plat-fruits-de-mer-test': 10 }, ingredient: { poisson_test: 5, crevette_test: 5 } };
    const ctx: ContextePlan = {
      profil: PROFIL_A, preferences: PREFS_A, recettes: [...recettes, ...plats], ingredients: ingsA, prixUtilisateur: {}, gout, rng: creerRng(2026),
    };
    const h = planifierHorizon(ctx, { dates: DATES, historique: [], ajustementsParDate: {}, conserves: [], preparations: [] });
    const repas = h.jours.flatMap((j) => j.repas);
    expect(verifierHorizon(h)).toEqual([]);
    expect(repas.length).toBeGreaterThan(0);
    expect(repas.filter((m) => m.recetteId === 'plat-poisson-test' || m.recetteId === 'plat-fruits-de-mer-test')).toEqual([]);
  });
});

const SANS_PDJ: AjustementsJour = { ...AJUSTEMENTS_VIDES, desactives: ['petit_dejeuner'] };

describe('critère 8 : petit-déjeuner sauté, profil A, accompagnements', () => {
  it('le déjeuner reçoit un accompagnement et la journée tient sa cible, sans journée allégée', () => {
    const ctx: ContextePlan = {
      profil: PROFIL_A, preferences: PREFS_A, recettes, ingredients, prixUtilisateur: {}, gout: GOUT_VIDE, rng: creerRng(5),
      accompagnements,
    };
    const j = planifierJour(ctx, { date: '2026-12-08', ajustements: SANS_PDJ, historique: [], imposes: [] });
    expect(j.cibles.cibles).toEqual({ dejeuner: 1242, collation: 380, diner: 1139 });
    expect(j.repas.find((m) => m.creneau === 'dejeuner')?.accompagnement).toBeDefined();
    const total = j.repas.reduce((s, m) => s + m.nutriments.kcal, 0);
    expect(Math.abs(total - 2760), `${total.toFixed(0)} kcal`).toBeLessThanOrEqual(0.05 * 2760);
    expect(j.avertissements.filter((a) => a.startsWith('journee_allegee'))).toEqual([]);
  });
});

describe('30 jours sans petit-déjeuner, profil A', () => {
  let h: PlanHorizon;
  let tous: RepasPlanifie[];
  beforeAll(() => {
    h = planifier(CAS[0] as Cas, accompagnements, Object.fromEntries(DATES.map((d) => [d, SANS_PDJ]))).h;
    tous = h.jours.flatMap((j) => j.repas);
  });

  it('au moins 90 % des jours sans journee_allegee', () => {
    const alleges = h.jours.filter((j) => j.avertissements.some((a) => a.startsWith('journee_allegee')));
    expect(h.jours).toHaveLength(30);
    expect(tous.some((m) => m.creneau === 'petit_dejeuner')).toBe(false);
    expect(tous.some((m) => m.accompagnement !== undefined)).toBe(true);
    expect((30 - alleges.length) / 30, alleges.map((j) => `${j.date} ${j.avertissements.join(' ')}`).join(', '))
      .toBeGreaterThanOrEqual(0.9);
  });

  it('au plus 10 jours sur 30 avec le relâchement variete', () => {
    const relaches = h.jours.filter((j) => j.relachements.includes('variete'));
    expect(relaches.length, relaches.map((j) => j.date).join(', ')).toBeLessThanOrEqual(10);
  });

  it('jamais deux fois le même accompagnement dans la journée, jamais à la collation', () => {
    for (const j of h.jours) {
      const ids = j.repas.flatMap((m) => m.accompagnement?.id ?? []);
      expect(new Set(ids).size, `${j.date} ${ids.join(' ')}`).toBe(ids.length);
    }
    expect(tous.filter((m) => m.creneau === 'collation' && m.accompagnement !== undefined)).toEqual([]);
  });

  it('tout repas, accompagnement compris, au plus budget × 1,25', () => {
    for (const m of tous) {
      const b = PROFIL_A.budgets[m.creneau];
      expect(m.coutEur <= b * 1.25 + 1e-9, `${m.date} ${m.creneau} ${m.recetteId} ${m.coutEur.toFixed(2)} / ${b}`).toBe(true);
    }
  });

  it('invariants des restes', () => {
    expect(verifierHorizon(h)).toEqual([]);
  });
});

describe.each(CAS)('profil $nom : critères 2 et 3 avec le catalogue d’accompagnements (30 jours)', (c) => {
  let h: PlanHorizon;
  beforeAll(() => {
    h = planifier(c, accompagnements).h;
  });

  it('critère 2 : calories du jour à ±5 %, ou ±10 % avec relâchement calories', () => verifierCritere2(c, h));

  it('critère 3 : budget par repas, accompagnement compris', () => verifierCritere3(c, h));
});

const PREFS_A3: Preferences = { ...PREFS_A, restes: { actif: true, portionsParCuisson: 3, conservationMaxJours: 3 } };

// Conservation de 3 jours au plus : une cuisson du jour J ne garde qu'une portion (J + 2 ou J + 3), même à 3 portions par
// cuisson, car deux portions à J + 2 et J + 3 se suivraient (invariant des jours consécutifs).
describe.each([
  { titre: '2 portions par cuisson', prefs: PREFS_A, minLiees: 2 },
  { titre: '3 portions par cuisson', prefs: PREFS_A3, minLiees: 2 },
])('critère 13 : restes sur les vraies données (profil A, $titre)', ({ prefs, minLiees }) => {
  let h: PlanHorizon;
  let tous: RepasPlanifie[];
  beforeAll(() => {
    h = planifier({ ...(CAS[0] as Cas), preferences: prefs }).h;
    tous = h.jours.flatMap((j) => j.repas);
  });
  const cibleCreneau = (cr: 'dejeuner' | 'diner'): number =>
    ciblesRepas(besoinCalorique(PROFIL_A).cible, PROFIL_A.repartition, AJUSTEMENTS_VIDES).cibles[cr] ?? 0;

  it('produit des restes, jamais la même recette deux jours de suite', () => {
    expect(verifierHorizon(h)).toEqual([]);
    expect(consecutifs(h)).toEqual([]);
    expect(h.preparations.length).toBeGreaterThan(0);
    expect(tous.some((m) => m.origine === 'reste')).toBe(true);
  });

  it('portions dans la fenêtre, jamais deux le même jour, à ±10 % de la cible', () => {
    expect(h.preparations.some((p) => tous.filter((m) => m.preparationId === p.id).length >= minLiees)).toBe(true);
    for (const p of h.preparations) {
      expect(ecartJours(p.dateCuisson, p.dateLimite)).toBeLessThanOrEqual(3);
      const liees = tous.filter((m) => m.preparationId === p.id);
      expect(new Set(liees.map((m) => m.date)).size, p.id).toBe(liees.length);
      for (const m of liees.filter((x) => x.origine === 'reste')) {
        expect(m.date > p.dateCuisson && m.date <= p.dateLimite, `${p.id} ${m.date}`).toBe(true);
        expect(m.creneau === 'dejeuner' || m.creneau === 'diner').toBe(true);
        const cible = cibleCreneau(m.creneau as 'dejeuner');
        expect(Math.abs(m.nutriments.kcal - cible), `${p.id} ${m.date}`).toBeLessThanOrEqual(0.1 * cible);
      }
    }
  });

  it('la liste de courses compte la quantité cuisinée une seule fois (lignes ajustables et fixes)', () => {
    const p = h.preparations.find((x) => tous.filter((m) => m.preparationId === x.id).length >= minLiees);
    expect(p).toBeDefined();
    if (!p) return;
    const r = parId.get(p.recetteId) as Recette;
    const liees = tous.filter((m) => m.preparationId === p.id);
    const liste = listeCourses(liees, [p], parId, ingredients, {}, new Set(), DEBUT, ajouterJours(DEBUT, 29));
    const obtenu = (id: string): number => liste.lignes.find((x) => x.ingredientId === id)?.grammes ?? 0;
    const unique = (l: LigneRecette): boolean => r.lignes.filter((x) => x.ingredientId === l.ingredientId).length === 1;

    const ajustable = r.lignes.find((x) => x.ajustable && unique(x));
    const fixe = r.lignes.find((x) => !x.ajustable && unique(x));
    expect(ajustable).toBeDefined();
    expect(fixe).toBeDefined();
    if (!ajustable || !fixe) return;
    const gAj = grammes(ajustable, ingredients.get(ajustable.ingredientId) as Ingredient);
    expect(obtenu(ajustable.ingredientId)).toBeCloseTo(gAj * p.facteurs.reduce((s, f) => s + f, 0), 6);
    const gFixe = grammes(fixe, ingredients.get(fixe.ingredientId) as Ingredient);
    expect(obtenu(fixe.ingredientId)).toBeCloseTo(gFixe * p.facteurs.length, 6);
    expect(liees.length).toBeGreaterThanOrEqual(minLiees);
  });
});

describe('invariant des jours consécutifs sur la vraie référence : planifierSemaine, 7 jours (profil A)', () => {
  const DU = '2026-12-14';
  const semaine = { du: DU, au: ajouterJours(DU, 6) };
  const cas = [50, 60, 70, 100].flatMap((budgetSemaineEur) => [2, 3].map((portionsParCuisson) => ({ budgetSemaineEur, portionsParCuisson })));

  it.each(cas)('budget $budgetSemaineEur €, $portionsParCuisson portions par cuisson, graines 1 à 5', ({ budgetSemaineEur, portionsParCuisson }) => {
    for (let graine = 1; graine <= 5; graine++) {
      const ctx: ContextePlan = {
        profil: avecBudgetsDeduits({ ...PROFIL_A, budgetSemaineEur }),
        preferences: { ...PREFS_A, restes: { actif: true, portionsParCuisson, conservationMaxJours: 3 } },
        recettes, ingredients, prixUtilisateur: {}, gout: GOUT_VIDE, accompagnements,
        rng: creerRng(graine), fabriqueRng: () => creerRng(graine),
      };
      const dates = Array.from({ length: 7 }, (_, i) => ajouterJours(DU, i));
      const h = planifierSemaine(ctx, { dates, historique: [], ajustementsParDate: {}, conserves: [], preparations: [], semaine });
      expect(h.jours, `graine ${graine}`).toHaveLength(7);
      expect(consecutifs(h), `graine ${graine}`).toEqual([]);
      expect(verifierHorizon(h), `graine ${graine}`).toEqual([]);
    }
  });
});

describe('critère 13 en mode nocturne : 4 jours, puis 14 nuits d’un jour de plus (profil A)', () => {
  const cibleCreneau = (cr: 'dejeuner' | 'diner'): number =>
    ciblesRepas(besoinCalorique(PROFIL_A).cible, PROFIL_A.repartition, AJUSTEMENTS_VIDES).cibles[cr] ?? 0;
  const ctx = (graine: number): ContextePlan => ({
    profil: PROFIL_A, preferences: PREFS_A, recettes, ingredients, prixUtilisateur: {}, gout: GOUT_VIDE, rng: creerRng(graine),
  });
  const jours = new Map<string, PlanJour>();
  let preparations: Preparation[] = [];
  let creees = 0;
  beforeAll(() => {
    const init = planifierHorizon(ctx(0), { dates: DATES.slice(0, 4), historique: [], ajustementsParDate: {}, conserves: [], preparations: [] });
    for (const j of init.jours) jours.set(j.date, j);
    preparations = init.preparations;
    for (let nuit = 1; nuit <= 14; nuit++) {
      // Chaque soir : horizon de 4 jours à partir du lendemain, jours déjà planifiés conservés, lendemain approvisionné.
      const fenetre = DATES.slice(nuit, nuit + 4);
      const debut = fenetre[0] as string;
      const avant = new Set(preparations.map((p) => p.id));
      const r = planifierHorizon(ctx(nuit), {
        dates: fenetre, ajustementsParDate: {}, preparations,
        historique: [...jours.values()].filter((j) => j.date < debut).flatMap((j) => j.repas),
        conserves: fenetre.flatMap((d) => jours.get(d)?.repas ?? []),
        joursApprovisionnes: new Set(DATES.slice(0, nuit + 1)),
      });
      for (const j of r.jours) jours.set(j.date, j);
      preparations = r.preparations;
      creees += preparations.filter((p) => !avant.has(p.id)).length;
    }
  });

  it('des restes continuent d’apparaître : au moins une nouvelle préparation toutes les 3 nuits en moyenne', () => {
    expect(jours.size).toBe(18);
    expect(creees).toBeGreaterThanOrEqual(Math.ceil(14 / 3));
  });

  it('invariants des préparations sur les 18 jours', () => {
    expect(verifierHorizon({ jours: [...jours.values()], preparations })).toEqual([]);
  });

  it('portions dans les 3 jours, à ±10 % de la cible de leur repas ; chaque jour a ses 4 repas', () => {
    const tous = [...jours.values()].flatMap((j) => j.repas);
    for (const j of jours.values()) expect(j.repas, j.date).toHaveLength(4);
    for (const p of preparations) {
      expect(ecartJours(p.dateCuisson, p.dateLimite)).toBeLessThanOrEqual(3);
      for (const m of tous.filter((x) => x.preparationId === p.id && x.origine === 'reste')) {
        const cible = cibleCreneau(m.creneau as 'dejeuner');
        expect(Math.abs(m.nutriments.kcal - cible), `${p.id} ${m.date}`).toBeLessThanOrEqual(0.1 * cible);
      }
    }
  });
});

describe('C1 (exp2 E7/E8) : l’API d’un jour isolé ne laisse jamais de reste orphelin', () => {
  const ctx = (): ContextePlan => ({
    profil: PROFIL_A, preferences: PREFS_A, recettes, ingredients, prixUtilisateur: {}, gout: GOUT_VIDE, rng: creerRng(2027),
  });
  const h = planifierHorizon(ctx(), { dates: DATES.slice(0, 6), historique: [], ajustementsParDate: {}, conserves: [], preparations: [] });
  const idx = h.jours.findIndex((j) => j.repas.some((m) => m.origine === 'cuisine' && m.preparationId !== undefined));
  const jour = h.jours[idx] as PlanJour;
  const cuisson = jour.repas.find((m) => m.origine === 'cuisine' && m.preparationId !== undefined) as RepasPlanifie;
  const histo = h.jours.slice(0, idx).flatMap((j) => j.repas);
  const avec = (j: PlanJour): PlanHorizon => ({ ...h, jours: h.jours.map((x, i) => (i === idx ? j : x)) });

  it('« Autre chose » (remplacerRepas) sur la cuisson', () => {
    expect(verifierHorizon(h)).toEqual([]);
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(verifierHorizon(avec(remplacerRepas(ctx(), jour, cuisson.creneau, histo).jour))).toEqual([]);
  });

  it('« Régénérer » (regenererJour) le jour de la cuisson', () => {
    expect(verifierHorizon(avec(regenererJour(ctx(), jour, histo).jour))).toEqual([]);
  });

  /** Chaque préparation reste achetée : sa cuisson est prévue et la liste compte Σ facteurs pour une ligne ajustable. */
  const achete = (r: PlanHorizon): void => {
    const tousR = r.jours.flatMap((j) => j.repas);
    const liste = listeCourses(tousR, r.preparations, parId, ingredients, {}, new Set(), DEBUT, ajouterJours(DEBUT, 5));
    for (const p of r.preparations) {
      expect(tousR.find((m) => m.preparationId === p.id && m.origine === 'cuisine')?.statut).toBe('prevu');
      const l = (parId.get(p.recetteId) as Recette).lignes.find((x) => x.ajustable) as LigneRecette;
      const g = liste.lignes.find((x) => x.ingredientId === l.ingredientId)?.grammes ?? 0;
      expect(g).toBeGreaterThanOrEqual(grammes(l, ingredients.get(l.ingredientId) as Ingredient) * p.facteurs.reduce((a, f) => a + f, 0) - 1e-9);
    }
  };

  it.each([
    ['« Autre chose » (remplacerDansHorizon)', (c: ContextePlan) => remplacerDansHorizon(c, h, jour.date, cuisson.creneau, [])],
    ['« Régénérer » (regenererJourDansHorizon)', (c: ContextePlan) => regenererJourDansHorizon(c, h, jour.date, [])],
  ])('%s sur la cuisson : lot suivi, invariants, courses, moins de 1 s', (_n, operation) => {
    const debut = performance.now();
    const r = operation(ctx());
    expect(performance.now() - debut).toBeLessThan(1000);
    expect(verifierHorizon(r.horizon)).toEqual([]);
    const tousR = r.horizon.jours.flatMap((j) => j.repas);
    expect(tousR.some((m) => m.preparationId === cuisson.preparationId)).toBe(false);
    expect(tousR.find((m) => m.date === cuisson.date && m.creneau === cuisson.creneau)?.recetteId).not.toBe(cuisson.recetteId);
    for (const j of r.horizon.jours) expect(j.repas, j.date).toHaveLength(4);
    achete(r.horizon);
  });
});

describe('A-perte : priorité aux protéines et plats plaisir (profil A en perte, 28 jours, §6.6 et §6.8)', () => {
  const PROFIL_PERTE: Profil = {
    ...PROFIL_A, objectif: 'perte', objectifPoids: { poidsViseKg: 72, rythmeKgSemaine: 0.5, poidsDepartKg: 80, dateDepart: DEBUT },
  };
  const JOURS = DATES.slice(0, 28);
  const priorite = { objectifProteinesG: objectifProteines(PROFIL_PERTE), prioriteProteines: true };
  const contexteA = (profil: Profil, avecPriorite: boolean): ContextePlan => ({
    profil, preferences: PREFS_A, recettes, ingredients, prixUtilisateur: {}, gout: GOUT_VIDE, accompagnements,
    rng: creerRng(2026), fabriqueRng: () => creerRng(2026), ...(avecPriorite ? priorite : {}),
  });
  const horizon = (avecPriorite: boolean): PlanHorizon => planifierHorizon(contexteA(PROFIL_PERTE, avecPriorite), {
    dates: JOURS, historique: [], ajustementsParDate: {}, conserves: [], preparations: [],
  });
  /**
   * Budget de la semaine du cas A-perte : le plus petit multiple de 10 € (comme les 50, 60, 70 et 100 € des tests de
   * planifierSemaine ci-dessus) pour lequel les 4 semaines planifiées n'ont aucun `budget_semaine_depasse`, sans
   * comme avec priorité. Graine 2026, semaines en dépassement sans / avec priorité (plats plaisir en 28 jours) :
   * 50 € 4/4 (5/5), 60 € 4/4 (5/5), 70 € 4/4 (5/5), 80 € 3/2 (4/5), 90 € 0/0 (4/4), 100 € 0/0 (4/4) ; au pas de
   * 5 €, 65 € 4/4, 75 € 4/4, 85 € 1/0. À 90 €, graines 1 à 4 : 0/0 partout, 4 ou 5 plats plaisir.
   */
  const BUDGET_SEMAINE = 90;
  /** Quatre semaines planifiées l'une après l'autre (planifierSemaine), budget de BUDGET_SEMAINE € par semaine. */
  const semaines = (avecPriorite: boolean): PlanHorizon[] => {
    const ctx = contexteA(avecBudgetsDeduits({ ...PROFIL_PERTE, budgetSemaineEur: BUDGET_SEMAINE }), avecPriorite);
    const plans: PlanHorizon[] = [];
    for (let k = 0; k < 4; k++) {
      const dates = JOURS.slice(7 * k, 7 * k + 7);
      const historique = plans.flatMap((h) => h.jours.flatMap((j) => j.repas));
      plans.push(planifierSemaine(ctx, {
        dates, historique, ajustementsParDate: {}, conserves: [], preparations: [], semaine: { du: dates[0] as string, au: dates[6] as string },
      }));
    }
    return plans;
  };
  const actif = (m: RepasPlanifie): boolean => m.statut !== 'mange_ailleurs' && m.statut !== 'desactive';
  const proteinesParJour = (jours: readonly PlanJour[]): number =>
    jours.reduce((s, j) => s + j.repas.filter(actif).reduce((t, m) => t + m.nutriments.proteines, 0), 0) / jours.length;
  const manquants = (jours: readonly PlanJour[]): number =>
    jours.reduce((n, j) => n + j.avertissements.filter((a) => a.startsWith('aucune_recette:')).length, 0);
  const plaisirsDu = (j: PlanJour): RepasPlanifie[] => j.repas.filter((m) => actif(m) && estPlaisir(parId.get(m.recetteId) as Recette));
  /**
   * Plats plaisir (§6.8) : de 4 à 12 sur les 28 jours (1 à 3 par semaine en moyenne), deux plats plaisir toujours à
   * 6 jours d'écart au moins (donc jamais deux le même jour ni deux jours de suite) ; renvoie leurs dates.
   */
  const verifierPlaisirs = (jours: readonly PlanJour[]): string[] => {
    const dates = jours.flatMap((j) => plaisirsDu(j).map((m) => m.date)).sort();
    for (const [i, d] of dates.entries()) {
      const prec = dates[i - 1];
      if (prec !== undefined) expect(ecartJours(prec, d), `${prec} → ${d}`).toBeGreaterThanOrEqual(6);
    }
    expect(dates.length, `${dates.length} plats plaisir en 28 jours : ${dates.join(', ')}`).toBeGreaterThanOrEqual(4);
    expect(dates.length, `${dates.length} plats plaisir en 28 jours : ${dates.join(', ')}`).toBeLessThanOrEqual(12);
    return dates;
  };

  let sans: PlanHorizon;
  let avec: PlanHorizon;
  let semainesSans: PlanHorizon[];
  let semainesAvec: PlanHorizon[];
  beforeAll(() => {
    sans = horizon(false);
    avec = horizon(true);
    semainesSans = semaines(false);
    semainesAvec = semaines(true);
  });
  const depassements = (plans: readonly PlanHorizon[]): string[] =>
    plans.flatMap((h) => (h.avertissements ?? []).filter((a) => a.startsWith('budget_semaine_depasse')));

  it('objectif protéines du profil : 1,6 g × 72 kg', () => expect(priorite.objectifProteinesG).toBe(115));

  it('moyenne des protéines par jour ≥ 1,10 × celle sans priorité', () => {
    const [p0, p1] = [proteinesParJour(sans.jours), proteinesParJour(avec.jours)];
    expect(p1, `${p0.toFixed(1)} → ${p1.toFixed(1)} g par jour`).toBeGreaterThanOrEqual(1.1 * p0);
  });

  it('avec la priorité : pas de repas manquant de plus, calories du jour tenues, invariants des restes', () => {
    expect(manquants(avec.jours)).toBeLessThanOrEqual(manquants(sans.jours));
    expect(verifierHorizon(avec)).toEqual([]);
    const cible = besoinCalorique(PROFIL_PERTE).cible;
    for (const j of avec.jours) {
      const ecart = Math.abs(j.repas.reduce((s, m) => s + m.nutriments.kcal, 0) - cible) / cible;
      expect(ecart <= 0.05 || (j.relachements.includes('calories') && ecart <= 0.1), `${j.date} ${(ecart * 100).toFixed(1)} %`).toBe(true);
    }
  });

  it('plats plaisir : 4 à 12 en 28 jours, toujours à 6 jours d\'écart au moins, sans comme avec priorité', () => {
    for (const h of [sans, avec]) verifierPlaisirs(h.jours);
  });

  it(`planifierSemaine, ${BUDGET_SEMAINE} € par semaine : aucun budget_semaine_depasse, sans comme avec priorité ; pas de repas manquant de plus`, () => {
    expect(depassements(semainesSans)).toEqual([]);
    expect(depassements(semainesAvec)).toEqual([]);
    expect(manquants(semainesAvec.flatMap((h) => h.jours))).toBeLessThanOrEqual(manquants(semainesSans.flatMap((h) => h.jours)));
  });

  it(`planifierSemaine, ${BUDGET_SEMAINE} € par semaine : plats plaisir 4 à 12 en 28 jours, à 6 jours d'écart au moins, budget tenu`, () => {
    for (const plans of [semainesSans, semainesAvec]) {
      verifierPlaisirs(plans.flatMap((h) => h.jours));
      expect(depassements(plans)).toEqual([]);
    }
  });
});
