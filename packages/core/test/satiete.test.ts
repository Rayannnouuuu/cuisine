import { describe, expect, it } from 'vitest';
import { evaluerRecette } from '../src/nutrition.ts';
import { niveauSatiete, objectifsAtteints, objectifsJour, scoreSatiete } from '../src/satiete.ts';
import type { Nutriments, RepasPlanifie } from '../src/types.ts';
import { bowlPoulet, ING, patesBeurre, ZERO } from './fixtures.ts';

function repas(nutriments: Nutriments): RepasPlanifie {
  return {
    date: '2026-01-05', creneau: 'dejeuner', recetteId: 'x', facteur: 1, nutriments,
    coutEur: 0, poidsG: 0, legumesG: 0, satiete: 0, origine: 'cuisine', statut: 'prevu',
  } as RepasPlanifie;
}

describe('satiété', () => {
  const bp = evaluerRecette(bowlPoulet, ING, 1);
  const pb = evaluerRecette(patesBeurre, ING, 1);

  it('score élevé pour le bowl, faible pour les pâtes au beurre', () => {
    expect(scoreSatiete(bp.nutriments, bp.poidsG)).toBeGreaterThanOrEqual(80);
    expect(scoreSatiete(pb.nutriments, pb.poidsG)).toBeLessThanOrEqual(40);
  });
  it('0 si kcal ou poids nul, borné à [0, 100]', () => {
    expect(scoreSatiete({ ...ZERO }, 0)).toBe(0);
    expect(scoreSatiete(bp.nutriments, 0)).toBe(0);
    const s = scoreSatiete({ ...ZERO, kcal: 100, proteines: 50, fibres: 50 }, 1000);
    expect(s).toBeLessThanOrEqual(100);
    expect(Number.isInteger(s)).toBe(true);
  });
  it('niveaux', () => {
    expect(niveauSatiete(83)).toBe(3);
    expect(niveauSatiete(70)).toBe(3);
    expect(niveauSatiete(50)).toBe(2);
    expect(niveauSatiete(45)).toBe(2);
    expect(niveauSatiete(30)).toBe(1);
  });
  it('objectifs par créneau', () => {
    expect(objectifsAtteints('dejeuner', bp.nutriments, 200)).toBe(true);
    expect(objectifsAtteints('dejeuner', bp.nutriments, 100)).toBe(false);
    expect(objectifsAtteints('collation', { ...ZERO, proteines: 9, fibres: 1 }, 0)).toBe(true);
    expect(objectifsAtteints('collation', { ...ZERO, proteines: 3, fibres: 2 }, 0)).toBe(false);
    expect(objectifsAtteints('petit_dejeuner', { ...ZERO, proteines: 15, fibres: 5 }, 0)).toBe(true);
    expect(objectifsAtteints('petit_dejeuner', { ...ZERO, proteines: 20, fibres: 2 }, 0)).toBe(false);
  });
  it('objectifs du jour (96 g de protéines, soit 1,2 g × 80 kg ; 30 g de fibres)', () => {
    const ok = [repas({ ...ZERO, proteines: 50, fibres: 15 }), repas({ ...ZERO, proteines: 46, fibres: 15 })];
    expect(objectifsJour(ok, 96)).toEqual({ proteines: true, fibres: true });
    const ko = [repas({ ...ZERO, proteines: 50, fibres: 15 }), repas({ ...ZERO, proteines: 45.9, fibres: 14.9 })];
    expect(objectifsJour(ko, 96)).toEqual({ proteines: false, fibres: false });
  });
  it('objectifs du jour : le seuil de protéines est donné en grammes (100 g : vrai à 100 g, faux à 99 g)', () => {
    const cent = [repas({ ...ZERO, proteines: 60, fibres: 15 }), repas({ ...ZERO, proteines: 40, fibres: 15 })];
    expect(objectifsJour(cent, 100)).toEqual({ proteines: true, fibres: true });
    const court = [repas({ ...ZERO, proteines: 60, fibres: 15 }), repas({ ...ZERO, proteines: 39, fibres: 15 })];
    expect(objectifsJour(court, 100)).toEqual({ proteines: false, fibres: true });
  });
});
