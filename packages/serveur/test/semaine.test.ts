import { ajouterJours, creerRng, verifierHorizon } from '@cuisine/core';
import { describe, expect, it } from 'vitest';
import { PROFIL_A } from '../../../scripts/profils.ts';
import { assurerHorizon, contexte, horizonEtHistorique, optionsEdition } from '../src/cas-plan.ts';
import { fenetreCourses, listeDeCourses, marquerCoursesFaites } from '../src/cas-courses.ts';
import { fenetreChargement } from '../src/etat.ts';
import type { EtatUtilisateur } from '../src/etat.ts';
import { etatVide, referenceReelle } from './donnees.ts';

// Courses et budget à la semaine (§7 de la conception du plan 4) : ce que fait le serveur.

const J0 = '2026-12-07';
const ref = referenceReelle();
const plage = (du: string, n: number): string[] => Array.from({ length: n }, (_, i) => ajouterJours(du, i));
const dates = (e: EtatUtilisateur): string[] => e.jours.map((j) => j.date);
const approvisionner = (e: EtatUtilisateur, du: string, au: string): EtatUtilisateur => ({
  ...e, jours: e.jours.map((j) => (j.date >= du && j.date <= au ? { ...j, approvisionne: true } : j)),
});
const avecHorizon = (e: EtatUtilisateur, horizonJours: number): EtatUtilisateur => ({ ...e, reglages: { ...e.reglages, horizonJours } });
const verifier = (e: EtatUtilisateur, jour: string): string[] => {
  const { h, historique } = horizonEtHistorique(e, jour);
  return verifierHorizon(h, historique);
};
const depasse = (avertissements: readonly string[]): string[] => avertissements.filter((a) => a.startsWith('budget_semaine_depasse:'));

describe('contexte', () => {
  it('déduit les budgets des repas du budget de la semaine', () => {
    const etat = etatVide({ ...PROFIL_A, budgetSemaineEur: 70 });
    // 70 € ÷ 7 × 0,75 = 7,50 € par jour, répartition 25 / 35 / 10 / 30
    expect(contexte(etat, ref, creerRng(1)).profil.budgets).toEqual({ petit_dejeuner: 1.88, dejeuner: 2.63, collation: 0.75, diner: 2.25 });
    expect(etat.profil.budgets).toEqual(PROFIL_A.budgets);
  });

  it('sans budget de la semaine : les budgets enregistrés', () => {
    expect(contexte(etatVide(), ref, creerRng(1)).profil.budgets).toEqual(PROFIL_A.budgets);
  });
});

describe('fenetreCourses', () => {
  const stocke = assurerHorizon(etatVide(), ref, J0, creerRng(11)).etat;

  it('aucun jour stocké : d\'aujourd\'hui à 6 jours plus tard', () => {
    expect(fenetreCourses(etatVide(), J0)).toEqual({ du: J0, au: ajouterJours(J0, 6) });
  });

  it('du premier jour non approvisionné, à partir d\'aujourd\'hui, à 6 jours plus tard', () => {
    expect(fenetreCourses(stocke, J0)).toEqual({ du: J0, au: ajouterJours(J0, 6) });
    expect(fenetreCourses(approvisionner(stocke, J0, ajouterJours(J0, 3)), J0)).toEqual({ du: ajouterJours(J0, 4), au: ajouterJours(J0, 10) });
    // un jour approvisionné plus loin ne décale pas la fenêtre ; un jour passé approvisionné non plus
    expect(fenetreCourses(approvisionner(stocke, ajouterJours(J0, 1), ajouterJours(J0, 1)), J0)).toEqual({ du: J0, au: ajouterJours(J0, 6) });
    expect(fenetreCourses(approvisionner(stocke, J0, J0), ajouterJours(J0, 1))).toEqual({ du: ajouterJours(J0, 1), au: ajouterJours(J0, 7) });
  });

  it('commence au plus tard 7 jours après aujourd\'hui (horizon stocké borné, voir fenetreChargement)', () => {
    const deux = assurerHorizon(approvisionner(stocke, J0, ajouterJours(J0, 6)), ref, J0, creerRng(12)).etat;
    const tout = approvisionner(deux, J0, ajouterJours(J0, 13));
    expect(fenetreCourses(tout, J0)).toEqual({ du: ajouterJours(J0, 7), au: ajouterJours(J0, 13) });
    expect(assurerHorizon(tout, ref, J0, creerRng(13)).etat).toBe(tout);
  });

  it('fenetreChargement couvre tout jour que assurer peut stocker (aujourd\'hui + 15)', () => {
    expect(fenetreChargement(J0)).toEqual({ du: ajouterJours(J0, -14), au: ajouterJours(J0, 15) });
  });
});

describe('assurerHorizon et la semaine de courses', () => {
  it('planifie jusqu\'à la fin de la fenêtre de courses, quel que soit horizonJours', () => {
    const un = assurerHorizon(avecHorizon(etatVide(), 4), ref, J0, creerRng(1)).etat;
    expect(dates(un)).toEqual(plage(J0, 7));
    expect(verifier(un, J0)).toEqual([]);

    const appro = approvisionner(un, J0, ajouterJours(J0, 6));
    const deux = assurerHorizon(appro, ref, J0, creerRng(2)).etat;
    expect(dates(deux)).toEqual(plage(J0, 14));
    for (const j of appro.jours) expect(deux.jours.find((x) => x.date === j.date)?.plan).toBe(j.plan);
    expect(verifier(deux, J0)).toEqual([]);
  });

  it('après courses faites, la semaine suivante est planifiée d\'un bloc (contrôle du budget de la semaine)', () => {
    const e = etatVide({ ...PROFIL_A, budgetSemaineEur: 10 });
    const un = assurerHorizon(e, ref, J0, creerRng(1), () => creerRng(1));
    expect(depasse(un.avertissements)).toHaveLength(1);
    const liste = listeDeCourses(un.etat, ref, J0);
    expect([liste.liste.du, liste.liste.au]).toEqual([J0, ajouterJours(J0, 6)]);
    const faites = marquerCoursesFaites(liste.etat, ref, J0).etat;

    const deux = assurerHorizon(faites, ref, J0, creerRng(2), () => creerRng(2));
    expect(dates(deux.etat)).toEqual(plage(J0, 14));
    const [avertissement] = depasse(deux.avertissements);
    expect(avertissement).toMatch(/^budget_semaine_depasse:\d+\.\d{2}$/);
    // le total contrôlé est celui de la liste de la semaine suivante (jours approvisionnés exclus)
    const suivante = listeDeCourses(deux.etat, ref, J0).liste;
    expect([suivante.du, suivante.au]).toEqual([ajouterJours(J0, 7), ajouterJours(J0, 13)]);
    expect(avertissement).toBe(`budget_semaine_depasse:${suivante.totalEur.toFixed(2)}`);
  });

  it('chaque essai repart d\'un générateur neuf de la fabrique : même graine, même plan', () => {
    const e = etatVide({ ...PROFIL_A, budgetSemaineEur: 10 });
    let appels = 0;
    const fabrique = () => { appels++; return creerRng(7); };
    const a = assurerHorizon(e, ref, J0, creerRng(100), fabrique);
    expect(appels).toBeGreaterThanOrEqual(2); // premier passage, puis au moins une replanification
    const b = assurerHorizon(e, ref, J0, creerRng(200), () => creerRng(7));
    expect(b).toEqual(a);
  });

  it('courses la veille du jour des courses : la fenêtre suivante est entièrement planifiée', () => {
    const un = assurerHorizon(etatVide(), ref, J0, creerRng(3)).etat;
    const veille = ajouterJours(J0, 6);
    const appro = approvisionner(un, J0, veille);
    const deux = assurerHorizon(appro, ref, veille, creerRng(4)).etat;
    const f = fenetreCourses(deux, veille);
    expect(f).toEqual({ du: ajouterJours(J0, 7), au: ajouterJours(J0, 13) });
    for (const d of plage(f.du, 7)) expect(deux.jours.find((j) => j.date === d)?.plan.repas.length, d).toBeGreaterThan(0);
    const { liste } = listeDeCourses(deux, ref, veille);
    expect([liste.du, liste.au]).toEqual([f.du, f.au]);
    expect(verifier(deux, veille)).toEqual([]);
  });
});

describe('optionsEdition', () => {
  it('porte la semaine de courses ouverte (panier de la semaine des éditions)', () => {
    const etat = approvisionner(assurerHorizon(etatVide(), ref, J0, creerRng(5)).etat, J0, ajouterJours(J0, 1));
    expect(optionsEdition(etat, J0).semaine).toEqual({ du: ajouterJours(J0, 2), au: ajouterJours(J0, 8) });
    expect(optionsEdition(etat, J0).semaine).toEqual(fenetreCourses(etat, J0));
  });
});
