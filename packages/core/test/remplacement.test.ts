import { describe, expect, it } from 'vitest';
import { avecAccompagnement } from '../src/accompagnement.ts';
import { construireRepas, planifierJour } from '../src/planificateur.ts';
import type { ContextePlan, EntreeJour } from '../src/planificateur.ts';
import { reajusterJour, regenererJour, remplacerRepas } from '../src/remplacement.ts';
import { besoinCalorique } from '../src/calories.ts';
import { facteurPourCible } from '../src/nutrition.ts';
import { ciblesRepas } from '../src/repartition.ts';
import { creerRng } from '../src/rng.ts';
import { AJUSTEMENTS_VIDES, CRENEAUX, GOUT_VIDE } from '../src/types.ts';
import type { Accompagnement, AjustementsJour, PlanJour, Recette, RepasPlanifie } from '../src/types.ts';
import { CATALOGUE_ACCOMP, ING, PREFS_TEST, PROFIL_TEST, bowlPoulet, recettesFixture } from './fixtures.ts';

const DATE = '2026-12-01';
const contexte = (o: Partial<ContextePlan> = {}): ContextePlan => ({
  profil: PROFIL_TEST, preferences: PREFS_TEST, recettes: recettesFixture(), ingredients: ING,
  prixUtilisateur: {}, gout: GOUT_VIDE, rng: creerRng(3), ...o,
});
const entree = (o: Partial<EntreeJour> = {}): EntreeJour => ({
  date: DATE, ajustements: AJUSTEMENTS_VIDES, historique: [], imposes: [], ...o,
});
const total = (p: PlanJour): number => p.repas.reduce((s, m) => s + m.nutriments.kcal, 0);
const repasDe = (p: PlanJour, c: string): RepasPlanifie => p.repas.find((m) => m.creneau === c) as RepasPlanifie;
const recette = (id: string): Recette => recettesFixture().find((r) => r.id === id) as Recette;

describe('remplacerRepas', () => {
  it('change la recette du créneau, garde les autres repas et reste à ±5 %', () => {
    const ctx = contexte();
    const jour = planifierJour(ctx, entree());
    for (const c of ['dejeuner', 'diner'] as const) {
      const r = remplacerRepas(ctx, jour, c, [], undefined);
      expect(repasDe(r.jour, c).recetteId).not.toBe(repasDe(jour, c).recetteId);
      expect(repasDe(r.jour, c)).toMatchObject({ creneau: c, origine: 'cuisine', statut: 'prevu' });
      for (const k of CRENEAUX.filter((x) => x !== c)) expect(repasDe(r.jour, k)).toEqual(repasDe(jour, k));
      expect(r.jour.repas.map((m) => m.creneau)).toEqual(CRENEAUX);
      expect(Math.abs(total(r.jour) - jour.cibles.cibleJourKcal)).toBeLessThanOrEqual(0.05 * jour.cibles.cibleJourKcal);
      expect(r.achatsEnPlus).toEqual([]);
    }
  });

  it('ne mute ni le contexte ni le jour', () => {
    const ctx = contexte();
    const jour = planifierJour(ctx, entree());
    const copie = structuredClone({ jour, gout: ctx.gout });
    remplacerRepas(ctx, jour, 'diner', []);
    expect({ jour, gout: ctx.gout }).toEqual(copie);
  });

  it('privilégie les ingrédients déjà achetés et liste les achats en plus', () => {
    const ctx = () => contexte();
    const jour = planifierJour(ctx(), entree());
    const achetes = new Set(['poulet', 'riz_complet']);
    const part = (r: Recette): number => r.lignes.filter((l) => achetes.has(l.ingredientId)).length;
    const sans = remplacerRepas(ctx(), jour, 'dejeuner', []);
    const r = remplacerRepas(ctx(), jour, 'dejeuner', [], { ingredientsAchetes: achetes });
    const choisie = recette(repasDe(r.jour, 'dejeuner').recetteId);
    const choisieSans = recette(repasDe(sans.jour, 'dejeuner').recetteId);
    expect(part(choisie)).toBeGreaterThan(part(choisieSans));
    const attendu = [...new Set(choisie.lignes.map((l) => l.ingredientId).filter((i) => !ING.get(i)?.placard && !achetes.has(i)))];
    expect(r.achatsEnPlus).toEqual(attendu);
    for (const i of r.achatsEnPlus) expect(achetes.has(i)).toBe(false);
  });

  it.each([
    ['désactivé', { desactives: ['collation'], mangeAilleurs: {}, passes: {} }],
    ['mangé ailleurs (kcal connues)', { desactives: [], mangeAilleurs: { collation: 300 }, passes: {} }],
    ['mangé ailleurs (kcal inconnues)', { desactives: [], mangeAilleurs: { collation: null }, passes: {} }],
  ] as [string, AjustementsJour][])('jour modifié (%s) : pas de contrôle ±5 %%, cible issue des ajustements', (_n, ajustements) => {
    const ctx = contexte();
    const jour = planifierJour(ctx, entree({ ajustements }));
    expect(jour.repas.map((m) => m.creneau)).toEqual(['petit_dejeuner', 'dejeuner', 'diner']);
    const r = remplacerRepas(ctx, jour, 'dejeuner', [], { ajustements });
    const nouveau = repasDe(r.jour, 'dejeuner');
    expect(nouveau.recetteId).not.toBe(repasDe(jour, 'dejeuner').recetteId);
    expect(r.jour.relachements).toEqual([]);
    expect(r.jour.avertissements.some((a) => a.startsWith('journee_hors_tolerance'))).toBe(false);
    const passes = { petit_dejeuner: repasDe(jour, 'petit_dejeuner').nutriments.kcal, diner: repasDe(jour, 'diner').nutriments.kcal };
    const cible = ciblesRepas(besoinCalorique(PROFIL_TEST).cible, PROFIL_TEST.repartition, { ...ajustements, passes }).cibles.dejeuner as number;
    expect(Math.abs(nouveau.nutriments.kcal - cible)).toBeLessThanOrEqual(0.1 * cible);
    expect(r.jour.cibles.modifie).toBe(true);
  });

  it('repas non prévu : jour inchangé, repas_non_modifiable', () => {
    const ctx = contexte();
    const jour = planifierJour(ctx, entree());
    const mange = { ...repasDe(jour, 'dejeuner'), statut: 'mange' as const };
    const j2 = { ...jour, repas: jour.repas.map((m) => (m.creneau === 'dejeuner' ? mange : m)) };
    const r = remplacerRepas(ctx, j2, 'dejeuner', []);
    expect(r.jour.repas).toEqual(j2.repas);
    expect(r.jour.avertissements).toContain('repas_non_modifiable:dejeuner');
    expect(r.achatsEnPlus).toEqual([]);
  });

  it('repas lié à une préparation (cuisson ou reste) : refusé, repas_non_modifiable', () => {
    const ctx = contexte();
    const jour = planifierJour(ctx, entree());
    for (const [c, o] of [['diner', 'cuisine'], ['dejeuner', 'reste']] as const) {
      const lie = { ...repasDe(jour, c), origine: o, preparationId: 'p@2026-11-30' };
      const j2 = { ...jour, repas: jour.repas.map((m) => (m.creneau === c ? lie : m)) };
      const r = remplacerRepas(ctx, j2, c, []);
      expect(r.jour.repas).toEqual(j2.repas);
      expect(r.jour.avertissements).toContain(`repas_non_modifiable:${c}`);
    }
  });

  it('garde les relâchements antérieurs du jour (M1)', () => {
    const ctx = contexte();
    const jour = { ...planifierJour(ctx, entree()), relachements: ['budget' as const] };
    expect(remplacerRepas(ctx, jour, 'diner', []).jour.relachements).toEqual(['budget']);
    expect(regenererJour(ctx, jour, []).jour.relachements).toEqual(['budget']);
  });

  it('rien ne convient : jour inchangé avec aucune_recette:<creneau>', () => {
    const ctx = contexte({ recettes: [bowlPoulet] });
    const jour = planifierJour(ctx, entree());
    const r = remplacerRepas(ctx, jour, 'dejeuner', [], { ingredientsAchetes: new Set(['poulet']) });
    expect(r.jour.repas).toEqual(jour.repas);
    expect(r.jour.avertissements).toContain('aucune_recette:dejeuner');
    expect(r.achatsEnPlus).toEqual([]);
  });

  it('300 recettes : moins de 1000 ms', () => {
    const base = recettesFixture();
    const recettes = Array.from({ length: 300 }, (_, i) => ({ ...(base[i % base.length] as Recette), id: `${(base[i % base.length] as Recette).id}#${i}` }));
    const ctx = contexte({ recettes });
    const jour = planifierJour(ctx, entree());
    const debut = performance.now();
    remplacerRepas(ctx, jour, 'diner', []);
    expect(performance.now() - debut).toBeLessThan(1000);
  });
});

describe('regenererJour', () => {
  it('ne garde aucune recette cuisinée précédente et conserve un reste imposé', () => {
    const ctx = contexte();
    const base = planifierJour(ctx, entree()).repas.find((m) => m.creneau === 'diner') as RepasPlanifie;
    const imp: RepasPlanifie = { ...base, recetteId: 'bowl-poulet', origine: 'reste', preparationId: 'p1' };
    const jour = planifierJour(ctx, entree({ imposes: [imp] }));
    const r = regenererJour(ctx, jour, []);
    expect(r.jour.repas.map((m) => m.creneau)).toEqual(CRENEAUX);
    const avant = new Set(jour.repas.filter((m) => m.origine === 'cuisine').map((m) => m.recetteId));
    for (const m of r.jour.repas.filter((x) => x.origine === 'cuisine')) expect(avant.has(m.recetteId)).toBe(false);
    expect(repasDe(r.jour, 'diner')).toEqual(imp);
    expect(r.achatsEnPlus).toEqual([]);
  });

  it('les repas non prévus restent imposés', () => {
    const ctx = contexte();
    const jour = planifierJour(ctx, entree());
    const mange = { ...repasDe(jour, 'petit_dejeuner'), statut: 'mange' as const };
    const j2 = { ...jour, repas: jour.repas.map((m) => (m.creneau === 'petit_dejeuner' ? mange : m)) };
    expect(repasDe(regenererJour(ctx, j2, []).jour, 'petit_dejeuner')).toEqual(mange);
  });

  it('une cuisson liée à une préparation est gardée, avec repas_non_modifiable', () => {
    const ctx = contexte();
    const jour = planifierJour(ctx, entree());
    const lie = { ...repasDe(jour, 'diner'), preparationId: 'p@2026-12-01' };
    const j2 = { ...jour, repas: jour.repas.map((m) => (m.creneau === 'diner' ? lie : m)) };
    const r = regenererJour(ctx, j2, []);
    expect(repasDe(r.jour, 'diner')).toEqual(lie);
    expect(repasDe(r.jour, 'dejeuner').recetteId).not.toBe(repasDe(jour, 'dejeuner').recetteId);
    expect(r.jour.avertissements).toContain('repas_non_modifiable:diner');
  });

  it('privilégie les ingrédients déjà achetés et liste les achats en plus (I5)', () => {
    const jour = planifierJour(contexte(), entree());
    const achetes = new Set(['poulet', 'riz_complet']);
    const part = (j: PlanJour): number => j.repas.flatMap((m) => recette(m.recetteId).lignes).filter((l) => achetes.has(l.ingredientId)).length;
    const sans = regenererJour(contexte(), jour, []);
    const r = regenererJour(contexte(), jour, [], { ingredientsAchetes: achetes });
    expect(part(r.jour)).toBeGreaterThan(part(sans.jour));
    const attendu = [...new Set(r.jour.repas.flatMap((m) => recette(m.recetteId).lignes.map((l) => l.ingredientId))
      .filter((i) => !ING.get(i)?.placard && !achetes.has(i)))];
    expect(r.achatsEnPlus).toEqual(attendu);
    expect(sans.achatsEnPlus).toEqual([]);
  });

  it('transmet les ajustements', () => {
    const ajustements = { ...AJUSTEMENTS_VIDES, desactives: ['collation' as const] };
    const jour = planifierJour(contexte(), entree({ ajustements }));
    const r = regenererJour(contexte(), jour, [], { ajustements });
    expect(r.jour.repas.map((m) => m.creneau)).toEqual(['petit_dejeuner', 'dejeuner', 'diner']);
    expect(r.jour.cibles.modifie).toBe(true);
  });
});

describe('reajusterJour', () => {
  it('mêmes recettes, portions recalculées pour la nouvelle cible (§4.4)', () => {
    const jour = planifierJour(contexte(), entree());
    const profil = { ...PROFIL_TEST, poidsKg: 95 };
    const r = reajusterJour(contexte({ profil }), jour);
    const cibles = ciblesRepas(besoinCalorique(profil).cible, profil.repartition, AJUSTEMENTS_VIDES);
    expect(r.cibles).toEqual(cibles);
    expect(r.repas.map((m) => m.recetteId)).toEqual(jour.repas.map((m) => m.recetteId));
    for (const m of r.repas) {
      expect(m.facteur).toBe(facteurPourCible(recette(m.recetteId), ING, cibles.cibles[m.creneau] as number));
      expect(m.facteur).toBeGreaterThanOrEqual(0.75);
      expect(m.facteur).toBeLessThanOrEqual(1.5);
    }
    expect(r.repas.some((m, i) => m.facteur !== jour.repas[i]?.facteur)).toBe(true);
    expect(r.relachements).toEqual(jour.relachements);
  });

  it('mangé ailleurs : les repas prévus restants sont rééquilibrés, les repas passés ne bougent pas', () => {
    const jour = planifierJour(contexte(), entree());
    const pdj = { ...repasDe(jour, 'petit_dejeuner'), statut: 'mange' as const };
    const dej = { ...repasDe(jour, 'dejeuner'), statut: 'mange_ailleurs' as const };
    const j2 = { ...jour, repas: jour.repas.map((m) => (m.creneau === 'petit_dejeuner' ? pdj : m.creneau === 'dejeuner' ? dej : m)) };
    const ajustements = { ...AJUSTEMENTS_VIDES, mangeAilleurs: { dejeuner: 1500 } };
    const r = reajusterJour(contexte(), j2, ajustements);
    const cibles = ciblesRepas(2760, PROFIL_TEST.repartition, { ...ajustements, passes: { petit_dejeuner: pdj.nutriments.kcal } });
    expect(r.cibles).toEqual(cibles);
    expect(repasDe(r, 'petit_dejeuner')).toBe(pdj);
    expect(repasDe(r, 'dejeuner')).toBe(dej);
    for (const c of ['collation', 'diner'] as const) {
      expect(repasDe(r, c).recetteId).toBe(repasDe(jour, c).recetteId);
      expect(repasDe(r, c).facteur).toBe(facteurPourCible(recette(repasDe(jour, c).recetteId), ING, cibles.cibles[c] as number));
    }
    const total = r.repas.filter((m) => m.statut !== 'mange_ailleurs').reduce((s, m) => s + m.nutriments.kcal, 0) + 1500;
    expect(r.avertissements).toEqual([`journee_depassee:${Math.round(total - 2760)}`]);
  });

  it('un reste garde son origine et sa préparation', () => {
    const jour = planifierJour(contexte(), entree());
    const reste = { ...repasDe(jour, 'diner'), origine: 'reste' as const, preparationId: 'p@2026-11-30' };
    const j2 = { ...jour, repas: jour.repas.map((m) => (m.creneau === 'diner' ? reste : m)) };
    const r = reajusterJour(contexte({ profil: { ...PROFIL_TEST, poidsKg: 95 } }), j2);
    expect(repasDe(r, 'diner')).toMatchObject({ origine: 'reste', preparationId: 'p@2026-11-30', recetteId: reste.recetteId });
    expect(repasDe(r, 'diner').facteur).not.toBe(reste.facteur);
  });

  it('lot figé : le reste garde sa taille, les autres repas suivent la nouvelle cible (M-b)', () => {
    const jour = planifierJour(contexte(), entree());
    const reste = { ...repasDe(jour, 'diner'), origine: 'reste' as const, preparationId: 'p@2026-11-30' };
    const j2 = { ...jour, repas: jour.repas.map((m) => (m.creneau === 'diner' ? reste : m)) };
    const ctx = contexte({ profil: { ...PROFIL_TEST, poidsKg: 95 } });
    const r = reajusterJour(ctx, j2, AJUSTEMENTS_VIDES, new Set(['p@2026-11-30']));
    expect(repasDe(r, 'diner')).toBe(reste);
    const libre = reajusterJour(ctx, j2, AJUSTEMENTS_VIDES, new Set(['autre@2026-11-30']));
    expect(repasDe(libre, 'diner').facteur).not.toBe(reste.facteur);
    expect(r.repas.filter((m) => m.creneau !== 'diner')).toEqual(libre.repas.filter((m) => m.creneau !== 'diner'));
  });
});

describe('reajusterJour : accompagnement (§4.12)', () => {
  // Petit-déjeuner sauté : déjeuner 1242, dîner 1139. À ×1,5, poulet-riz donne 930,5 kcal (le pain est son meilleur
  // accompagnement au déjeuner comme au dîner), bœuf-pâtes 1029,5 et lentilles-pâtes 1143,5 (≥ 90 % du déjeuner).
  const SANS_PDJ: AjustementsJour = { ...AJUSTEMENTS_VIDES, desactives: ['petit_dejeuner'] };
  const ctxA = contexte({ accompagnements: CATALOGUE_ACCOMP });
  const pouletRiz = recette('plat-poulet-riz_complet-brocoli');
  const boeuf = recette('plat-boeuf-pates-brocoli');
  const lentilles = recette('plat-lentilles-pates-brocoli');
  const normal = ciblesRepas(besoinCalorique(PROFIL_TEST).cible, PROFIL_TEST.repartition, AJUSTEMENTS_VIDES).cibles;
  const construit = (r: Recette, c: 'dejeuner' | 'diner', o: 'cuisine' | 'reste' = 'cuisine', prep?: string): RepasPlanifie =>
    construireRepas(ctxA, r, c, DATE, facteurPourCible(r, ING, normal[c] as number), o, prep);
  /** Jour planifié dont le déjeuner et le dîner sont remplacés ; le petit-déjeuner est désactivé (statut). */
  const jourAvec = (dej: RepasPlanifie, din: RepasPlanifie): PlanJour => {
    const jour = planifierJour(ctxA, entree());
    const par = (m: RepasPlanifie): RepasPlanifie => (
      m.creneau === 'dejeuner' ? dej : m.creneau === 'diner' ? din : m.creneau === 'petit_dejeuner' ? { ...m, statut: 'desactive' } : m
    );
    return { ...jour, repas: jour.repas.map(par) };
  };
  const ids = (p: PlanJour): string[] => p.repas.flatMap((m) => m.accompagnement?.id ?? []);

  it('reajusterJour ajoute un accompagnement quand la cible monte et le retire quand elle redescend', () => {
    const dej0 = construit(pouletRiz, 'dejeuner');
    const jour = jourAvec(dej0, construit(pouletRiz, 'diner'));
    expect(ids(jour)).toEqual([]);
    const monte = reajusterJour(ctxA, jour, SANS_PDJ);
    // chacun, seul, prendrait le pain : le dîner, traité après le déjeuner, en prend un autre
    const seulAuDiner = reajusterJour(ctxA, { ...jour, repas: jour.repas.filter((m) => m.creneau !== 'dejeuner') }, SANS_PDJ);
    expect(repasDe(seulAuDiner, 'diner').accompagnement?.id).toBe('pain');
    expect(repasDe(monte, 'dejeuner').accompagnement?.id).toBe('pain');
    for (const c of ['dejeuner', 'diner'] as const) {
      const m = repasDe(monte, c);
      const cible = monte.cibles.cibles[c] as number;
      expect(m.facteur, c).toBe(1.5);
      expect(m.accompagnement, c).toBeDefined();
      expect(Math.abs(m.nutriments.kcal - cible), c).toBeLessThanOrEqual(0.1 * cible);
      expect(m.coutEur, c).toBeLessThanOrEqual(5 * 1.1);
    }
    expect(new Set(ids(monte)).size).toBe(2); // jamais deux fois le même dans la journée

    const redescend = reajusterJour(ctxA, monte, AJUSTEMENTS_VIDES);
    expect(ids(redescend)).toEqual([]);
    expect(repasDe(redescend, 'dejeuner')).toEqual(dej0);
  });

  it('lot figé : la boîte garde sa taille, l’accompagnement comble', () => {
    const boite = construit(boeuf, 'diner', 'reste', 'p@2026-11-30');
    const figees = new Set(['p@2026-11-30']);
    const jour = jourAvec(construit(lentilles, 'dejeuner'), boite);
    const r = reajusterJour(ctxA, jour, SANS_PDJ, figees);
    const d = repasDe(r, 'diner');
    expect(d).toMatchObject({ facteur: boite.facteur, origine: 'reste', preparationId: 'p@2026-11-30' });
    expect(d.accompagnement).toBeDefined();
    expect(d.nutriments.kcal - (d.accompagnement?.nutriments.kcal ?? 0)).toBeCloseTo(boite.nutriments.kcal, 6);
    expect(Math.abs(d.nutriments.kcal - 1139)).toBeLessThanOrEqual(0.1 * 1139);
    expect(repasDe(r, 'dejeuner').accompagnement).toBeUndefined(); // lentilles-pâtes tient sa cible seul
    // la cible redescend : la boîte, inchangée, perd son accompagnement
    expect(repasDe(reajusterJour(ctxA, r, AJUSTEMENTS_VIDES, figees), 'diner')).toEqual(boite);
  });

  it('un repas désactivé ne bloque pas son accompagnement', () => {
    // Le petit-déjeuner, désactivé, portait du skyr (seul accompagnement du catalogue) : le déjeuner court peut en prendre.
    const skyr = CATALOGUE_ACCOMP.find((a) => a.id === 'skyr') as Accompagnement;
    const ctxS = contexte({ accompagnements: [skyr] });
    const jour = jourAvec(construit(pouletRiz, 'dejeuner'), construit(lentilles, 'diner'));
    const pdj = repasDe(jour, 'petit_dejeuner');
    const pdjSkyr = avecAccompagnement(ctxS, pdj, skyr, 2);
    expect(pdjSkyr.statut).toBe('desactive');
    const r = reajusterJour(ctxS, { ...jour, repas: jour.repas.map((m) => (m === pdj ? pdjSkyr : m)) }, SANS_PDJ);
    expect(repasDe(r, 'petit_dejeuner')).toBe(pdjSkyr);
    expect(repasDe(r, 'dejeuner').accompagnement?.id).toBe('skyr');
  });
});
