import { describe, expect, it } from 'vitest';
import type { Profil } from '../src/types.ts';
import {
  besoinCalorique, FACTEURS_ACTIVITE, metabolismeBase, validerCibleManuelle, validerProfil,
} from '../src/calories.ts';

const PROFIL_TEST: Profil = {
  sexe: 'homme', age: 30, tailleCm: 180, poidsKg: 80, activite: 'moderee', objectif: 'maintien',
  repartition: { petit_dejeuner: 25, dejeuner: 35, collation: 10, diner: 30 },
  budgets: { petit_dejeuner: 5, dejeuner: 5, collation: 5, diner: 5 },
};

describe('calories', () => {
  it('facteurs d\'activité', () => {
    expect(FACTEURS_ACTIVITE).toEqual({ sedentaire: 1.2, legere: 1.375, moderee: 1.55, intense: 1.725, tres_intense: 1.9 });
  });
  it('métabolisme de base (Mifflin-St Jeor)', () => {
    expect(metabolismeBase(PROFIL_TEST)).toBe(1780);
    expect(metabolismeBase({ sexe: 'femme', age: 30, tailleCm: 165, poidsKg: 60 })).toBeCloseTo(1320.25, 2);
  });
  it('besoin calorique', () => {
    expect(besoinCalorique(PROFIL_TEST)).toEqual({ mb: 1780, depense: 2759, cible: 2760, source: 'calcul' });
    expect(besoinCalorique({ ...PROFIL_TEST, objectif: 'perte' }).cible).toBe(2350);
    expect(besoinCalorique({ ...PROFIL_TEST, objectif: 'prise' }).cible).toBe(3030);
  });
  it('plancher = MB et déficit borné', () => {
    expect(besoinCalorique({ ...PROFIL_TEST, activite: 'sedentaire', objectif: 'perte', deficitPct: 20 }).cible).toBe(1780);
    expect(besoinCalorique({ ...PROFIL_TEST, activite: 'sedentaire', objectif: 'perte', deficitPct: 35 }).cible).toBe(1780);
  });
  it('cible manuelle', () => {
    expect(besoinCalorique({ ...PROFIL_TEST, cibleManuelleKcal: 2504 })).toMatchObject({ cible: 2500, source: 'manuel' });
    expect(besoinCalorique({ ...PROFIL_TEST, cibleManuelleKcal: 1500 })).toMatchObject({ cible: 2760, source: 'calcul' });
    expect(validerCibleManuelle(1500, 1780).ok).toBe(false);
    expect(validerCibleManuelle(1780, 1780)).toEqual({ ok: true });
  });
  it('profil aberrant', () => {
    expect(validerProfil(PROFIL_TEST)).toEqual([]);
    expect(validerProfil({ ...PROFIL_TEST, age: 0, poidsKg: Number.NaN })).toEqual(['age', 'poidsKg']);
    expect(() => besoinCalorique({ ...PROFIL_TEST, tailleCm: 0 })).toThrow(/tailleCm/);
    expect(() => besoinCalorique({ ...PROFIL_TEST, tailleCm: 0 })).toThrow(RangeError);
  });
  it('l\'arrondi ne passe jamais sous le MB', () => {
    const femme: Profil = { ...PROFIL_TEST, sexe: 'femme', tailleCm: 165, poidsKg: 60, activite: 'sedentaire', objectif: 'perte', deficitPct: 20 };
    expect(besoinCalorique(femme).cible).toBe(1330);
    expect(besoinCalorique({ ...femme, cibleManuelleKcal: 1323 })).toMatchObject({ cible: 1330, source: 'manuel' });
  });
  it('énumérations invalides', () => {
    const p = { ...PROFIL_TEST, activite: 'extreme' } as unknown as Profil;
    expect(validerProfil(p)).toContain('activite');
    expect(() => besoinCalorique(p)).toThrow(/activite/);
  });
});
