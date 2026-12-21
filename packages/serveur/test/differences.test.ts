import { describe, expect, it } from 'vitest';
import { aEcrire, differences } from '../src/differences.ts';
import type { EtatUtilisateur, JourStocke } from '../src/etat.ts';
import { etatVide } from './donnees.ts';

const jour = (date: string, kcal = 2000): JourStocke => ({
  date, ajustements: { desactives: [], mangeAilleurs: {}, passes: {} }, approvisionne: false,
  plan: { date, cibles: { cibleJourKcal: kcal, cibles: {}, ecartKcal: 0, modifie: false }, repas: [], relachements: [], avertissements: [] },
});
const prep = (id: string) => ({ id, recetteId: 'r', dateCuisson: '2026-12-03', facteurs: [1, 1], dateLimite: '2026-12-06' });
const base = (): EtatUtilisateur => ({
  ...etatVide(), version: 3, jours: [jour('2026-12-03'), jour('2026-12-04')], preparations: [prep('a'), prep('b')],
});

describe('differences', () => {
  it('création : profil présent, version 0', () => {
    const e = differences(null, base());
    expect(e.versionAttendue).toBe(0);
    expect(e.profil).toBeDefined();
    expect(e.jours).toHaveLength(2);
  });
  it('un seul jour modifié donne un seul jour écrit', () => {
    const avant = base();
    const apres: EtatUtilisateur = { ...avant, jours: [jour('2026-12-03'), jour('2026-12-04', 1900)] };
    const e = differences(avant, apres);
    expect(e.versionAttendue).toBe(3);
    expect(e.jours.map((j) => j.date)).toEqual(['2026-12-04']);
    expect(e.profil).toBeUndefined();
    expect(e.liste).toBeUndefined();
  });
  it('une préparation retirée est supprimée', () => {
    const avant = base();
    const e = differences(avant, { ...avant, preparations: [prep('a')] });
    expect(e.preparationsSupprimees).toEqual(['b']);
    expect(e.preparations).toEqual([]);
  });
  it('les retours sont ajoutés', () => {
    const avant = { ...base(), retours: [{ recetteId: 'x', date: '2026-12-01', type: 'like' as const }] };
    const nouveau = { recetteId: 'y', date: '2026-12-03', type: 'dislike' as const };
    expect(differences(avant, { ...avant, retours: [...avant.retours, nouveau] }).retours).toEqual([nouveau]);
  });
  it('profil présent si les réglages changent', () => {
    const avant = base();
    const e = differences(avant, { ...avant, reglages: { ...avant.reglages, horizonJours: 5 } });
    expect(e.profil?.reglages.horizonJours).toBe(5);
  });
  it('liste : faite ou ouverte', () => {
    const avant = base();
    const faite = { id: 'l1', du: '2026-12-03', au: '2026-12-06', ingredientsAchetes: ['riz'] };
    expect(differences(avant, { ...avant, listeFaite: faite }).liste).toEqual({ ...faite, faite: true });
    const ouverte = { id: null, du: '2026-12-03', au: '2026-12-06' };
    expect(differences(avant, { ...avant, listeOuverte: ouverte }).liste).toEqual({ ...ouverte, faite: false, ingredientsAchetes: [] });
  });
  it('pesée ajoutée, modifiée ou supprimée → pesees / peseesSupprimees', () => {
    const avant: EtatUtilisateur = { ...base(), pesees: [{ date: '2026-12-01', poidsKg: 80 }, { date: '2026-12-02', poidsKg: 79.8 }] };
    const e = differences(avant, {
      ...avant, pesees: [{ date: '2026-12-02', poidsKg: 79.6 }, { date: '2026-12-03', poidsKg: 79.5 }],
    });
    expect(e.pesees).toEqual([{ date: '2026-12-02', poidsKg: 79.6 }, { date: '2026-12-03', poidsKg: 79.5 }]);
    expect(e.peseesSupprimees).toEqual(['2026-12-01']);
    expect(e.profil).toBeUndefined();
  });
  it('écart ajouté ou annulé → ecarts / ecartsSupprimes', () => {
    const avant: EtatUtilisateur = { ...base(), ecarts: [{ id: '2026-12-03:1', date: '2026-12-03', taille: 'petit' }] };
    const nouveau = { id: '2026-12-03:2', date: '2026-12-03', taille: 'gros' as const };
    expect(differences(avant, { ...avant, ecarts: [...avant.ecarts, nouveau] }).ecarts).toEqual([nouveau]);
    const annule = differences(avant, { ...avant, ecarts: [] });
    expect(annule.ecarts).toEqual([]);
    expect(annule.ecartsSupprimes).toEqual(['2026-12-03:1']);
  });
  it('fringale ajoutée ou modifiée → fringales', () => {
    const avant: EtatUtilisateur = { ...base(), fringales: [{ date: '2026-12-02', moments: ['soir'] }] };
    const e = differences(avant, {
      ...avant, fringales: [{ date: '2026-12-02', moments: [] }, { date: '2026-12-03', moments: ['matin', 'soir'] }],
    });
    expect(e.fringales).toEqual([{ date: '2026-12-02', moments: [] }, { date: '2026-12-03', moments: ['matin', 'soir'] }]);
  });
  it('ajustement ajouté → ajustementsCible : les nouveaux seulement (création : tous)', () => {
    const a1 = { date: '2026-11-23', ancienneKcal: 2760, nouvelleKcal: 2210, raison: 'depart' as const, penteKgSemaine: null, rythmeKgSemaine: 0.5 as const };
    const a2 = { date: '2026-12-07', ancienneKcal: 2210, nouvelleKcal: 2110, raison: 'lente' as const, penteKgSemaine: -0.1, rythmeKgSemaine: 0.5 as const };
    const avant: EtatUtilisateur = { ...base(), ajustementsCible: [a1] };
    expect(differences(avant, { ...avant, ajustementsCible: [a1, a2] }).ajustementsCible).toEqual([a2]);
    expect(differences(null, { ...avant, ajustementsCible: [a1, a2] }).ajustementsCible).toEqual([a1, a2]);
  });
  it('suivi inchangé : listes vides', () => {
    const avant: EtatUtilisateur = {
      ...base(), pesees: [{ date: '2026-12-01', poidsKg: 80 }], fringales: [{ date: '2026-12-02', moments: [] }],
      ecarts: [{ id: '2026-12-03:1', date: '2026-12-03', taille: 'petit' }],
    };
    const e = differences(avant, structuredClone(avant));
    expect([e.pesees, e.peseesSupprimees, e.fringales, e.ecarts, e.ecartsSupprimes, e.ajustementsCible]).toEqual([[], [], [], [], [], []]);
    expect(aEcrire(e)).toBe(false);
    expect(aEcrire(differences(avant, { ...avant, ecarts: [] }))).toBe(true);
    expect(aEcrire(differences(avant, { ...avant, pesees: [] }))).toBe(true);
  });
  it('deux états égaux à l\'ordre des clés près ne donnent aucune écriture', () => {
    const avant = base();
    const apres: EtatUtilisateur = JSON.parse(JSON.stringify(avant));
    apres.jours = apres.jours.map((j) => Object.fromEntries(Object.entries(j).reverse()) as unknown as JourStocke);
    apres.preparations = apres.preparations.map((p) => Object.fromEntries(Object.entries(p).reverse()) as typeof p);
    const e = differences(avant, apres);
    expect(e.jours).toEqual([]);
    expect(e.preparations).toEqual([]);
    expect(e.preparationsSupprimees).toEqual([]);
    expect(e.retours).toEqual([]);
    expect(e.profil).toBeUndefined();
    expect(e.liste).toBeUndefined();
  });
});
