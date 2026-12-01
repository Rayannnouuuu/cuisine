import { describe, expect, it } from 'vitest';
import { listeCourses } from '../src/courses.ts';
import { ajouterJours } from '../src/dates.ts';
import {
  changerStatutRepas, reajusterJourDansHorizon, regenererJourDansHorizon, remplacerDansHorizon, verifierHorizon,
} from '../src/edition.ts';
import { deplacerReste, planifierHorizon } from '../src/horizon.ts';
import type { PlanHorizon } from '../src/horizon.ts';
import { facteurPourCible, grammes } from '../src/nutrition.ts';
import { construireRepas } from '../src/planificateur.ts';
import type { ContextePlan } from '../src/planificateur.ts';
import { creerRng } from '../src/rng.ts';
import { GOUT_VIDE } from '../src/types.ts';
import type { Creneau, Ingredient, Preparation, Recette, RepasPlanifie } from '../src/types.ts';
import { ING, PREFS_TEST, PROFIL_TEST, ZERO, recettesFixture } from './fixtures.ts';

const repasV = (date: string, creneau: Creneau, o: Partial<RepasPlanifie> = {}): RepasPlanifie => ({
  date, creneau, recetteId: 'bowl-poulet', facteur: 1, nutriments: ZERO, coutEur: 0, poidsG: 0, legumesG: 0, satiete: 0,
  origine: 'cuisine', statut: 'prevu', ...o,
});
const horizonV = (ms: RepasPlanifie[], preparations: Preparation[]): PlanHorizon => ({
  jours: [...new Set(ms.map((m) => m.date))].sort().map((date) => ({
    date, cibles: { cibleJourKcal: 0, cibles: {}, ecartKcal: 0, modifie: false },
    repas: ms.filter((m) => m.date === date), relachements: [], avertissements: [],
  })),
  preparations,
});

describe('verifierHorizon', () => {
  const P = 'bowl-poulet@2026-12-01';
  const prep = (o: Partial<Preparation> = {}): Preparation => ({
    id: P, recetteId: 'bowl-poulet', dateCuisson: '2026-12-01', facteurs: [1.2, 1.1, 0.9], dateLimite: '2026-12-04', ...o,
  });
  const cuisson = repasV('2026-12-01', 'diner', { facteur: 1.2, preparationId: P });
  const p1 = repasV('2026-12-02', 'dejeuner', { facteur: 1.1, preparationId: P, origine: 'reste' });
  const p2 = repasV('2026-12-04', 'diner', { facteur: 0.9, preparationId: P, origine: 'reste' });

  it('horizon cohérent : aucune erreur', () => {
    expect(verifierHorizon(horizonV([cuisson, p1, p2, repasV('2026-12-02', 'diner')], [prep()]))).toEqual([]);
  });

  it('la cuisson ou des portions peuvent être dans l’historique', () => {
    expect(verifierHorizon(horizonV([p2], [prep()]), [cuisson, p1])).toEqual([]);
    expect(verifierHorizon(horizonV([p2], [prep()]))).toEqual([`preparation_orpheline:${P}`, `facteurs_incoherents:${P}`]);
  });

  it('reste sans préparation connue, cuisson sans préparation', () => {
    const orphelin = repasV('2026-12-03', 'dejeuner', { origine: 'reste', preparationId: 'x@2026-12-01' });
    const sansId = repasV('2026-12-03', 'diner', { origine: 'reste' });
    const cuissonSeule = repasV('2026-12-05', 'diner', { preparationId: 'y@2026-12-05' });
    expect(verifierHorizon(horizonV([cuisson, p1, p2, orphelin, sansId, cuissonSeule], [prep()]))).toEqual([
      'reste_orphelin:2026-12-03:dejeuner', 'reste_orphelin:2026-12-03:diner', 'cuisson_sans_preparation:2026-12-05:diner',
    ]);
  });

  it('préparation orpheline, en double, deux cuissons', () => {
    expect(verifierHorizon(horizonV([p1, p2], [prep()]))).toContain(`preparation_orpheline:${P}`);
    expect(verifierHorizon(horizonV([cuisson, p1, p2], [prep(), prep()]))).toEqual([`preparation_en_double:${P}`]);
    const deux = repasV('2026-12-01', 'dejeuner', { facteur: 1.2, preparationId: P });
    expect(verifierHorizon(horizonV([deux, cuisson, p1, p2], [prep()]))).toContain(`cuissons_multiples:${P}`);
  });

  it('facteurs : [cuisson, …portions par ordre chronologique]', () => {
    expect(verifierHorizon(horizonV([cuisson, p1, p2], [prep({ facteurs: [1.2, 0.9, 1.1] })]))).toEqual([`facteurs_incoherents:${P}`]);
    expect(verifierHorizon(horizonV([cuisson, p1, p2], [prep({ facteurs: [1.2, 1.1] })]))).toEqual([`facteurs_incoherents:${P}`]);
  });

  it('jamais deux repas d’une préparation le même jour ; portions dans ]dateCuisson, dateLimite]', () => {
    const memeJour = repasV('2026-12-02', 'diner', { facteur: 1, preparationId: P, origine: 'reste' });
    expect(verifierHorizon(horizonV([cuisson, p1, memeJour, p2], [prep({ facteurs: [1.2, 1.1, 1, 0.9] })])))
      .toEqual([`meme_jour:${P}:2026-12-02`]);
    const tard = { ...p2, date: '2026-12-05' };
    const jourCuisson = { ...p1, date: '2026-12-01', creneau: 'dejeuner' as const };
    expect(verifierHorizon(horizonV([jourCuisson, cuisson, tard], [prep()]))).toEqual([
      `meme_jour:${P}:2026-12-01`, `portion_hors_fenetre:${P}:2026-12-01`, `portion_hors_fenetre:${P}:2026-12-05`,
    ]);
  });

  it('recette ou date de cuisson incohérente avec la préparation', () => {
    expect(verifierHorizon(horizonV([cuisson, p1, p2], [prep({ dateCuisson: '2026-11-30' })]))).toEqual([`cuisson_incoherente:${P}`]);
    const autre = { ...p1, recetteId: 'pates-beurre' };
    expect(verifierHorizon(horizonV([cuisson, autre, p2], [prep()]))).toEqual([`portion_incoherente:${P}:2026-12-02`]);
  });
});

// Horizon du mardi 1er au vendredi 4 décembre. Seul X (poulet, riz, brocoli) se prête aux restes : cuit mercredi soir,
// une portion jeudi midi (déjeuner emporté). Z (bœuf, riz, brocoli), absent de l'horizon, peut être ajouté.
const [D0, D1, D2, D3] = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'] as const;
const fixture = (id: string): Recette => recettesFixture().find((r) => r.id === id) as Recette;
const X = fixture('plat-poulet-riz_complet-brocoli');
const Z = fixture('plat-boeuf-riz_complet-brocoli');
const SEULS = recettesFixture().filter((r) => r.id !== Z.id).map((r) => (r.id === X.id ? r : { ...r, portionsMax: 1 }));
const ctxE = (o: Partial<ContextePlan> = {}): ContextePlan => ({
  profil: PROFIL_TEST, preferences: PREFS_TEST, recettes: SEULS, ingredients: ING, prixUtilisateur: {}, gout: GOUT_VIDE,
  rng: creerRng(11), ...o,
});
const AVEC_Z = (): ContextePlan => ctxE({ recettes: [...SEULS, Z], gout: { ...GOUT_VIDE, recette: { [Z.id]: 10 } } });
const ID_X = `${X.id}@${D1}`;
const H: PlanHorizon = planifierHorizon(ctxE(), {
  dates: [D0, D1, D2, D3], historique: [], ajustementsParDate: {}, preparations: [],
  conserves: [construireRepas(ctxE(), X, 'diner', D1, facteurPourCible(X, ING, 828), 'cuisine')],
});
const tous = (h: PlanHorizon): RepasPlanifie[] => h.jours.flatMap((j) => j.repas);
const de = (h: PlanHorizon, d: string, c: Creneau): RepasPlanifie | undefined => tous(h).find((m) => m.date === d && m.creneau === c);
const parId = new Map([...recettesFixture()].map((r) => [r.id, r]));

/** La liste de courses de l'horizon achète, pour chaque préparation, la quantité cuisinée de toutes ses portions. */
function achatsCouvrentLesRestes(h: PlanHorizon): void {
  const liste = listeCourses(tous(h), h.preparations, parId, ING, {}, new Set(), D0, D3);
  for (const p of h.preparations) {
    const r = parId.get(p.recetteId) as Recette;
    const l = r.lignes.find((x) => x.ajustable) as Recette['lignes'][number];
    const g = liste.lignes.find((x) => x.ingredientId === l.ingredientId)?.grammes ?? 0;
    expect(g).toBeGreaterThanOrEqual(grammes(l, ING.get(l.ingredientId) as Ingredient) * p.facteurs.reduce((a, f) => a + f, 0) - 1e-9);
  }
}

describe('horizon de test des éditions', () => {
  it('X cuit mercredi soir nourrit le déjeuner emporté de jeudi', () => {
    expect(de(H, D1, 'diner')).toMatchObject({ recetteId: X.id, origine: 'cuisine', preparationId: ID_X });
    expect(de(H, D2, 'dejeuner')).toMatchObject({ recetteId: X.id, origine: 'reste', preparationId: ID_X });
    expect(H.preparations.map((p) => p.id)).toEqual([ID_X]);
    expect(verifierHorizon(H)).toEqual([]);
  });
});

describe('remplacerDansHorizon', () => {
  it('cuisson d’un lot, nouvelle recette sans restes : le créneau de la portion est replanifié (exp2 E7)', () => {
    const r = remplacerDansHorizon(ctxE(), H, D1, 'diner', []);
    expect(verifierHorizon(r.horizon)).toEqual([]);
    expect(de(r.horizon, D1, 'diner')?.recetteId).not.toBe(X.id);
    expect(de(r.horizon, D2, 'dejeuner')).toMatchObject({ origine: 'cuisine', statut: 'prevu' });
    expect(de(r.horizon, D2, 'dejeuner')?.recetteId).not.toBe(X.id);
    expect(tous(r.horizon).some((m) => m.preparationId === ID_X)).toBe(false);
    expect(r.horizon.preparations).toEqual([]);
    expect(r.avertissements).toEqual(['restes_replanifies:1']);
    for (const d of [D0, D3]) expect(r.horizon.jours.find((j) => j.date === d)).toEqual(H.jours.find((j) => j.date === d));
  });

  it('cuisson d’un lot, nouvelle recette à restes : la portion est recuisinée avec elle (nouveau lot)', () => {
    const r = remplacerDansHorizon(AVEC_Z(), H, D1, 'diner', []);
    const idZ = `${Z.id}@${D1}`;
    const cuisson = de(r.horizon, D1, 'diner');
    const portion = de(r.horizon, D2, 'dejeuner');
    expect(cuisson).toMatchObject({ recetteId: Z.id, origine: 'cuisine', preparationId: idZ });
    expect(portion).toMatchObject({ recetteId: Z.id, origine: 'reste', preparationId: idZ });
    expect(r.horizon.preparations).toEqual([
      { id: idZ, recetteId: Z.id, dateCuisson: D1, facteurs: [cuisson?.facteur, portion?.facteur], dateLimite: ajouterJours(D1, 3) },
    ]);
    expect(r.avertissements).toEqual([]);
    expect(verifierHorizon(r.horizon)).toEqual([]);
    achatsCouvrentLesRestes(r.horizon);
  });

  it('cuisson sur un jour approvisionné : remplacée, ses restes replanifiés, achats en plus listés', () => {
    const achetes = new Set(['poulet', 'riz_complet', 'brocoli']);
    const options = { joursApprovisionnes: new Set([D0, D1]), ingredientsAchetes: achetes };
    const r = remplacerDansHorizon(AVEC_Z(), H, D1, 'diner', [], options);
    expect(de(r.horizon, D1, 'diner')).toMatchObject({ recetteId: Z.id, origine: 'cuisine' });
    expect(de(r.horizon, D1, 'diner')?.preparationId).toBeUndefined();
    expect(de(r.horizon, D2, 'dejeuner')?.origine).toBe('cuisine');
    expect(r.avertissements).toEqual(['restes_replanifies:1']);
    expect(r.achatsEnPlus).toEqual(['boeuf']);
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });

  it('reste : la portion est déplacée sur le prochain repas compatible, le créneau libéré reçoit une nouvelle cuisson', () => {
    const r = remplacerDansHorizon(ctxE(), H, D2, 'dejeuner', []);
    expect(de(r.horizon, D2, 'diner')).toMatchObject({ recetteId: X.id, origine: 'reste', preparationId: ID_X });
    expect(de(r.horizon, D2, 'dejeuner')).toMatchObject({ origine: 'cuisine' });
    expect(de(r.horizon, D2, 'dejeuner')?.recetteId).not.toBe(X.id);
    expect(r.avertissements).toEqual([]);
    expect(verifierHorizon(r.horizon)).toEqual([]);
    achatsCouvrentLesRestes(r.horizon);
  });

  it('reste sans place dans la fenêtre : perdue et signalée, la préparation disparaît', () => {
    const r = remplacerDansHorizon(ctxE(), H, D2, 'dejeuner', [], { joursApprovisionnes: new Set([D2, D3]) });
    expect(r.avertissements).toEqual([`reste_perdu:${D2}:dejeuner`]);
    expect(r.horizon.preparations).toEqual([]);
    expect(de(r.horizon, D1, 'diner')?.preparationId).toBeUndefined();
    expect(de(r.horizon, D2, 'dejeuner')?.origine).toBe('cuisine');
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });

  it('repas simple : variété face aux jours suivants (I2), autres jours inchangés', () => {
    const r = remplacerDansHorizon(ctxE(), H, D0, 'dejeuner', []);
    const nouveau = de(r.horizon, D0, 'dejeuner') as RepasPlanifie;
    expect(nouveau.recetteId).not.toBe(de(H, D0, 'dejeuner')?.recetteId);
    expect(r.horizon.jours.find((j) => j.date === D0)?.relachements).toEqual([]);
    const plusTard = tous(H).filter((m) => m.date > D0 && m.origine === 'cuisine').map((m) => m.recetteId);
    expect(plusTard).not.toContain(nouveau.recetteId);
    expect(r.horizon.jours.slice(1)).toEqual(H.jours.slice(1));
    expect(r.horizon.preparations).toEqual(H.preparations);
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });

  it('repas non prévu : horizon inchangé, repas_non_modifiable', () => {
    const h = changerStatutRepas(ctxE(), H, D0, 'dejeuner', 'mange', []).horizon;
    expect(verifierHorizon(h)).toEqual([]);
    const r = remplacerDansHorizon(ctxE(), h, D0, 'dejeuner', []);
    expect(r).toEqual({ horizon: h, achatsEnPlus: [], avertissements: ['repas_non_modifiable:dejeuner'] });
  });

  it('créneau vide (portion déplacée par deplacerReste) : il est rempli (I3)', () => {
    const vide = deplacerReste(ctxE(), H, D2, 'dejeuner', new Set()).horizon;
    expect(de(vide, D2, 'dejeuner')).toBeUndefined();
    const r = remplacerDansHorizon(ctxE(), vide, D2, 'dejeuner', []);
    expect(de(r.horizon, D2, 'dejeuner')?.origine).toBe('cuisine');
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });

  it('reste orphelin (préparation inconnue) : son créneau est simplement replanifié', () => {
    const casse = { ...H, preparations: [] };
    const r = remplacerDansHorizon(ctxE(), casse, D2, 'dejeuner', []);
    expect(de(r.horizon, D2, 'dejeuner')?.origine).toBe('cuisine');
    expect(r.avertissements).toEqual([]);
    // seule reste l'incohérence de l'entrée : la cuisson de mercredi pointe vers la préparation retirée
    expect(verifierHorizon(r.horizon)).toEqual([`cuisson_sans_preparation:${D1}:diner`]);
  });

  it('ne mute pas ses entrées ; est déterministe ; date inconnue : erreur', () => {
    const copie = structuredClone(H);
    const a = remplacerDansHorizon(ctxE(), H, D1, 'diner', []);
    expect(H).toEqual(copie);
    expect(verifierHorizon(a.horizon)).toEqual([]);
    expect(remplacerDansHorizon(ctxE(), H, D1, 'diner', [])).toEqual(a);
    expect(() => remplacerDansHorizon(ctxE(), H, '2026-12-25', 'diner', [])).toThrow(/2026-12-25/);
  });
});

describe('regenererJourDansHorizon', () => {
  it('replanifie les repas cuisinés du jour, restes de la cuisson compris (exp2 E8)', () => {
    const r = regenererJourDansHorizon(ctxE(), H, D1, []);
    const avant = H.jours.find((j) => j.date === D1)?.repas.filter((m) => m.origine === 'cuisine').map((m) => m.recetteId) ?? [];
    const apres = r.horizon.jours.find((j) => j.date === D1)?.repas ?? [];
    expect(apres).toHaveLength(4);
    for (const m of apres) expect(avant).not.toContain(m.recetteId);
    expect(de(r.horizon, D2, 'dejeuner')?.recetteId).not.toBe(X.id);
    expect(r.avertissements).toEqual(['restes_replanifies:1']);
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });

  it('jour approvisionné : favorise les achats et liste les achats en plus (I5)', () => {
    const achetes = new Set(['boeuf', 'pates']);
    const options = { joursApprovisionnes: new Set([D0]), ingredientsAchetes: achetes };
    const r = regenererJourDansHorizon(ctxE(), H, D0, [], options);
    const sans = regenererJourDansHorizon(ctxE(), H, D0, [], { joursApprovisionnes: new Set([D0]) });
    const part = (h: PlanHorizon): number => (h.jours[0]?.repas ?? [])
      .flatMap((m) => parId.get(m.recetteId)?.lignes ?? []).filter((l) => achetes.has(l.ingredientId)).length;
    expect(part(r.horizon)).toBeGreaterThan(part(sans.horizon));
    const attendus = [...new Set((r.horizon.jours[0]?.repas ?? []).flatMap((m) => parId.get(m.recetteId)?.lignes ?? [])
      .map((l) => l.ingredientId).filter((i) => !ING.get(i)?.placard && !achetes.has(i)))];
    expect(r.achatsEnPlus).toEqual(attendus);
    expect(sans.achatsEnPlus).toEqual([]);
    expect(verifierHorizon(r.horizon)).toEqual([]);
    expect(verifierHorizon(sans.horizon)).toEqual([]);
  });
});

describe('changerStatutRepas', () => {
  it('cuisson d’un lot mangée ailleurs : personne ne cuisine, ses portions sont replanifiées', () => {
    const r = changerStatutRepas(ctxE(), H, D1, 'diner', 'mange_ailleurs', []);
    expect(de(r.horizon, D1, 'diner')).toEqual({ ...(de(H, D1, 'diner') as RepasPlanifie), statut: 'mange_ailleurs', preparationId: undefined });
    expect(de(r.horizon, D2, 'dejeuner')?.origine).toBe('cuisine');
    expect(r.horizon.preparations).toEqual([]);
    expect(r.avertissements).toEqual(['restes_replanifies:1']);
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });

  it('cuisson mangée : rien d’autre ne change ; reste désactivé : seul son statut change', () => {
    const mange = changerStatutRepas(ctxE(), H, D1, 'diner', 'mange', []);
    expect(mange.horizon.preparations).toEqual(H.preparations);
    expect(de(mange.horizon, D2, 'dejeuner')).toEqual(de(H, D2, 'dejeuner'));
    expect(verifierHorizon(mange.horizon)).toEqual([]);
    const off = changerStatutRepas(ctxE(), H, D2, 'dejeuner', 'desactive', []);
    expect(de(off.horizon, D2, 'dejeuner')).toEqual({ ...(de(H, D2, 'dejeuner') as RepasPlanifie), statut: 'desactive' });
    expect(off.horizon.preparations).toEqual(H.preparations);
    expect(verifierHorizon(off.horizon)).toEqual([]);
  });

  it('cuisson désactivée après une portion désactivée : la portion se détache du lot', () => {
    const off = changerStatutRepas(ctxE(), H, D2, 'dejeuner', 'desactive', []).horizon;
    const r = changerStatutRepas(ctxE(), off, D1, 'diner', 'desactive', []);
    expect(de(r.horizon, D2, 'dejeuner')).toMatchObject({ recetteId: X.id, origine: 'cuisine', statut: 'desactive' });
    expect(de(r.horizon, D2, 'dejeuner')?.preparationId).toBeUndefined();
    expect(r.avertissements).toEqual([]);
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });
});

describe('reajusterJourDansHorizon', () => {
  it('cible changée : mêmes recettes, facteurs recalculés, facteurs des préparations mis à jour', () => {
    const ctx = ctxE({ profil: { ...PROFIL_TEST, poidsKg: 95 } });
    const cuisson = reajusterJourDansHorizon(ctx, H, D1, []);
    expect(de(cuisson.horizon, D1, 'diner')?.facteur).not.toBe(de(H, D1, 'diner')?.facteur);
    expect(cuisson.horizon.preparations[0]?.facteurs[0]).toBe(de(cuisson.horizon, D1, 'diner')?.facteur);
    expect(verifierHorizon(cuisson.horizon)).toEqual([]);
    const portion = reajusterJourDansHorizon(ctx, cuisson.horizon, D2, []);
    expect(portion.horizon.preparations[0]?.facteurs).toEqual([de(cuisson.horizon, D1, 'diner')?.facteur, de(portion.horizon, D2, 'dejeuner')?.facteur]);
    expect(portion.horizon.jours.find((j) => j.date === D2)?.repas.map((m) => m.recetteId))
      .toEqual(H.jours.find((j) => j.date === D2)?.repas.map((m) => m.recetteId));
    expect(verifierHorizon(portion.horizon)).toEqual([]);
    expect(portion.achatsEnPlus).toEqual([]);
  });
});
