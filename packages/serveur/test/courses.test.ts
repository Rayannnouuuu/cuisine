import { ajouterJours, creerRng } from '@cuisine/core';
import { describe, expect, it } from 'vitest';
import { assurerHorizon } from '../src/cas-plan.ts';
import { listeDeCourses, marquerCoursesFaites } from '../src/cas-courses.ts';
import { ErreurMetier } from '../src/etat.ts';
import type { EtatUtilisateur } from '../src/etat.ts';
import { etatVide, referenceReelle } from './donnees.ts';

const J0 = '2026-12-07';
const ref = referenceReelle();
const assure = (jours = 4): EtatUtilisateur => {
  const e = etatVide();
  return assurerHorizon({ ...e, reglages: { ...e.reglages, horizonJours: jours } }, ref, J0, creerRng(11)).etat;
};
const code = (f: () => unknown): string | undefined => {
  try { f(); } catch (e) { return e instanceof ErreurMetier ? e.code : 'autre'; }
  return undefined;
};

describe('listeDeCourses', () => {
  it('plage par défaut : semaine de courses, du premier jour non approvisionné à 6 jours plus tard', () => {
    const e0 = assure();
    const etat = { ...e0, jours: e0.jours.map((j, i) => (i === 0 ? { ...j, approvisionne: true } : j)) };
    const { etat: e, liste } = listeDeCourses(etat, ref, J0);
    expect(liste.du).toBe(ajouterJours(J0, 1));
    expect(liste.au).toBe(ajouterJours(J0, 7));
    expect(e.listeOuverte).toEqual({ id: null, du: liste.du, au: liste.au });
    expect(liste.lignes.length).toBeGreaterThan(0);
  });

  it('sans jour : d\'aujourd\'hui à 6 jours plus tard', () => {
    const { liste } = listeDeCourses(etatVide(), ref, J0);
    expect([liste.du, liste.au]).toEqual([J0, ajouterJours(J0, 6)]);
    expect(liste.lignes).toEqual([]);
  });

  it('une seule borne donnée : l\'autre vient de la semaine de courses', () => {
    const etat = assure();
    expect(listeDeCourses(etat, ref, J0, ajouterJours(J0, 2)).liste.au).toBe(ajouterJours(J0, 6));
    expect(listeDeCourses(etat, ref, J0, undefined, ajouterJours(J0, 2)).liste.du).toBe(J0);
  });

  it('du > au refusé', () => {
    expect(code(() => listeDeCourses(assure(), ref, J0, '2026-12-09', '2026-12-08'))).toBe('requete_invalide');
  });
});

describe('marquerCoursesFaites', () => {
  it('critère 9 : les jours approvisionnés sortent de la liste', () => {
    const etat = assure(7);
    const lundi = J0;
    const jeudi = ajouterJours(J0, 3);
    const dim = ajouterJours(J0, 6);
    const avant = (du: string) => listeDeCourses(etat, ref, J0, du, dim).liste.lignes;
    expect(avant(jeudi), 'précondition : jeudi apporte des lignes').not.toEqual(avant(ajouterJours(J0, 4)));
    const ouvert = listeDeCourses(etat, ref, J0, lundi, jeudi).etat;
    const r = marquerCoursesFaites(ouvert, ref, J0);
    expect(r.etat.ingredientsAchetes.length).toBeGreaterThan(0);
    expect(r.etat.listeOuverte).toBeNull();
    expect(r.etat.listeFaite).toMatchObject({ du: lundi, au: jeudi });
    expect(r.etat.jours.filter((j) => j.approvisionne).map((j) => j.date)).toEqual([0, 1, 2, 3].map((n) => ajouterJours(J0, n)));
    const a = listeDeCourses(r.etat, ref, J0, jeudi, dim).liste;
    const b = listeDeCourses(r.etat, ref, J0, ajouterJours(J0, 4), dim).liste;
    expect(a.lignes).toEqual(b.lignes);
  });

  it('sans liste ouverte', () => {
    expect(code(() => marquerCoursesFaites(assure(), ref, J0))).toBe('liste_absente');
  });
});
