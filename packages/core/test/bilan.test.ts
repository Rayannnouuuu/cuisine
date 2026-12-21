import { describe, expect, it } from 'vitest';
import { besoinCalorique } from '../src/calories.ts';
import { ajouterJours } from '../src/dates.ts';
import { bilanSemaine, debutSemaine, vueProgres, type EntreeSuivi } from '../src/bilan.ts';
import { objectifProteines, serieTendance } from '../src/suivi.ts';
import type {
  AjustementCible, Creneau, Ecart, Fringale, ObjectifPoids, PlanJour, Profil, RepasPlanifie, StatutRepas,
} from '../src/types.ts';
import { PROFIL_TEST } from './fixtures.ts';

const LUNDI = '2026-12-14'; // lundi
const AUJOURDHUI = '2026-12-21'; // lundi suivant
const OBJECTIF: ObjectifPoids = { poidsViseKg: 80, rythmeKgSemaine: 0.5, poidsDepartKg: 90, dateDepart: '2026-11-23' };
const PROFIL: Profil = {
  ...PROFIL_TEST, age: 35, poidsKg: 90, activite: 'sedentaire', objectif: 'perte',
  cibleManuelleKcal: 2200, objectifPoids: OBJECTIF,
};

function repas(date: string, creneau: Creneau, statut: StatutRepas, proteines = 20, fibres = 5): RepasPlanifie {
  return {
    date, creneau, recetteId: 'r', facteur: 1,
    nutriments: { kcal: 500, proteines, glucides: 50, lipides: 10, sucres: 5, fibres },
    coutEur: 1, poidsG: 300, legumesG: 100, satiete: 1, origine: 'cuisine', statut,
  };
}
function jour(date: string, rs: RepasPlanifie[]): { date: string; plan: PlanJour } {
  return {
    date,
    plan: {
      date, cibles: { cibleJourKcal: 2000, cibles: {}, ecartKcal: 0, modifie: false },
      repas: rs, relachements: [], avertissements: [],
    },
  };
}
const entree = (p: Partial<EntreeSuivi> = {}): EntreeSuivi => ({
  profil: PROFIL, jours: [], pesees: [], fringales: [], ecarts: [], ajustements: [], ...p,
});
const adj = (date: string, p: Partial<AjustementCible> = {}): AjustementCible => ({
  date, ancienneKcal: 2200, nouvelleKcal: 2100, raison: 'lente', penteKgSemaine: -0.1, rythmeKgSemaine: 0.5, ...p,
});
const fring = (date: string, ...moments: Fringale['moments']): Fringale => ({ date, moments });
const ec = (id: string, date: string, taille: Ecart['taille'] = 'petit'): Ecart => ({ id, date, taille });
const semaineTerminee = (du = LUNDI) => (i: number) => ajouterJours(du, i);

describe('debutSemaine', () => {
  it('lundi → lui-même, dimanche → lundi précédent', () => {
    expect(debutSemaine('2026-12-21')).toBe('2026-12-21');
    expect(debutSemaine('2026-12-27')).toBe('2026-12-21');
    expect(debutSemaine('2026-12-23')).toBe('2026-12-21');
  });
});

describe('bilanSemaine — repas, protéines, écarts, fringales', () => {
  it('compte les repas par statut', () => {
    const j = jour(LUNDI, [
      repas(LUNDI, 'dejeuner', 'mange'), repas(LUNDI, 'diner', 'mange'),
      repas(LUNDI, 'collation', 'mange_ailleurs'), repas(LUNDI, 'petit_dejeuner', 'desactive'),
    ]);
    const b = bilanSemaine(entree({ jours: [j] }), LUNDI, AUJOURDHUI);
    expect(b.repas).toEqual({ commePrevu: 2, mangesAilleurs: 1, desactives: 1 });
    expect(b.du).toBe(LUNDI);
    expect(b.au).toBe('2026-12-20');
    expect(b.partiel).toBe(false);
  });
  it('protéines : somme des repas mangés par jour, moyenne sur les jours avec repas', () => {
    const cible = objectifProteines(PROFIL);
    const jours = [
      jour(LUNDI, [repas(LUNDI, 'dejeuner', 'mange', cible), repas(LUNDI, 'diner', 'mange_ailleurs', 500)]),
      jour(ajouterJours(LUNDI, 1), [repas(ajouterJours(LUNDI, 1), 'dejeuner', 'mange', 50, 9), repas(ajouterJours(LUNDI, 1), 'diner', 'mange', 20, 1)]),
      jour(ajouterJours(LUNDI, 2), [repas(ajouterJours(LUNDI, 2), 'dejeuner', 'prevu', 99)]),
    ];
    const b = bilanSemaine(entree({ jours }), LUNDI, AUJOURDHUI);
    expect(b.proteines.jours).toBe(2);
    expect(b.proteines.joursAtteints).toBe(1);
    expect(b.proteines.moyenneG).toBe(Math.round((cible + 70) / 2));
    expect(b.fibresMoyenneG).toBe(Math.round((5 + 10) / 2));
  });
  it('semaine en cours : partiel, seuls les jours avant aujourd’hui comptent', () => {
    const auj = ajouterJours(AUJOURDHUI, 2);
    const jours = [0, 1, 2, 3].map((i) => jour(ajouterJours(AUJOURDHUI, i), [repas(ajouterJours(AUJOURDHUI, i), 'dejeuner', 'mange')]));
    const b = bilanSemaine(entree({ jours }), AUJOURDHUI, auj);
    expect(b.partiel).toBe(true);
    expect(b.repas.commePrevu).toBe(2);
    expect(b.proteines.jours).toBe(2);
  });
  it('écarts et fringales comptés', () => {
    const b = bilanSemaine(entree({
      ecarts: [ec('a', LUNDI, 'petit'), ec('b', LUNDI, 'gros'), ec('c', ajouterJours(LUNDI, 9), 'moyen')],
      fringales: [fring(LUNDI, 'soir', 'matin'), fring(ajouterJours(LUNDI, 1), 'soir'), fring(ajouterJours(LUNDI, 2)), fring(ajouterJours(LUNDI, 10), 'soir')],
    }), LUNDI, AUJOURDHUI);
    expect(b.ecarts).toEqual({ petit: 1, moyen: 0, gros: 1 });
    expect(b.fringales).toEqual({ jours: 2, matin: 1, apres_midi: 0, soir: 2 });
  });
  it('poids : tendance du premier et du dernier jour, null sans pesée', () => {
    expect(bilanSemaine(entree(), LUNDI, AUJOURDHUI).poids).toBeNull();
    const pesees = [
      { date: ajouterJours(LUNDI, -7), poidsKg: 90 }, { date: ajouterJours(LUNDI, 6), poidsKg: 88 },
    ];
    const b = bilanSemaine(entree({ pesees }), LUNDI, AUJOURDHUI);
    const s = serieTendance(pesees, '2026-12-20');
    const debut = s.find((x) => x.date === LUNDI)!.poidsKg;
    const fin = s[s.length - 1]!.poidsKg;
    expect(b.poids).toEqual({ debutKg: debut, finKg: fin, ecartKg: Math.round((fin - debut) * 100) / 100 });
  });
  it('cible : l’ajustement de la semaine dont la cible change', () => {
    const a = adj(ajouterJours(LUNDI, 3));
    const b = bilanSemaine(entree({ ajustements: [adj(ajouterJours(LUNDI, 1), { nouvelleKcal: 2200 }), a, adj(ajouterJours(LUNDI, -3))] }), LUNDI, AUJOURDHUI);
    expect(b.cible).toEqual(a);
    expect(bilanSemaine(entree({ ajustements: [adj(ajouterJours(LUNDI, 1), { nouvelleKcal: 2200 })] }), LUNDI, AUJOURDHUI).cible).toBeNull();
  });
});

describe('bilanSemaine — conseils', () => {
  const codes = (e: EntreeSuivi, du = LUNDI, auj = AUJOURDHUI) => bilanSemaine(e, du, auj).conseils.map((c) => c.code);
  const j = semaineTerminee();
  const ent = (p: Partial<EntreeSuivi> = {}): EntreeSuivi => entree({ pesees: [{ date: j(6), poidsKg: 90 }], ...p });
  it('fringales du soir 3 jours → en premier ; soir + après-midi → les deux', () => {
    const soir = [0, 1, 2].map((i) => fring(j(i), 'soir'));
    expect(codes(ent({ fringales: soir }))).toEqual(['fringales_soir']);
    const les2 = [0, 1, 2].map((i) => fring(j(i), 'soir', 'apres_midi'));
    expect(codes(ent({ fringales: les2, ecarts: [0, 1, 2].map((i) => ec(String(i), j(i))) }))).toEqual(['fringales_soir', 'fringales_apres_midi']);
  });
  it('fringales du matin seules', () => {
    expect(codes(ent({ fringales: [0, 1, 2].map((i) => fring(j(i), 'matin')) }))).toEqual(['fringales_matin']);
  });
  it('3 écarts', () => {
    const c = bilanSemaine(ent({ ecarts: [0, 1, 2].map((i) => ec(String(i), j(i))) }), LUNDI, AUJOURDHUI).conseils;
    expect(c).toEqual([{ code: 'ecarts', valeur: 3 }]);
  });
  it('protéines manquées 4 jours', () => {
    const jours = [0, 1, 2, 3].map((i) => jour(j(i), [repas(j(i), 'dejeuner', 'mange', 10)]));
    expect(codes(ent({ jours }))).toEqual(['proteines']);
    const trois = [0, 1, 2].map((i) => jour(j(i), [repas(j(i), 'dejeuner', 'mange', 10)]));
    expect(codes(ent({ jours: trois }))).not.toContain('proteines');
  });
  it('dîner sauté 3 fois', () => {
    const jours = [
      jour(j(0), [repas(j(0), 'diner', 'desactive')]), jour(j(1), [repas(j(1), 'diner', 'mange_ailleurs')]),
      jour(j(2), [repas(j(2), 'diner', 'desactive'), repas(j(2), 'collation', 'desactive')]),
    ];
    const c = bilanSemaine(ent({ jours }), LUNDI, AUJOURDHUI).conseils;
    expect(c).toEqual([{ code: 'creneau_saute', creneau: 'diner' }]);
  });
  it('pesée ancienne : objectif actif seulement', () => {
    const auj = ajouterJours(AUJOURDHUI, 2);
    const du = AUJOURDHUI;
    const pesees = [{ date: ajouterJours(auj, -10), poidsKg: 89 }];
    expect(codes(ent({ pesees }), du, auj)).toContain('pesee_ancienne');
    expect(codes(ent({ pesees: [{ date: ajouterJours(auj, -9), poidsKg: 89 }] }), du, auj)).not.toContain('pesee_ancienne');
    expect(codes(ent({ pesees, profil: { ...PROFIL, objectifPoids: undefined } }), du, auj)).not.toContain('pesee_ancienne');
    expect(codes(ent({ pesees, profil: { ...PROFIL, objectif: 'maintien' } }), du, auj)).not.toContain('pesee_ancienne');
  });
  it('pesée ancienne : semaine passée évaluée à son dimanche', () => {
    const dim = ajouterJours(LUNDI, 6);
    const un = (jours: number) => codes(entree({ pesees: [{ date: ajouterJours(dim, -jours), poidsKg: 89 }] }));
    expect(un(10)).toContain('pesee_ancienne');
    expect(un(9)).not.toContain('pesee_ancienne');
    expect(codes(entree())).toContain('pesee_ancienne');
    expect(codes(entree({ profil: { ...PROFIL, objectifPoids: undefined } }))).not.toContain('pesee_ancienne');
  });
  it('perte rapide', () => {
    expect(codes(ent({ ajustements: [adj(j(2), { raison: 'rapide', nouvelleKcal: 2300 })] }))).toEqual(['perte_rapide']);
  });
  it('encouragement : poids qui baisse, sinon repas', () => {
    const pesees = [{ date: ajouterJours(LUNDI, -7), poidsKg: 95 }, { date: j(6), poidsKg: 85 }];
    const b = bilanSemaine(ent({ pesees }), LUNDI, AUJOURDHUI);
    expect(b.conseils).toHaveLength(1);
    expect(b.conseils[0]).toMatchObject({ code: 'encouragement', motif: 'poids' });
    expect(b.conseils[0]!.valeur).toBe(Math.round(-b.poids!.ecartKg * 10) / 10);
    const jours = [jour(j(0), [repas(j(0), 'dejeuner', 'mange', 200), repas(j(0), 'diner', 'mange', 200)])];
    expect(bilanSemaine(ent({ jours }), LUNDI, AUJOURDHUI).conseils).toEqual([{ code: 'encouragement', motif: 'repas', valeur: 2 }]);
  });
  it('au plus deux conseils, jamais d’encouragement avec un autre', () => {
    const e = ent({
      fringales: [0, 1, 2].map((i) => fring(j(i), 'soir', 'apres_midi', 'matin')),
      ecarts: [0, 1, 2].map((i) => ec(String(i), j(i))),
      ajustements: [adj(j(2), { raison: 'rapide', nouvelleKcal: 2300 })],
    });
    const c = codes(e);
    expect(c).toEqual(['fringales_soir', 'fringales_apres_midi']);
  });
});

describe('vueProgres', () => {
  const pesees = [
    { date: '2026-12-01', poidsKg: 90 }, { date: '2026-12-10', poidsKg: 88.5 }, { date: '2026-12-20', poidsKg: 87 },
  ];
  it('sans objectifPoids : objectif null, bilanEnCours présent', () => {
    const v = vueProgres(entree({ profil: { ...PROFIL, objectifPoids: undefined } }), AUJOURDHUI);
    expect(v.objectif).toBeNull();
    expect(v.bilanEnCours.du).toBe(AUJOURDHUI);
    expect(v.poidsActuelKg).toBe(90);
    expect(v.prochainControle).toBeNull();
    expect(v.cibleKcal).toBe(besoinCalorique(PROFIL).cible);
  });
  it('objectif actif', () => {
    const v = vueProgres(entree({ pesees }), AUJOURDHUI);
    const t = serieTendance(pesees, AUJOURDHUI);
    const actuel = t[t.length - 1]!.poidsKg;
    expect(v.poidsActuelKg).toBe(actuel);
    expect(v.objectif).toMatchObject({ etat: 'actif', perduKg: 90 - actuel, totalKg: 10, poidsActuelKg: actuel });
    expect(v.objectif!.pourcent).toBe(Math.round(((90 - actuel) / 10) * 100));
    expect(v.tendance).toEqual(t);
    expect(v.objectifProteinesG).toBe(objectifProteines(PROFIL));
    expect(v.optionsRythme).toHaveLength(3);
    expect(v.objectif!.arriveeEstimee).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('pourcent borné', () => {
    const v = vueProgres(entree({ pesees: [{ date: '2026-12-01', poidsKg: 95 }, { date: '2026-12-20', poidsKg: 95 }] }), AUJOURDHUI);
    expect(v.objectif!.pourcent).toBe(0);
    expect(v.objectif!.perduKg).toBeLessThan(0);
  });
  it('atteint', () => {
    const v = vueProgres(entree({ pesees: [{ date: '2026-12-01', poidsKg: 79 }] }), AUJOURDHUI);
    expect(v.objectif!.etat).toBe('atteint');
    expect(v.objectif!.pourcent).toBe(100);
    expect(v.objectif!.arriveeEstimee).toBeNull();
    expect(v.prochainControle).toBeNull();
  });
  it('pause en maintien', () => {
    const v = vueProgres(entree({ profil: { ...PROFIL, objectif: 'maintien' }, pesees }), AUJOURDHUI);
    expect(v.objectif!.etat).toBe('pause');
    expect(v.objectif!.arriveeEstimee).toBeNull();
    expect(v.prochainControle).toBeNull();
  });
  it('bilanPrecedent', () => {
    expect(vueProgres(entree(), AUJOURDHUI).bilanPrecedent).toBeNull();
    const v = vueProgres(entree({ jours: [jour(LUNDI, [repas(LUNDI, 'dejeuner', 'mange')])] }), AUJOURDHUI);
    expect(v.bilanPrecedent?.du).toBe(LUNDI);
    const w = vueProgres(entree({ jours: [jour(LUNDI, [repas(LUNDI, 'dejeuner', 'prevu')])] }), AUJOURDHUI);
    expect(w.bilanPrecedent).toBeNull();
    const p = vueProgres(entree({ pesees: [{ date: ajouterJours(LUNDI, 2), poidsKg: 89 }] }), AUJOURDHUI);
    expect(p.bilanPrecedent).not.toBeNull();
  });
  it('ajustements du plus récent au plus ancien, 10 au plus', () => {
    const aj = Array.from({ length: 12 }, (_, i) => adj(ajouterJours('2026-10-01', i * 3)));
    const v = vueProgres(entree({ ajustements: aj }), AUJOURDHUI);
    expect(v.ajustements).toHaveLength(10);
    expect(v.ajustements[0]!.date).toBe(ajouterJours('2026-10-01', 33));
    expect(v.ajustements[9]!.date).toBe(ajouterJours('2026-10-01', 6));
  });
  it('prochainControle : premier lundi ≥ demain et ≥ dernier changement + 14', () => {
    // départ 2026-11-23 + 14 = 2026-12-07 ; demain = 2026-12-22 (mardi) → lundi 2026-12-28
    expect(vueProgres(entree(), AUJOURDHUI).prochainControle).toBe('2026-12-28');
    // changement le 2026-12-20 → +14 = 2027-01-03 (dimanche) → lundi 2027-01-04
    const v = vueProgres(entree({ ajustements: [adj('2026-12-20')] }), AUJOURDHUI);
    expect(v.prochainControle).toBe('2027-01-04');
  });
});
