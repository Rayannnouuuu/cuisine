import { describe, expect, it } from 'vitest';
import { avecAccompagnement } from '../src/accompagnement.ts';
import { construireRepas } from '../src/planificateur.ts';
import { facteurPourCible } from '../src/nutrition.ts';
import type { Accompagnement, Preparation, Recette, RepasPlanifie } from '../src/types.ts';
import { ajouterJours, ecartJours, jourSemaine } from '../src/dates.ts';
import { verifierHorizon } from '../src/edition.ts';
import { ECART_MIN_RESTE_JOURS, deplacerReste, planifierHorizon, portionPour } from '../src/horizon.ts';
import type { EntreeHorizon, PlanHorizon } from '../src/horizon.ts';
import type { ContextePlan } from '../src/planificateur.ts';
import { creerRng } from '../src/rng.ts';
import { ciblesRepas } from '../src/repartition.ts';
import { besoinCalorique } from '../src/calories.ts';
import { AJUSTEMENTS_VIDES, CRENEAUX, GOUT_VIDE } from '../src/types.ts';
import { CATALOGUE_ACCOMP, ING, PREFS_TEST, PROFIL_TEST, recettesFixture } from './fixtures.ts';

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
    expect(verifierHorizon(h)).toEqual([]);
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
    expect(verifierHorizon(r)).toEqual([]);
    expect(r.preparations).toEqual([]);
    expect(repas(r).some((m) => m.origine === 'reste' || m.preparationId !== undefined)).toBe(false);
  });

  it('conserve à l’identique les jours approvisionnés ; les portions de leurs lots, achetées, sont replacées', () => {
    const conserves = [...(h.jours[0]?.repas ?? []), ...(h.jours[1]?.repas ?? [])];
    const joursApprovisionnes = new Set(DATES.slice(0, 2));
    const r = planifierHorizon(contexte({ rng: creerRng(99) }), entree({ conserves, preparations: h.preparations, joursApprovisionnes }));
    expect(r.jours.slice(0, 2).map((j) => j.repas)).toEqual(h.jours.slice(0, 2).map((j) => j.repas));
    expect(verifierHorizon(r)).toEqual([]);
    const lots = h.preparations.filter((p) => p.dateCuisson <= (DATES[1] as string));
    expect(lots.length).toBeGreaterThan(0);
    for (const p of lots) expect(r.preparations.find((x) => x.id === p.id)?.facteurs).toHaveLength(p.facteurs.length);
  });
});

describe('planifierHorizon : mode incrémental (C2)', () => {
  const [D1, D2, D3, D4] = DATES.slice(1, 5) as [string, string, string, string];
  const X = recettesFixture().find((r) => r.id === 'plat-poulet-riz_complet-brocoli') as Recette;
  // Seul X se prête aux restes : les placements sont déterministes.
  const seuls = recettesFixture().map((r) => (r.id === X.id ? r : { ...r, portionsMax: 1 }));
  const ctxX = (o: Partial<ContextePlan> = {}) => contexte({ recettes: seuls, ...o });
  const xD1 = construireRepas(ctxX(), X, 'diner', D1, facteurPourCible(X, ING, 828), 'cuisine');
  const idX = `${X.id}@${D1}`;
  const de = (r: PlanHorizon, d: string, c: string) => repas(r).find((m) => m.date === d && m.creneau === c);

  it('un jour non approvisionné garde ses repas conservés et planifie ses autres créneaux', () => {
    const r = planifierHorizon(ctxX(), entree({ dates: [D1], conserves: [xD1] }));
    expect(r.jours[0]?.repas.map((m) => m.creneau)).toEqual(CRENEAUX);
    expect(de(r, D1, 'diner')).toEqual(xD1);
    expect(verifierHorizon(r)).toEqual([]);
  });

  it('nuits suivantes : une cuisson conservée seule devient une préparation et place une portion au surlendemain', () => {
    const r = planifierHorizon(ctxX(), entree({ dates: [D1, D2, D3], conserves: [xD1] }));
    const portion = de(r, D3, 'dejeuner');
    expect(portion).toMatchObject({ origine: 'reste', recetteId: X.id, preparationId: idX });
    expect(repas(r).filter((m) => m.date === D2 && m.preparationId === idX)).toEqual([]);
    expect(de(r, D1, 'diner')).toEqual({ ...xD1, preparationId: idX });
    expect(r.preparations).toEqual([
      { id: idX, recetteId: X.id, dateCuisson: D1, facteurs: [xD1.facteur, portion?.facteur], dateLimite: ajouterJours(D1, 3) },
    ]);
    expect(verifierHorizon(r)).toEqual([]);
  });

  it('cuisson sur un jour approvisionné : jour figé, aucune portion ajoutée', () => {
    const r = planifierHorizon(ctxX(), entree({ dates: [D1, D2], conserves: [xD1], joursApprovisionnes: new Set([D1]) }));
    expect(r.jours[0]?.repas).toEqual([xD1]);
    expect(repas(r).some((m) => m.origine === 'reste')).toBe(false);
    expect(r.preparations).toEqual([]);
    expect(verifierHorizon(r)).toEqual([]);
  });

  it('une préparation existante avec de la place reçoit une portion (jamais le lendemain d’une autre), facteurs dans l’ordre chronologique', () => {
    // conservation de 4 jours : la portion du 03 ne laisse que le 05 (le 04 la suivrait)
    const X4 = { ...X, conservationJours: 4 };
    const prefs = { ...PREFS_TEST, restes: { ...PREFS_TEST.restes, portionsParCuisson: 3, conservationMaxJours: 4 } };
    const ctx = ctxX({ preferences: prefs, recettes: seuls.map((r) => (r.id === X.id ? X4 : r)) });
    const D5 = ajouterJours(D1, 4);
    const cuisson = { ...xD1, preparationId: idX };
    const p2 = construireRepas(ctx, X4, 'dejeuner', D3, facteurPourCible(X4, ING, 966), 'reste', idX);
    const prep: Preparation = { id: idX, recetteId: X.id, dateCuisson: D1, facteurs: [cuisson.facteur, p2.facteur], dateLimite: D5 };
    const perimee: Preparation = { ...prep, id: 'perimee@2026-11-01', dateCuisson: '2026-11-01', dateLimite: '2026-11-04' };
    const r = planifierHorizon(ctx, entree({ dates: [D1, D2, D3, D4, D5], conserves: [cuisson, p2], preparations: [prep, perimee, prep] }));
    expect(repas(r).filter((m) => m.date === D4 && m.recetteId === X.id)).toEqual([]);
    const p3 = de(r, D5, 'dejeuner');
    expect(p3).toMatchObject({ origine: 'reste', preparationId: idX });
    expect(r.preparations).toEqual([{ ...prep, facteurs: [cuisson.facteur, p2.facteur, p3?.facteur] }]);
    expect(verifierHorizon(r)).toEqual([]);
  });

  it('cuisson approvisionnée dont la portion tombe sur un jour recalculé : la portion (achetée) est replacée', () => {
    const cuisson = { ...xD1, preparationId: idX };
    const prep: Preparation = { id: idX, recetteId: X.id, dateCuisson: D1, facteurs: [cuisson.facteur, 1.4], dateLimite: ajouterJours(D1, 3) };
    const dates = [D1, D2, D3];
    const r = planifierHorizon(ctxX(), entree({ dates, conserves: [cuisson], preparations: [prep], joursApprovisionnes: new Set([D1]) }));
    const portion = de(r, D3, 'dejeuner');
    expect(portion).toMatchObject({ origine: 'reste', recetteId: X.id, preparationId: idX });
    expect(r.preparations).toEqual([{ ...prep, facteurs: [cuisson.facteur, portion?.facteur] }]);
    expect(verifierHorizon(r)).toEqual([]);
    // aucun créneau ne l'accepte (le lendemain est exclu) : la préparation ne compte plus que la cuisson
    const ajustementsParDate = { [D3]: { ...AJUSTEMENTS_VIDES, desactives: ['dejeuner' as const, 'diner' as const] } };
    const sans = planifierHorizon(ctxX(), entree({
      dates, conserves: [cuisson], preparations: [prep], joursApprovisionnes: new Set([D1]), ajustementsParDate,
    }));
    expect(sans.preparations).toEqual([{ ...prep, facteurs: [cuisson.facteur] }]);
    expect(verifierHorizon(sans)).toEqual([]);
  });

  it('M-c : portions achetées perdues signalées', () => {
    const cuisson = { ...xD1, preparationId: idX };
    const prep: Preparation = { id: idX, recetteId: X.id, dateCuisson: D1, facteurs: [cuisson.facteur, 1.4], dateLimite: ajouterJours(D1, 3) };
    // aucun créneau principal au surlendemain (le lendemain est exclu) : la portion achetée ne trouve pas de place
    const ajustementsParDate = { [D3]: { ...AJUSTEMENTS_VIDES, desactives: ['dejeuner' as const, 'diner' as const] } };
    const base = entree({ dates: [D1, D2, D3], conserves: [cuisson], preparations: [prep], ajustementsParDate });
    const perdue = [`portions_achetees_perdues:${idX}:1`];
    // lot engagé : cuisson sur un jour approvisionné, mangée, ou dans l'historique
    expect(planifierHorizon(ctxX(), { ...base, joursApprovisionnes: new Set([D1]) }).avertissements).toEqual(perdue);
    expect(planifierHorizon(ctxX(), { ...base, conserves: [{ ...cuisson, statut: 'mange' }] }).avertissements).toEqual(perdue);
    const passee = planifierHorizon(ctxX(), { ...base, dates: [D2, D3], historique: [cuisson], conserves: [] });
    expect(passee.avertissements).toEqual(perdue);
    // lot non engagé (cuisson prévue sur un jour à planifier) : rien n'était acheté
    expect(planifierHorizon(ctxX(), base).avertissements).toEqual([]);
    // horizon ordinaire
    expect(planifierHorizon(ctxX(), entree({ dates: [D1, D2, D3], conserves: [xD1] })).avertissements).toEqual([]);
  });

  it('un reste conservé dont la préparation est inconnue est écarté et son créneau replanifié', () => {
    const fantome = construireRepas(ctxX(), X, 'dejeuner', D2, 1, 'reste', 'fantome@2026-11-30');
    const r = planifierHorizon(ctxX(), entree({ dates: [D2], conserves: [fantome] }));
    expect(r.jours[0]?.repas.map((m) => m.creneau)).toEqual(CRENEAUX);
    expect(de(r, D2, 'dejeuner')?.origine).toBe('cuisine');
    expect(verifierHorizon(r)).toEqual([]);
  });
});

describe('planifierHorizon : règles de placement', () => {
  it('place la portion sur un déjeuner emporté avant un créneau plus précoce', () => {
    // Cuisson du jour 0 : le jour 2 (surlendemain) a deux créneaux libres, mais le déjeuner emporté du jour 3 passe avant.
    const quatre = DATES.slice(0, 4);
    const recettes = recettesFixture().map((r) => ({ ...r, transportable: true }));
    const prefs = { ...PREFS_TEST, joursDejeunerEmporte: [jourSemaine(quatre[3] as string)] };
    const r = planifierHorizon(contexte({ recettes, preferences: prefs }), entree({ dates: quatre }));
    expect(verifierHorizon(r)).toEqual([]);
    const premier = r.preparations.find((p) => p.dateCuisson === quatre[0]);
    expect(premier).toBeDefined();
    const m = repas(r).find((x) => x.date === quatre[3] && x.creneau === 'dejeuner');
    expect(m?.origine).toBe('reste');
    expect(m?.preparationId).toBe(premier?.id);
  });

  it('ne place aucune portion sur un créneau désactivé ou mangé ailleurs', () => {
    const ajustementsParDate = {
      [DATES[1] as string]: { ...AJUSTEMENTS_VIDES, desactives: ['dejeuner' as const] },
      [DATES[2] as string]: { ...AJUSTEMENTS_VIDES, mangeAilleurs: { diner: null } },
    };
    const r = planifierHorizon(contexte(), entree({ ajustementsParDate }));
    expect(verifierHorizon(r)).toEqual([]);
    const restes = repas(r).filter((m) => m.origine === 'reste');
    expect(restes.some((m) => (m.date === DATES[1] && m.creneau === 'dejeuner') || (m.date === DATES[2] && m.creneau === 'diner'))).toBe(false);
    expect(restes.length).toBeGreaterThan(0);
  });

  it('une portion de reste ignore le temps de préparation du créneau où elle est mangée (I4)', () => {
    // Plats de 30 min : trop longs pour un déjeuner de semaine (20 min), mais une boîte se réchauffe.
    const recettes = recettesFixture().map((r) => (r.creneaux.includes('diner') ? { ...r, tempsCuissonMin: 20, transportable: true } : r));
    const r = planifierHorizon(contexte({ recettes }), entree({ dates: DATES.slice(0, 3) }));
    expect(verifierHorizon(r)).toEqual([]);
    const dejeuners = repas(r).filter((m) => m.creneau === 'dejeuner');
    expect(dejeuners.length).toBeGreaterThan(0);
    expect(dejeuners.every((m) => m.origine === 'reste')).toBe(true);
  });

  it('garde une préparation existante portée par une cuisson de l’historique, et son reste conservé', () => {
    const x = recettesFixture()[0] as Recette;
    const id = `${x.id}@2026-11-30`;
    const cuisson = construireRepas(contexte(), x, 'diner', '2026-11-30', 1, 'cuisine', id);
    const reste = construireRepas(contexte(), x, 'dejeuner', DATES[1] as string, 1.2, 'reste', id);
    const existante = { id, recetteId: x.id, dateCuisson: '2026-11-30', facteurs: [1, 1.2], dateLimite: '2026-12-03' };
    const r = planifierHorizon(contexte(), entree({ historique: [cuisson], conserves: [reste], preparations: [existante] }));
    expect(r.preparations).toContainEqual(existante);
    expect(repas(r)).toContainEqual(reste);
    expect(verifierHorizon(r, [cuisson])).toEqual([]);
  });
});

describe('restes : jamais le lendemain de la cuisson', () => {
  const X = recettesFixture().find((r) => r.id === 'plat-poulet-riz_complet-brocoli') as Recette;
  const seuls = recettesFixture().map((r) => (r.id === X.id ? r : { ...r, portionsMax: 1 }));
  const trois = { ...PREFS_TEST, restes: { ...PREFS_TEST.restes, portionsParCuisson: 3 } };
  const [J10, J11, J12, J13] = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];

  it('ECART_MIN_RESTE_JOURS vaut 2 ; sur 14 jours, chaque portion vient au moins 2 jours après sa cuisson', () => {
    expect(ECART_MIN_RESTE_JOURS).toBe(2);
    const h = planifierHorizon(contexte({ preferences: trois }), entree());
    const portions = repas(h).filter((m) => m.origine === 'reste');
    expect(portions.length).toBeGreaterThan(0);
    for (const m of portions) {
      const p = h.preparations.find((x) => x.id === m.preparationId) as Preparation;
      expect(ecartJours(p.dateCuisson, m.date), `${m.preparationId} ${m.date}`).toBeGreaterThanOrEqual(2);
    }
    expect(verifierHorizon(h)).toEqual([]);
  });

  it('cuisson le 10, 3 portions, conservation 3 : une seule portion, le 12 (jamais le 11, ni le 13 qui suit le 12)', () => {
    // X adoré : la nouvelle cuisson est X le 10 quelle que soit la graine
    const ctx = contexte({ recettes: seuls, preferences: trois, gout: { ...GOUT_VIDE, recette: { [X.id]: 10 } } });
    const cuisson = construireRepas(ctx, X, 'diner', J10, facteurPourCible(X, ING, 828), 'cuisine');
    // cuisson conservée (mode nocturne, prolonger) ou nouvelle cuisson (planifierRestes) : même règle
    for (const conserves of [[cuisson], []]) {
      for (let graine = 1; graine <= 3; graine++) {
        const r = planifierHorizon({ ...ctx, rng: creerRng(graine) }, entree({ dates: [J10, J11, J12, J13], conserves }));
        const lot = r.preparations.find((p) => p.recetteId === X.id && p.dateCuisson === J10);
        expect(lot, `${conserves.length} ${graine}`).toBeDefined();
        const dates = repas(r).filter((m) => m.preparationId === lot?.id && m.origine === 'reste').map((m) => m.date);
        expect(dates).toEqual([J12]);
        expect(verifierHorizon(r)).toEqual([]);
      }
    }
  });

  it('conservation de 4 jours, 3 portions : portions le 12 et le 14, jamais deux jours qui se suivent', () => {
    const X4 = { ...X, conservationJours: 4 };
    const quatre = { ...PREFS_TEST, restes: { actif: true, portionsParCuisson: 3, conservationMaxJours: 4 } };
    const ctx = contexte({ recettes: seuls.map((r) => (r.id === X.id ? X4 : r)), preferences: quatre });
    const cuisson = construireRepas(ctx, X4, 'diner', J10, facteurPourCible(X4, ING, 828), 'cuisine');
    const r = planifierHorizon(ctx, entree({ dates: [J10, J11, J12, J13, '2026-12-14'], conserves: [cuisson] }));
    const lot = r.preparations.find((p) => p.dateCuisson === J10) as Preparation;
    expect(repas(r).filter((m) => m.preparationId === lot.id && m.origine === 'reste').map((m) => m.date)).toEqual([J12, '2026-12-14']);
    expect(verifierHorizon(r)).toEqual([]);
  });

  it('une portion ne va pas sur un jour qui touche le même plat (veille, jour même ou lendemain) : le lot est plus petit', () => {
    const ctx = contexte({ recettes: seuls });
    const cuisson = construireRepas(ctx, X, 'diner', J10, facteurPourCible(X, ING, 828), 'cuisine');
    const autre = construireRepas(ctx, X, 'diner', J13, facteurPourCible(X, ING, 828), 'cuisine');
    const r = planifierHorizon(ctx, entree({ dates: [J10, J11, J12, J13, '2026-12-14'], conserves: [cuisson, autre] }));
    expect(repas(r).filter((m) => m.recetteId === X.id).map((m) => `${m.date}:${m.origine}`)).toEqual([`${J10}:cuisine`, `${J13}:cuisine`]);
    expect(r.preparations).toEqual([]);
    expect(verifierHorizon(r)).toEqual([]);
  });

  it('conservation de 1 jour (réglage ou recette) : aucun reste', () => {
    const un = { ...PREFS_TEST, restes: { ...PREFS_TEST.restes, conservationMaxJours: 1 } };
    const r = planifierHorizon(contexte({ preferences: un }), entree());
    expect(r.preparations).toEqual([]);
    expect(repas(r).some((m) => m.origine === 'reste')).toBe(false);
    const courtes = recettesFixture().map((x) => ({ ...x, conservationJours: Math.min(x.conservationJours, 1) }));
    const q = planifierHorizon(contexte({ recettes: courtes }), entree());
    expect(q.preparations).toEqual([]);
    expect(repas(q).some((m) => m.origine === 'reste')).toBe(false);
  });

  it('une préparation existante ne place pas de portion le lendemain de sa cuisson', () => {
    const ctx = contexte({ recettes: seuls, preferences: trois });
    const id = `${X.id}@${J10}`;
    const cuisson = { ...construireRepas(ctx, X, 'diner', J10, facteurPourCible(X, ING, 828), 'cuisine'), preparationId: id };
    const prep: Preparation = { id, recetteId: X.id, dateCuisson: J10, facteurs: [cuisson.facteur, 1.2, 1.2], dateLimite: J13 };
    const r = planifierHorizon(ctx, entree({ dates: [J11, J12], historique: [cuisson], preparations: [prep] }));
    expect(repas(r).filter((m) => m.preparationId === id).map((m) => m.date)).toEqual([J12]);
  });
});

describe('invariant : jamais la même recette deux jours de suite (cuisson ou reste, tout créneau)', () => {
  /** Recettes présentes (repas actifs) deux jours de suite : `recette@date` du second jour. */
  const consecutifs = (h: PlanHorizon): string[] => h.jours.slice(1).flatMap((j, i) => {
    const actif = (m: RepasPlanifie) => m.statut !== 'mange_ailleurs' && m.statut !== 'desactive';
    const hier = new Set((h.jours[i]?.repas ?? []).filter(actif).map((m) => m.recetteId));
    return j.repas.filter((m) => actif(m) && hier.has(m.recetteId)).map((m) => `${m.recetteId}@${j.date}`);
  });

  it('sur 14 jours, 2 ou 3 portions par cuisson, conservation 3 ou 4 jours, graines 1 à 5', () => {
    const longues = recettesFixture().map((r) => ({ ...r, conservationJours: Math.max(r.conservationJours, 4) }));
    for (const portionsParCuisson of [2, 3]) {
      for (const conservationMaxJours of [3, 4]) {
        for (let graine = 1; graine <= 5; graine++) {
          const preferences = { ...PREFS_TEST, restes: { actif: true, portionsParCuisson, conservationMaxJours } };
          const h = planifierHorizon(contexte({ recettes: longues, preferences, rng: creerRng(graine) }), entree());
          const cas = `${portionsParCuisson} ${conservationMaxJours} ${graine}`;
          expect(consecutifs(h), cas).toEqual([]);
          expect(verifierHorizon(h), cas).toEqual([]);
          expect(repas(h).some((m) => m.origine === 'reste'), cas).toBe(true);
        }
      }
    }
  });
});

const SANS_PDJ = { ...AJUSTEMENTS_VIDES, desactives: ['petit_dejeuner' as const] };

describe('portionPour : accompagnement (§4.12)', () => {
  // Bœuf-pâtes à ×1,5 : 1029,5 kcal, soit 83 % d'un déjeuner à 1242 kcal (petit-déjeuner sauté).
  const boeuf = recettesFixture().find((x) => x.id === 'plat-boeuf-pates-brocoli') as Recette;
  const D = DATES[1] as string;

  it('une portion courte reçoit un accompagnement', () => {
    const ctxA = contexte({ accompagnements: CATALOGUE_ACCOMP });
    expect(portionPour(contexte(), boeuf, 'dejeuner', D, SANS_PDJ, 'p')).toBeUndefined(); // sans catalogue : hors ±10 %
    const p = portionPour(ctxA, boeuf, 'dejeuner', D, SANS_PDJ, 'p') as RepasPlanifie;
    expect(p).toMatchObject({ origine: 'reste', preparationId: 'p', facteur: 1.5, recetteId: boeuf.id });
    expect(p.accompagnement).toBeDefined();
    expect(Math.abs(p.nutriments.kcal - 1242)).toBeLessThanOrEqual(0.1 * 1242);
    expect(p.coutEur).toBeLessThanOrEqual(5 * 1.1);
    // interdits : un autre accompagnement, ou aucune portion
    const autre = portionPour(ctxA, boeuf, 'dejeuner', D, SANS_PDJ, 'p', new Set([p.accompagnement?.id as string]));
    expect(autre?.accompagnement?.id).not.toBe(p.accompagnement?.id);
    const ids = new Set(CATALOGUE_ACCOMP.map((a) => a.id));
    expect(portionPour(ctxA, boeuf, 'dejeuner', D, SANS_PDJ, 'p', ids)).toBeUndefined();
    // portion qui tient sa cible : jamais d'accompagnement
    expect(portionPour(ctxA, boeuf, 'dejeuner', D, AJUSTEMENTS_VIDES, 'p')?.accompagnement).toBeUndefined();
  });

  it('deux lots placent leurs portions le même jour : jamais deux fois le même accompagnement', () => {
    // Cuissons conservées de D1 (poulet-riz à midi, bœuf-riz le soir) ; D2 (surlendemain) sans petit-déjeuner : leurs
    // portions sont courtes et, chacune seule, prendraient le pain.
    const [D1, , D2] = DATES.slice(1, 4) as [string, string, string];
    const fixture = (id: string): Recette => recettesFixture().find((x) => x.id === id) as Recette;
    const [A, B] = [fixture('plat-poulet-riz_complet-brocoli'), fixture('plat-boeuf-riz_complet-brocoli')];
    const ctxA = contexte({ accompagnements: CATALOGUE_ACCOMP.filter((a) => a.id !== 'skyr') });
    expect(portionPour(ctxA, A, 'dejeuner', D2, SANS_PDJ, 'a')?.accompagnement?.id).toBe('pain');
    expect(portionPour(ctxA, B, 'diner', D2, SANS_PDJ, 'b')?.accompagnement?.id).toBe('pain');
    const conserves = [
      construireRepas(ctxA, A, 'dejeuner', D1, facteurPourCible(A, ING, cibleDe(D1, 'dejeuner')), 'cuisine'),
      construireRepas(ctxA, B, 'diner', D1, facteurPourCible(B, ING, cibleDe(D1, 'diner')), 'cuisine'),
    ];
    const r = planifierHorizon(ctxA, entree({ dates: DATES.slice(1, 4), conserves, ajustementsParDate: { [D2]: SANS_PDJ } }));
    const jour2 = r.jours[2]?.repas ?? [];
    expect(jour2.find((m) => m.creneau === 'dejeuner')).toMatchObject({ recetteId: A.id, origine: 'reste' });
    expect(jour2.find((m) => m.creneau === 'diner')).toMatchObject({ recetteId: B.id, origine: 'reste' });
    const ids = jour2.flatMap((m) => m.accompagnement?.id ?? []);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(verifierHorizon(r)).toEqual([]);
  });

  it('une nouvelle cuisson place sa portion sans reprendre l’accompagnement d’un repas déjà fixé ce jour-là', () => {
    // Seul X (poulet-riz) peut être cuisiné le soir de D1 ; sa portion va au déjeuner de D2 (surlendemain, sans
    // petit-déjeuner), dont le dîner conservé porte déjà le pain, que la portion seule prendrait.
    const [D1, , D2] = DATES.slice(1, 4) as [string, string, string];
    const fixture = (id: string): Recette => recettesFixture().find((x) => x.id === id) as Recette;
    const X = fixture('plat-poulet-riz_complet-brocoli');
    const Y = { ...fixture('plat-boeuf-riz_complet-brocoli'), portionsMax: 1 };
    const recettes = [...recettesFixture().filter((x) => !x.creneaux.includes('diner')), X, Y];
    const ctxA = contexte({ recettes, accompagnements: CATALOGUE_ACCOMP });
    const pain = CATALOGUE_ACCOMP.find((a) => a.id === 'pain') as Accompagnement;
    expect(portionPour(ctxA, X, 'dejeuner', D2, SANS_PDJ, 'x')?.accompagnement?.id).toBe('pain');
    const conserves = [
      construireRepas(ctxA, Y, 'dejeuner', D1, facteurPourCible(Y, ING, cibleDe(D1, 'dejeuner')), 'cuisine'),
      avecAccompagnement(ctxA, construireRepas(ctxA, Y, 'diner', D2, 1.5, 'cuisine'), pain, 2),
    ];
    const r = planifierHorizon(ctxA, entree({ dates: DATES.slice(1, 4), conserves, ajustementsParDate: { [D2]: SANS_PDJ } }));
    expect(r.jours[0]?.repas.find((m) => m.creneau === 'diner')).toMatchObject({ recetteId: X.id, origine: 'cuisine' });
    const portion = r.jours[2]?.repas.find((m) => m.creneau === 'dejeuner');
    expect(portion).toMatchObject({ recetteId: X.id, origine: 'reste' });
    expect(portion?.accompagnement).toBeDefined();
    expect(portion?.accompagnement?.id).not.toBe('pain');
    expect(verifierHorizon(r)).toEqual([]);
  });
});

describe('deplacerReste', () => {
  const ctx = contexte();
  const [D0, D1, D2, D3, D4] = DATES as [string, string, string, string, string];
  const recettes = recettesFixture();
  const r = recettes.find((x) => x.creneaux.includes('dejeuner') && x.creneaux.includes('diner')) as Recette;
  const autre = recettes.find((x) => x.id !== r.id && x.creneaux.includes('dejeuner') && x.creneaux.includes('diner')) as Recette;
  const autre2 = recettes.find((x) => ![r.id, autre.id].includes(x.id) && x.creneaux.includes('diner')) as Recette;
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
    // fenêtre de 6 jours : la portion du 03 part, celle du 05 reste ; le 04 et le 06 la touchent, le 07 la reçoit
    const [D5, D6, D7] = DATES.slice(5, 8) as [string, string, string];
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const p1 = m(r, D2, 'dejeuner', 'reste', id0);
    const p2 = m(r, D4, 'dejeuner', 'reste', id0);
    const avantDateCuisson = m(autre, D0, 'dejeuner', 'cuisine');
    const touche3 = m(autre, D3, 'dejeuner', 'cuisine');
    const touche5 = m(autre, D5, 'dejeuner', 'cuisine');
    const cible6 = m(autre2, D6, 'diner', 'cuisine');
    const horsFenetre = m(autre, D7, 'dejeuner', 'cuisine');
    const h = horizonDe(
      [avantDateCuisson, cuisine, p1, touche3, p2, touche5, cible6, horsFenetre],
      prep0(D6, [cuisine.facteur, p1.facteur, p2.facteur]), DATES.slice(0, 8),
    );
    expect(p1.facteur).toBe(p2.facteur);
    const res = deplacerReste(ctx, h, D2, 'dejeuner', new Set());
    expect(res.perdue).toBe(false);
    const tous = repas(res.horizon);
    expect(tous.find((x) => x.date === D2 && x.creneau === 'dejeuner')).toBeUndefined();
    expect(tous.find((x) => x.date === D6 && x.creneau === 'diner')).toMatchObject({ origine: 'reste', preparationId: id0, recetteId: r.id });
    for (const d of [D3, D5, D7]) expect(tous.find((x) => x.date === d)?.origine).toBe('cuisine');
    const portions = tous.filter((x) => x.preparationId === id0 && x.origine === 'reste');
    expect(portions.map((x) => x.date)).toEqual([D4, D6]);
    expect(res.horizon.preparations[0]?.facteurs).toEqual([cuisine.facteur, ...portions.map((x) => x.facteur)]);
    expect(verifierHorizon(res.horizon)).toEqual([]);
  });

  it('rejette les cibles antérieures à la portion, à la date de cuisson ou en dehors de la préparation', () => {
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const p2 = m(r, D2, 'dejeuner', 'reste', id0);
    const tot = m(autre2, D1, 'diner', 'cuisine');         // avant la portion, après la cuisson, créneau plus tardif
    const memeJourCuisson = m(autre, D0, 'dejeuner', 'cuisine');
    const approvisionne = m(autre, D3, 'dejeuner', 'cuisine');
    const autrePrep = m(autre2, D3, 'diner', 'cuisine', 'autre2@2026-12-01'); // autre recette : jamais deux fois le même plat
    const h = horizonDe([memeJourCuisson, cuisine, tot, p2, approvisionne, autrePrep], prep0(D3, [cuisine.facteur, p2.facteur]));
    const res = deplacerReste(ctx, h, D2, 'dejeuner', new Set([D3]));
    expect(res.perdue).toBe(true);
    expect(repas(res.horizon).find((x) => x.date === D1 && x.creneau === 'diner')?.origine).toBe('cuisine');
    expect(repas(res.horizon).find((x) => x.date === D3 && x.creneau === 'dejeuner')?.origine).toBe('cuisine');
    // autrePrep porte une préparation absente de l'horizon de test : seule incohérence, déjà présente à l'entrée
    expect(verifierHorizon(res.horizon)).toEqual([`cuisson_sans_preparation:${D3}:diner`]);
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
    expect(verifierHorizon(res.horizon)).toEqual([]);
  });

  it('retire la bonne portion quand plusieurs facteurs sont égaux', () => {
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const p1 = { ...m(r, D2, 'dejeuner', 'reste', id0), facteur: cuisine.facteur + 0.1 };
    const p2 = { ...m(r, D3, 'dejeuner', 'reste', id0), facteur: cuisine.facteur };
    const h = horizonDe([cuisine, p1, p2], prep0(D3, [cuisine.facteur, p1.facteur, p2.facteur]));
    const res = deplacerReste(ctx, h, D3, 'dejeuner', new Set());
    expect(res.horizon.preparations[0]?.facteurs).toEqual([cuisine.facteur, p1.facteur]);
    expect(verifierHorizon(res.horizon)).toEqual([]);
  });

  it('ignore une cible dont le créneau est désactivé à cette date', () => {
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const p1 = m(r, D1, 'dejeuner', 'reste', id0);
    const c3 = m(autre, D3, 'dejeuner', 'cuisine');
    const h = horizonDe([cuisine, p1, c3], prep0(D3, [cuisine.facteur, p1.facteur]));
    const aj = { [D3]: { ...AJUSTEMENTS_VIDES, desactives: ['dejeuner' as const] } };
    const perdue = deplacerReste(ctx, h, D1, 'dejeuner', new Set(), aj);
    expect(perdue.perdue).toBe(true);
    expect(verifierHorizon(perdue.horizon)).toEqual([]);
    const deplacee = deplacerReste(ctx, h, D1, 'dejeuner', new Set());
    expect(deplacee.perdue).toBe(false);
    expect(verifierHorizon(deplacee.horizon)).toEqual([]);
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
    expect(verifierHorizon(res.horizon)).toEqual([]);
  });

  it('portions antérieures hors horizon : leurs facteurs restent en tête et la préparation survit', () => {
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const p1 = { ...m(r, D2, 'dejeuner', 'reste', id0), facteur: cuisine.facteur + 0.05 };
    const p2 = m(r, D4, 'dejeuner', 'reste', id0);
    const c3 = m(autre, D4, 'diner', 'cuisine');
    const prep = prep0(D4, [cuisine.facteur, p1.facteur, p2.facteur]);
    const res = deplacerReste(ctx, horizonDe([p2, c3], prep, [D4]), D4, 'dejeuner', new Set());
    const p3 = repas(res.horizon).find((x) => x.date === D4 && x.creneau === 'diner') as RepasPlanifie;
    expect(res.perdue).toBe(false);
    expect(res.horizon.preparations[0]?.facteurs).toEqual([cuisine.facteur, p1.facteur, p3.facteur]);
    expect(verifierHorizon(res.horizon, [cuisine, p1])).toEqual([]);
    const perdue = deplacerReste(ctx, horizonDe([p2], prep, [D4]), D4, 'dejeuner', new Set());
    expect(perdue.perdue).toBe(true);
    expect(perdue.horizon.preparations).toEqual([{ ...prep, facteurs: [cuisine.facteur, p1.facteur] }]);
    expect(verifierHorizon(perdue.horizon, [cuisine, p1])).toEqual([]);
    // la recette la veille de la cible, dans l'historique, la ferme (jours consécutifs)
    const veille = m(r, D3, 'diner', 'cuisine');
    expect(deplacerReste(ctx, horizonDe([p2, c3], prep, [D4]), D4, 'dejeuner', new Set(), {}, [cuisine, p1, veille]).perdue).toBe(true);
  });

  it('deplacerReste respecte les accompagnements du jour', () => {
    // D3 sans petit-déjeuner : le déjeuner monte à 1242 kcal, la portion déplacée (r à ×1,5) a besoin d'un accompagnement.
    const ctxA = contexte({ accompagnements: CATALOGUE_ACCOMP });
    const aj = { [D3]: SANS_PDJ };
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const p1 = m(r, D1, 'dejeuner', 'reste', id0);
    const c3 = m(autre, D3, 'dejeuner', 'cuisine');
    const diner3 = m(autre, D3, 'diner', 'cuisine');
    const prep = prep0(D3, [cuisine.facteur, p1.facteur]);
    const dejeunerD3 = (h: PlanHorizon) => repas(h).find((x) => x.date === D3 && x.creneau === 'dejeuner') as RepasPlanifie;

    const libre = deplacerReste(ctxA, horizonDe([cuisine, p1, c3, diner3], prep), D1, 'dejeuner', new Set(), aj);
    const pris = dejeunerD3(libre.horizon).accompagnement?.id as string;
    expect(dejeunerD3(libre.horizon)).toMatchObject({ origine: 'reste', preparationId: id0 });
    expect(pris).toBeDefined();

    // le dîner du jour cible porte déjà cet accompagnement : la portion en prend un autre
    const deja = CATALOGUE_ACCOMP.find((a) => a.id === pris) as Accompagnement;
    const dinerAccompagne = avecAccompagnement(ctxA, diner3, deja, deja.pasMin);
    const res = deplacerReste(ctxA, horizonDe([cuisine, p1, c3, dinerAccompagne], prep), D1, 'dejeuner', new Set(), aj);
    const portion = dejeunerD3(res.horizon);
    expect(portion).toMatchObject({ origine: 'reste', preparationId: id0 });
    expect(portion.accompagnement).toBeDefined();
    expect(portion.accompagnement?.id).not.toBe(pris);
    expect(Math.abs(portion.nutriments.kcal - 1242)).toBeLessThanOrEqual(0.1 * 1242);
    expect(verifierHorizon(res.horizon)).toEqual([]);
  });

  it('ne déplace jamais une portion au lendemain de la cuisson', () => {
    // Portion héritée au lendemain (D1) : le dîner de D1 est encore à J+1, le déjeuner de D2 convient.
    const cuisine = m(r, D0, 'diner', 'cuisine', id0);
    const p1 = m(r, D1, 'dejeuner', 'reste', id0);
    const diner1 = m(autre, D1, 'diner', 'cuisine');
    const dejeuner2 = m(autre, D2, 'dejeuner', 'cuisine');
    const h = horizonDe([cuisine, p1, diner1, dejeuner2], prep0(D3, [cuisine.facteur, p1.facteur]));
    const res = deplacerReste(ctx, h, D1, 'dejeuner', new Set());
    expect(res.perdue).toBe(false);
    expect(repas(res.horizon).find((x) => x.date === D1 && x.creneau === 'diner')).toEqual(diner1);
    expect(repas(res.horizon).find((x) => x.date === D2 && x.creneau === 'dejeuner')).toMatchObject({ origine: 'reste', preparationId: id0 });
    expect(verifierHorizon(res.horizon)).toEqual([]);
    // seul le dîner de D1 reste : la portion est perdue
    const seul = deplacerReste(ctx, horizonDe([cuisine, p1, diner1], prep0(D3, [cuisine.facteur, p1.facteur])), D1, 'dejeuner', new Set());
    expect(seul.perdue).toBe(true);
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
