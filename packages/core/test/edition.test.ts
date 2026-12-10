import { describe, expect, it } from 'vitest';
import { avecAccompagnement } from '../src/accompagnement.ts';
import { listeCourses } from '../src/courses.ts';
import { ajouterJours } from '../src/dates.ts';
import {
  changerStatutRepas, garderJoursInchanges, reajusterJourDansHorizon, regenererJourDansHorizon, remplacerDansHorizon,
  verifierHorizon,
} from '../src/edition.ts';
import { deplacerReste, planifierHorizon } from '../src/horizon.ts';
import type { PlanHorizon } from '../src/horizon.ts';
import { facteurPourCible, grammes } from '../src/nutrition.ts';
import { construireRepas } from '../src/planificateur.ts';
import type { ContextePlan } from '../src/planificateur.ts';
import { creerRng } from '../src/rng.ts';
import { AJUSTEMENTS_VIDES, GOUT_VIDE } from '../src/types.ts';
import type { Accompagnement, Creneau, Ingredient, PlanJour, Preparation, Recette, RepasPlanifie } from '../src/types.ts';
import { CATALOGUE_ACCOMP, ING, PREFS_TEST, PROFIL_TEST, ZERO, recettesFixture } from './fixtures.ts';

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
    id: P, recetteId: 'bowl-poulet', dateCuisson: '2026-12-01', facteurs: [1.2, 1.1, 0.9], dateLimite: '2026-12-05', ...o,
  });
  // portions le 03 et le 05 : jamais deux jours de suite (invariant des jours consécutifs)
  const cuisson = repasV('2026-12-01', 'diner', { facteur: 1.2, preparationId: P });
  const p1 = repasV('2026-12-03', 'dejeuner', { facteur: 1.1, preparationId: P, origine: 'reste' });
  const p2 = repasV('2026-12-05', 'diner', { facteur: 0.9, preparationId: P, origine: 'reste' });

  it('horizon cohérent : aucune erreur', () => {
    expect(verifierHorizon(horizonV([cuisson, p1, p2, repasV('2026-12-03', 'diner', { recetteId: 'pates-beurre' })], [prep()]))).toEqual([]);
  });

  it('la cuisson ou des portions peuvent être dans l’historique', () => {
    expect(verifierHorizon(horizonV([p2], [prep()]), [cuisson, p1])).toEqual([]);
    expect(verifierHorizon(horizonV([p2], [prep()]))).toEqual([`preparation_orpheline:${P}`, `facteurs_incoherents:${P}`]);
  });

  it('reste sans préparation connue, cuisson sans préparation', () => {
    const orphelin = repasV('2026-12-03', 'dejeuner', { recetteId: 'x', origine: 'reste', preparationId: 'x@2026-12-01' });
    const sansId = repasV('2026-12-03', 'diner', { recetteId: 'z', origine: 'reste' });
    const cuissonSeule = repasV('2026-12-05', 'diner', { recetteId: 'y', preparationId: 'y@2026-12-05' });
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

  it('jamais deux repas d’une préparation le même jour ; portions dans [dateCuisson + 2, dateLimite]', () => {
    const memeJour = repasV('2026-12-03', 'diner', { facteur: 1, preparationId: P, origine: 'reste' });
    expect(verifierHorizon(horizonV([cuisson, p1, memeJour, p2], [prep({ facteurs: [1.2, 1.1, 1, 0.9] })])))
      .toEqual([`meme_jour:${P}:2026-12-03`, 'meme_plat_meme_jour:bowl-poulet:2026-12-03']);
    const tard = { ...p2, date: '2026-12-06' };
    const jourCuisson = { ...p1, date: '2026-12-01', creneau: 'dejeuner' as const };
    expect(verifierHorizon(horizonV([jourCuisson, cuisson, tard], [prep()]))).toEqual([
      `meme_jour:${P}:2026-12-01`, `portion_hors_fenetre:${P}:2026-12-01`, `portion_hors_fenetre:${P}:2026-12-06`,
      'meme_plat_meme_jour:bowl-poulet:2026-12-01',
    ]);
    // jamais le lendemain de la cuisson (ECART_MIN_RESTE_JOURS), qui est aussi le même plat deux jours de suite
    const lendemain = { ...p1, date: '2026-12-02' };
    expect(verifierHorizon(horizonV([cuisson, lendemain, p2], [prep()]))).toEqual([
      `portion_hors_fenetre:${P}:2026-12-02`, 'meme_plat_jours_consecutifs:bowl-poulet:2026-12-02',
    ]);
  });

  it('même recette deux jours de suite parmi les repas actifs, cuisson ou reste, tout créneau', () => {
    const a = repasV('2026-12-10', 'collation', { recetteId: 'pates-beurre' });
    const b = repasV('2026-12-11', 'dejeuner', { recetteId: 'pates-beurre' });
    const c = repasV('2026-12-12', 'diner', { recetteId: 'pates-beurre' });
    expect(verifierHorizon(horizonV([a, b, c], []))).toEqual([
      'meme_plat_jours_consecutifs:pates-beurre:2026-12-11', 'meme_plat_jours_consecutifs:pates-beurre:2026-12-12',
    ]);
    // portions d'une même cuisson qui se suivent
    const p3 = { ...p2, date: '2026-12-04', facteur: 0.9 };
    expect(verifierHorizon(horizonV([cuisson, p1, p3], [prep({ dateLimite: '2026-12-04' })])))
      .toEqual(['meme_plat_jours_consecutifs:bowl-poulet:2026-12-04']);
    // un repas mangé ailleurs ou désactivé ne compte pas ; deux repas figés (historique, mangé) non plus
    for (const statut of ['mange_ailleurs', 'desactive'] as const) {
      expect(verifierHorizon(horizonV([a, { ...b, statut }], [])), statut).toEqual([]);
    }
    expect(verifierHorizon(horizonV([{ ...b, statut: 'mange' }], []), [a])).toEqual([]);
    // un repas prévu à côté d'un repas figé est signalé
    expect(verifierHorizon(horizonV([b], []), [a])).toEqual(['meme_plat_jours_consecutifs:pates-beurre:2026-12-11']);
  });

  it('même recette deux fois le même jour parmi les repas actifs, cuisson ou reste, dont un prévu', () => {
    const midi = repasV('2026-12-10', 'dejeuner', { recetteId: 'pates-beurre' });
    const soir = repasV('2026-12-10', 'diner', { recetteId: 'pates-beurre' });
    expect(verifierHorizon(horizonV([midi, soir], []))).toEqual(['meme_plat_meme_jour:pates-beurre:2026-12-10']);
    expect(verifierHorizon(horizonV([midi, { ...soir, statut: 'desactive' }], []))).toEqual([]);
    expect(verifierHorizon(horizonV([{ ...midi, statut: 'mange' }, { ...soir, statut: 'mange' }], []))).toEqual([]);
  });

  it('recette ou date de cuisson incohérente avec la préparation', () => {
    expect(verifierHorizon(horizonV([cuisson, p1, p2], [prep({ dateCuisson: '2026-11-30' })]))).toEqual([`cuisson_incoherente:${P}`]);
    const autre = { ...p1, recetteId: 'pates-beurre' };
    expect(verifierHorizon(horizonV([cuisson, autre, p2], [prep()]))).toEqual([`portion_incoherente:${P}:2026-12-03`]);
  });

  it('M-a : lot non cuisiné signalé', () => {
    // statuts écrits directement (sans l'API), une portion encore prévue
    for (const statut of ['desactive', 'mange_ailleurs'] as const) {
      expect(verifierHorizon(horizonV([{ ...cuisson, statut }, p1, p2], [prep()]))).toEqual([`lot_non_cuisine:${P}`]);
    }
    expect(verifierHorizon(horizonV([p2], [prep()]), [{ ...cuisson, statut: 'desactive' }, p1])).toEqual([`lot_non_cuisine:${P}`]);
    expect(verifierHorizon(horizonV([{ ...cuisson, statut: 'mange' }, p1, p2], [prep()]))).toEqual([]);
    const aucunePrevue = [
      { ...cuisson, statut: 'desactive' as const }, { ...p1, statut: 'mange' as const }, { ...p2, statut: 'desactive' as const },
    ];
    expect(verifierHorizon(horizonV(aucunePrevue, [prep()]))).toEqual([]);
  });
});

// Horizon du mardi 1er au vendredi 4 décembre. Seul X (poulet, riz, brocoli) se prête aux restes : cuit mardi soir,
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
const ID_X = `${X.id}@${D0}`;
const H: PlanHorizon = planifierHorizon(ctxE(), {
  dates: [D0, D1, D2, D3], historique: [], ajustementsParDate: {}, preparations: [],
  conserves: [construireRepas(ctxE(), X, 'diner', D0, facteurPourCible(X, ING, 828), 'cuisine')],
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
  it('X cuit mardi soir nourrit le déjeuner emporté de jeudi', () => {
    expect(de(H, D0, 'diner')).toMatchObject({ recetteId: X.id, origine: 'cuisine', preparationId: ID_X });
    expect(de(H, D2, 'dejeuner')).toMatchObject({ recetteId: X.id, origine: 'reste', preparationId: ID_X });
    expect(H.preparations.map((p) => p.id)).toEqual([ID_X]);
    expect(verifierHorizon(H)).toEqual([]);
  });
});

describe('remplacerDansHorizon', () => {
  it('cuisson d’un lot, nouvelle recette sans restes : le créneau de la portion est replanifié (exp2 E7)', () => {
    const r = remplacerDansHorizon(ctxE(), H, D0, 'diner', []);
    expect(verifierHorizon(r.horizon)).toEqual([]);
    expect(de(r.horizon, D0, 'diner')?.recetteId).not.toBe(X.id);
    expect(de(r.horizon, D2, 'dejeuner')).toMatchObject({ origine: 'cuisine', statut: 'prevu' });
    expect(de(r.horizon, D2, 'dejeuner')?.recetteId).not.toBe(X.id);
    expect(tous(r.horizon).some((m) => m.preparationId === ID_X)).toBe(false);
    expect(r.horizon.preparations).toEqual([]);
    expect(r.avertissements).toEqual(['restes_replanifies:1']);
    for (const d of [D1, D3]) expect(r.horizon.jours.find((j) => j.date === d)).toEqual(H.jours.find((j) => j.date === d));
  });

  it('cuisson d’un lot, nouvelle recette à restes : la portion est recuisinée avec elle (nouveau lot)', () => {
    const r = remplacerDansHorizon(AVEC_Z(), H, D0, 'diner', []);
    const idZ = `${Z.id}@${D0}`;
    const cuisson = de(r.horizon, D0, 'diner');
    const portion = de(r.horizon, D2, 'dejeuner');
    expect(cuisson).toMatchObject({ recetteId: Z.id, origine: 'cuisine', preparationId: idZ });
    expect(portion).toMatchObject({ recetteId: Z.id, origine: 'reste', preparationId: idZ });
    expect(r.horizon.preparations).toEqual([
      { id: idZ, recetteId: Z.id, dateCuisson: D0, facteurs: [cuisson?.facteur, portion?.facteur], dateLimite: ajouterJours(D0, 3) },
    ]);
    expect(r.avertissements).toEqual([]);
    expect(verifierHorizon(r.horizon)).toEqual([]);
    achatsCouvrentLesRestes(r.horizon);
  });

  it('portion recuisinée avec la nouvelle recette : elle ne reprend pas un accompagnement du jour (§4.12)', () => {
    // Jeudi sans petit-déjeuner : la portion de Z (×1,5) reste courte au déjeuner et reçoit un accompagnement.
    const options = { ajustementsParDate: { [D2]: { ...AJUSTEMENTS_VIDES, desactives: ['petit_dejeuner' as Creneau] } } };
    const ctx = { ...AVEC_Z(), accompagnements: CATALOGUE_ACCOMP };
    const libre = remplacerDansHorizon(ctx, H, D0, 'diner', [], options);
    const pris = de(libre.horizon, D2, 'dejeuner')?.accompagnement?.id as string;
    expect(de(libre.horizon, D2, 'dejeuner')).toMatchObject({ recetteId: Z.id, origine: 'reste' });
    expect(pris).toBeDefined();
    // le dîner de jeudi porte déjà cet accompagnement : la portion en prend un autre
    const a = CATALOGUE_ACCOMP.find((x) => x.id === pris) as Accompagnement;
    const diner = de(H, D2, 'diner') as RepasPlanifie;
    const avecDiner: PlanHorizon = {
      ...H, jours: H.jours.map((j) => ({ ...j, repas: j.repas.map((m) => (m === diner ? avecAccompagnement(ctx, m, a, a.pasMin) : m)) })),
    };
    const r = remplacerDansHorizon(ctx, avecDiner, D0, 'diner', [], options);
    const portion = de(r.horizon, D2, 'dejeuner');
    expect(portion).toMatchObject({ recetteId: Z.id, origine: 'reste' });
    expect(portion?.accompagnement?.id).toBeDefined();
    expect(portion?.accompagnement?.id).not.toBe(pris);
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });

  it('cuisson sur un jour approvisionné : remplacée, ses restes replanifiés, achats en plus listés', () => {
    const achetes = new Set(['poulet', 'riz_complet', 'brocoli']);
    const options = { joursApprovisionnes: new Set([D0, D1]), ingredientsAchetes: achetes };
    const r = remplacerDansHorizon(AVEC_Z(), H, D0, 'diner', [], options);
    expect(de(r.horizon, D0, 'diner')).toMatchObject({ recetteId: Z.id, origine: 'cuisine' });
    expect(de(r.horizon, D0, 'diner')?.preparationId).toBeUndefined();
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
    expect(de(r.horizon, D0, 'diner')?.preparationId).toBeUndefined();
    expect(de(r.horizon, D2, 'dejeuner')?.origine).toBe('cuisine');
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });

  it('reste : jamais déplacé à côté du même plat (veille, jour même ou lendemain) ; un repas non actif ne compte pas', () => {
    // X aussi au goûter de vendredi : le dîner de jeudi le précède, vendredi le porte déjà ⇒ la portion est perdue
    const xD3 = construireRepas(ctxE(), X, 'collation', D3, 1, 'cuisine');
    const avec = (m: RepasPlanifie): PlanHorizon => ({
      ...H, jours: H.jours.map((j) => (j.date === D3 ? { ...j, repas: [...j.repas.filter((x) => x.creneau !== 'collation'), m] } : j)),
    });
    const r = remplacerDansHorizon(ctxE(), avec(xD3), D2, 'dejeuner', []);
    expect(r.avertissements).toEqual([`reste_perdu:${D2}:dejeuner`]);
    expect(tous(r.horizon).filter((m) => m.recetteId === X.id).map((m) => m.date)).toEqual([D0, D3]);
    expect(verifierHorizon(r.horizon)).toEqual([]);
    // mangé ailleurs, il ne compte pas : la portion passe au dîner de jeudi comme d'habitude
    const q = remplacerDansHorizon(ctxE(), avec({ ...xD3, statut: 'mange_ailleurs' }), D2, 'dejeuner', []);
    expect(de(q.horizon, D2, 'diner')).toMatchObject({ recetteId: X.id, origine: 'reste', preparationId: ID_X });
    expect(verifierHorizon(q.horizon)).toEqual([]);
  });

  it('NB-1 : reste perdu dont la cuisson est dans l’historique', () => {
    // la veille (historique) : X cuit le soir, lot de 2 portions ; l'horizon commence le lendemain, dont le déjeuner
    // est l'unique portion. Les courses de l'horizon sont faites : la portion ne peut aller nulle part.
    const historique = H.jours.find((j) => j.date === D0)?.repas ?? [];
    const h: PlanHorizon = { jours: H.jours.filter((j) => j.date > D0), preparations: H.preparations };
    const cuisson = de(H, D0, 'diner') as RepasPlanifie;
    const p = H.preparations[0] as Preparation;
    expect(p.facteurs).toHaveLength(2);
    expect(verifierHorizon(h, historique)).toEqual([]);
    const res = remplacerDansHorizon(ctxE(), h, D2, 'dejeuner', historique, { joursApprovisionnes: new Set([D2, D3]) });
    expect(res.avertissements).toContain(`reste_perdu:${D2}:dejeuner`);
    expect(verifierHorizon(res.horizon, historique)).toEqual([]);
    expect(res.horizon.preparations).toEqual([{ ...p, facteurs: [cuisson.facteur] }]);
    expect(de(res.horizon, D2, 'dejeuner')).toMatchObject({ origine: 'cuisine', statut: 'prevu' });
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
    // seule reste l'incohérence de l'entrée : la cuisson de mardi pointe vers la préparation retirée
    expect(verifierHorizon(r.horizon)).toEqual([`cuisson_sans_preparation:${D0}:diner`]);
  });

  it('ne mute pas ses entrées ; est déterministe ; date inconnue : erreur', () => {
    const copie = structuredClone(H);
    const a = remplacerDansHorizon(ctxE(), H, D0, 'diner', []);
    expect(H).toEqual(copie);
    expect(verifierHorizon(a.horizon)).toEqual([]);
    expect(remplacerDansHorizon(ctxE(), H, D0, 'diner', [])).toEqual(a);
    expect(() => remplacerDansHorizon(ctxE(), H, '2026-12-25', 'diner', [])).toThrow(/2026-12-25/);
  });
});

describe('reaffecter : la portion suit la nouvelle cuisson seulement si les règles des restes le permettent', () => {
  const avecJour = (h: PlanHorizon, d: string, c: Creneau, m: RepasPlanifie): PlanHorizon => ({
    ...h, jours: h.jours.map((j) => (j.date === d ? { ...j, repas: j.repas.map((x) => (x.creneau === c ? m : x)) } : j)),
  });

  it('J+2 : une portion héritée le lendemain de la cuisson n’est pas recuisinée, son créneau est replanifié', () => {
    // horizon hérité (avant la règle J+2) : la portion de X est mercredi midi, le lendemain de la cuisson
    const portion = de(H, D2, 'dejeuner') as RepasPlanifie;
    const midiD1 = de(H, D1, 'dejeuner') as RepasPlanifie;
    const herite = avecJour(avecJour(H, D1, 'dejeuner', { ...portion, date: D1 }), D2, 'dejeuner', { ...midiD1, date: D2 });
    expect(verifierHorizon(herite)).toContain(`portion_hors_fenetre:${ID_X}:${D1}`);
    const r = remplacerDansHorizon(AVEC_Z(), herite, D0, 'diner', []);
    expect(de(r.horizon, D0, 'diner')).toMatchObject({ recetteId: Z.id, origine: 'cuisine' });
    expect(de(r.horizon, D1, 'dejeuner')).toMatchObject({ origine: 'cuisine' });
    expect([X.id, Z.id]).not.toContain(de(r.horizon, D1, 'dejeuner')?.recetteId);
    expect(r.avertissements).toEqual(['restes_replanifies:1']);
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });

  it('jours consécutifs : une portion qui toucherait la nouvelle recette n’est pas recuisinée', () => {
    // Z déjà au dîner de vendredi : la portion de jeudi midi ne devient pas Z (jeudi puis vendredi)
    const ctx = { ...AVEC_Z(), preferences: { ...PREFS_TEST, varieteJours: 1 } };
    const zD3 = construireRepas(ctx, Z, 'diner', D3, facteurPourCible(Z, ING, 828), 'cuisine');
    const r = remplacerDansHorizon(ctx, avecJour(H, D3, 'diner', zD3), D0, 'diner', []);
    expect(de(r.horizon, D0, 'diner')).toMatchObject({ recetteId: Z.id, origine: 'cuisine' });
    expect(de(r.horizon, D0, 'diner')?.preparationId).toBeUndefined();
    expect(de(r.horizon, D2, 'dejeuner')).toMatchObject({ origine: 'cuisine' });
    expect([X.id, Z.id]).not.toContain(de(r.horizon, D2, 'dejeuner')?.recetteId);
    expect(r.horizon.preparations).toEqual([]);
    expect(r.avertissements).toEqual(['restes_replanifies:1']);
    expect(verifierHorizon(r.horizon)).toEqual([]);
    // sans Z vendredi, la portion devient bien Z (témoin)
    const t = remplacerDansHorizon(ctx, H, D0, 'diner', []);
    expect(de(t.horizon, D2, 'dejeuner')).toMatchObject({ recetteId: Z.id, origine: 'reste' });
  });
});

describe('regenererJourDansHorizon', () => {
  it('replanifie les repas cuisinés du jour, restes de la cuisson compris (exp2 E8)', () => {
    const r = regenererJourDansHorizon(ctxE(), H, D0, []);
    const avant = H.jours.find((j) => j.date === D0)?.repas.filter((m) => m.origine === 'cuisine').map((m) => m.recetteId) ?? [];
    const apres = r.horizon.jours.find((j) => j.date === D0)?.repas ?? [];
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
  it('changerStatutRepas vers prevu', () => {
    const off = changerStatutRepas(ctxE(), H, D2, 'dejeuner', 'desactive', []).horizon;
    expect(de(off, D2, 'dejeuner')?.statut).toBe('desactive');
    const r = changerStatutRepas(ctxE(), off, D2, 'dejeuner', 'prevu', []);
    expect(de(r.horizon, D2, 'dejeuner')?.statut).toBe('prevu');
    expect(r.horizon.jours.filter((j) => j.date !== D2)).toEqual(off.jours.filter((j) => j.date !== D2));
    expect(r.horizon.preparations).toEqual(off.preparations);
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });
  it('cuisson d’un lot mangée ailleurs : personne ne cuisine, ses portions sont replanifiées', () => {
    const r = changerStatutRepas(ctxE(), H, D0, 'diner', 'mange_ailleurs', []);
    expect(de(r.horizon, D0, 'diner')).toEqual({ ...(de(H, D0, 'diner') as RepasPlanifie), statut: 'mange_ailleurs', preparationId: undefined });
    expect(de(r.horizon, D2, 'dejeuner')?.origine).toBe('cuisine');
    expect(r.horizon.preparations).toEqual([]);
    expect(r.avertissements).toEqual(['restes_replanifies:1']);
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });

  it('cuisson mangée : rien d’autre ne change ; reste désactivé : seul son statut change', () => {
    const mange = changerStatutRepas(ctxE(), H, D0, 'diner', 'mange', []);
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
    const r = changerStatutRepas(ctxE(), off, D0, 'diner', 'desactive', []);
    expect(de(r.horizon, D2, 'dejeuner')).toMatchObject({ recetteId: X.id, origine: 'cuisine', statut: 'desactive' });
    expect(de(r.horizon, D2, 'dejeuner')?.preparationId).toBeUndefined();
    expect(r.avertissements).toEqual([]);
    expect(verifierHorizon(r.horizon)).toEqual([]);
  });
});

describe('reajusterJourDansHorizon', () => {
  it('cible changée : mêmes recettes, facteurs recalculés, facteurs des préparations mis à jour', () => {
    const ctx = ctxE({ profil: { ...PROFIL_TEST, poidsKg: 95 } });
    const cuisson = reajusterJourDansHorizon(ctx, H, D0, []);
    expect(de(cuisson.horizon, D0, 'diner')?.facteur).not.toBe(de(H, D0, 'diner')?.facteur);
    expect(cuisson.horizon.preparations[0]?.facteurs[0]).toBe(de(cuisson.horizon, D0, 'diner')?.facteur);
    expect(verifierHorizon(cuisson.horizon)).toEqual([]);
    const portion = reajusterJourDansHorizon(ctx, cuisson.horizon, D2, []);
    expect(portion.horizon.preparations[0]?.facteurs).toEqual([de(cuisson.horizon, D0, 'diner')?.facteur, de(portion.horizon, D2, 'dejeuner')?.facteur]);
    expect(portion.horizon.jours.find((j) => j.date === D2)?.repas.map((m) => m.recetteId))
      .toEqual(H.jours.find((j) => j.date === D2)?.repas.map((m) => m.recetteId));
    expect(verifierHorizon(portion.horizon)).toEqual([]);
    expect(portion.achatsEnPlus).toEqual([]);
  });

  it('M-b : une boîte déjà cuisinée garde sa taille', () => {
    // boîte de jeudi midi à ×1 (dans H elle est déjà au plafond ×1,5) ; petit-déjeuner de jeudi désactivé : la cible
    // du déjeuner monte
    const boite = construireRepas(ctxE(), X, 'dejeuner', D2, 1, 'reste', ID_X);
    const base: PlanHorizon = {
      jours: H.jours.map((j) => ({ ...j, repas: j.repas.map((m) => (m.date === D2 && m.creneau === 'dejeuner' ? boite : m)) })),
      preparations: H.preparations.map((p) => ({ ...p, facteurs: [p.facteurs[0] as number, 1] })),
    };
    expect(verifierHorizon(base)).toEqual([]);
    const options = { ajustementsParDate: { [D2]: { ...AJUSTEMENTS_VIDES, desactives: ['petit_dejeuner' as const] } } };
    const mangee = changerStatutRepas(ctxE(), base, D0, 'diner', 'mange', []).horizon;
    const fige = reajusterJourDansHorizon(ctxE(), mangee, D2, [], options);
    expect(de(fige.horizon, D2, 'dejeuner')?.facteur).toBe(1);
    expect(fige.horizon.preparations).toEqual(base.preparations);
    expect(verifierHorizon(fige.horizon)).toEqual([]);
    // cuisson dans l'historique : déjà cuisinée elle aussi
    const historique = base.jours.find((j) => j.date === D0)?.repas ?? [];
    const suite: PlanHorizon = { jours: base.jours.filter((j) => j.date > D0), preparations: base.preparations };
    const passee = reajusterJourDansHorizon(ctxE(), suite, D2, historique, options);
    expect(de(passee.horizon, D2, 'dejeuner')?.facteur).toBe(1);
    expect(passee.horizon.preparations).toEqual(base.preparations);
    expect(verifierHorizon(passee.horizon, historique)).toEqual([]);
    // témoin : cuisson prévue, la portion est redimensionnée
    const temoin = reajusterJourDansHorizon(ctxE(), base, D2, [], options);
    expect(de(temoin.horizon, D2, 'dejeuner')?.facteur).toBe(1.5);
    expect(temoin.horizon.preparations[0]?.facteurs[1]).toBe(1.5);
    expect(verifierHorizon(temoin.horizon)).toEqual([]);
  });
});

describe('reajusterJourDansHorizon : accompagnement sur un jour approvisionné (§4.12, §4.6)', () => {
  it('un accompagnement ajouté au réajustement figure dans les achats en plus, sauf s’il est déjà acheté', () => {
    // Jeudi approvisionné, petit-déjeuner sauté : la portion de X monte à ×1,5, reste courte et reçoit un accompagnement.
    const ctx = ctxE({ accompagnements: CATALOGUE_ACCOMP });
    const ajustementsParDate = { [D2]: { ...AJUSTEMENTS_VIDES, desactives: ['petit_dejeuner' as Creneau] } };
    const recettesD2 = tous(H).filter((m) => m.date === D2).flatMap((m) => parId.get(m.recetteId)?.lignes ?? []);
    const achetes = new Set(recettesD2.map((l) => l.ingredientId));
    const options = { joursApprovisionnes: new Set([D0, D1, D2]), ingredientsAchetes: achetes, ajustementsParDate };
    const r = reajusterJourDansHorizon(ctx, H, D2, [], options);
    const accomp = de(r.horizon, D2, 'dejeuner')?.accompagnement;
    expect(accomp).toBeDefined();
    const ajoutes = [...new Set(tous(r.horizon).filter((m) => m.date === D2).flatMap((m) => m.accompagnement?.ingredientId ?? []))];
    expect(r.achatsEnPlus).toContain(accomp?.ingredientId);
    expect(r.achatsEnPlus).toEqual(ajoutes);
    // déjà achetés : rien en plus ; sans ingrédients achetés connus, ou jour non approvisionné : rien non plus
    expect(reajusterJourDansHorizon(ctx, H, D2, [], { ...options, ingredientsAchetes: new Set([...achetes, ...ajoutes]) }).achatsEnPlus)
      .toEqual([]);
    expect(reajusterJourDansHorizon(ctx, H, D2, [], { ...options, ingredientsAchetes: undefined }).achatsEnPlus).toEqual([]);
    expect(reajusterJourDansHorizon(ctx, H, D2, [], { ...options, joursApprovisionnes: new Set([D0, D1]) }).achatsEnPlus).toEqual([]);
    // accompagnement inchangé (même id, même quantité) : rien à acheter
    expect(reajusterJourDansHorizon(ctx, r.horizon, D2, [], options).achatsEnPlus).toEqual([]);
  });
});

describe('garderJoursInchanges', () => {
  it('M-e : garderJoursInchanges', () => {
    const [, j1, j2] = H.jours as [PlanJour, PlanJour, PlanJour];
    const avant: PlanJour = { ...j1, relachements: ['variete'] };
    // mêmes repas : objets différents, clés dans un autre ordre
    const melange = (m: RepasPlanifie): RepasPlanifie =>
      Object.fromEntries(Object.entries(structuredClone(m)).reverse()) as RepasPlanifie;
    const memes: PlanJour = { ...j1, repas: j1.repas.map(melange), relachements: [] };
    expect(JSON.stringify(memes.repas)).not.toBe(JSON.stringify(j1.repas));
    const [garde, neuf] = garderJoursInchanges([avant], [memes, j2]);
    expect(garde).toBe(avant);
    expect(neuf).toBe(j2);
    const changes = j1.repas.map((m, i) => (i === 0 ? { ...m, facteur: m.facteur + 0.1 } : m));
    const autres: PlanJour = { ...j1, repas: changes, relachements: ['budget'] };
    expect(garderJoursInchanges([avant], [autres])).toEqual([{ ...autres, relachements: ['variete', 'budget'] }]);
  });

  it('m3 : repas dans un autre ordre → jour inchangé', () => {
    const [, j1] = H.jours as [PlanJour, PlanJour, PlanJour];
    const inverse: PlanJour = { ...j1, repas: [...j1.repas].reverse() };
    expect(j1.repas.length).toBeGreaterThan(1);
    expect(garderJoursInchanges([j1], [inverse])[0]).toBe(j1);
  });

  it('C3 : mêmes repas mais cibles différentes → jour neuf, relâchements unis', () => {
    const [, j1] = H.jours as [PlanJour, PlanJour, PlanJour];
    const avant: PlanJour = { ...j1, relachements: ['variete'] };
    const apres: PlanJour = {
      ...j1, relachements: ['budget'], cibles: { ...j1.cibles, cibleJourKcal: j1.cibles.cibleJourKcal + 100 },
    };
    const [r] = garderJoursInchanges([avant], [apres]);
    expect(r).not.toBe(avant);
    expect(r).toEqual({ ...apres, relachements: ['variete', 'budget'] });
  });
});
