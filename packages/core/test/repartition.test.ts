import { describe, expect, it } from 'vitest';
import { AJUSTEMENTS_VIDES } from '../src/types.ts';
import { REPARTITION_DEFAUT, ciblesRepas, validerRepartition } from '../src/repartition.ts';

const R = REPARTITION_DEFAUT;

describe('ciblesRepas', () => {
  it('cas par défaut', () => {
    expect(ciblesRepas(2760, R, AJUSTEMENTS_VIDES)).toEqual({ cibleJourKcal: 2760, cibles: { petit_dejeuner: 690, dejeuner: 966, collation: 276, diner: 828 }, ecartKcal: 0, modifie: false });
  });
  it('repas désactivé : plafond 45 %', () => {
    const saut = ciblesRepas(2760, R, { desactives: ['petit_dejeuner'], mangeAilleurs: {}, passes: {} });
    expect(saut.cibles).toEqual({ dejeuner: 1242, collation: 380, diner: 1139 });
    expect(Math.abs(saut.ecartKcal)).toBeLessThan(1);
    expect(saut.modifie).toBe(true);
  });
  it('collation plafonnée à 1,5 fois sa part', () => {
    const r = ciblesRepas(2760, R, { desactives: ['petit_dejeuner'], mangeAilleurs: { dejeuner: 300 }, passes: {} });
    expect(r.cibles.collation).toBeLessThanOrEqual(414);
    expect(r.cibles.diner).toBeLessThanOrEqual(1242);
    const somme = (r.cibles.collation ?? 0) + (r.cibles.diner ?? 0) + 300;
    expect(Math.abs(somme - 2760) <= 1 || r.ecartKcal !== 0).toBe(true);
  });
  it('mangé ailleurs 900', () => {
    const r = ciblesRepas(2760, R, { desactives: [], mangeAilleurs: { dejeuner: 900 }, passes: { petit_dejeuner: 690 } });
    expect(r.cibles).toEqual({ collation: 293, diner: 878 });
  });
  it('mangé ailleurs 1500 : plancher 70 %', () => {
    const r = ciblesRepas(2760, R, { desactives: [], mangeAilleurs: { dejeuner: 1500 }, passes: { petit_dejeuner: 690 } });
    expect(r.cibles).toEqual({ collation: 193, diner: 580 });
    expect(r.ecartKcal).toBeCloseTo(202.8, 1);
  });
  it('mangé ailleurs inconnu : compte la base', () => {
    const r = ciblesRepas(2760, R, { desactives: [], mangeAilleurs: { dejeuner: null }, passes: {} });
    expect(r.cibles).toEqual({ petit_dejeuner: 690, collation: 276, diner: 828 });
  });
  it('collation : 120 kcal minimum quand elle est active (§5.4, M8)', () => {
    const ailleurs = ciblesRepas(1400, R, { desactives: [], mangeAilleurs: { dejeuner: 900 }, passes: {} });
    expect(ailleurs.cibles).toEqual({ petit_dejeuner: 245, collation: 120, diner: 294 });
    const petite = ciblesRepas(1000, { petit_dejeuner: 25, dejeuner: 40, collation: 5, diner: 30 }, AJUSTEMENTS_VIDES);
    expect(petite.cibles).toEqual({ petit_dejeuner: 232, dejeuner: 371, collation: 120, diner: 278 });
    expect(petite.ecartKcal).toBe(0);
    const sansCollation = ciblesRepas(1400, R, { desactives: ['collation'], mangeAilleurs: { dejeuner: 900 }, passes: {} });
    expect(sansCollation.cibles.collation).toBeUndefined();
  });
  it('le plafond de la collation ne passe jamais sous son plancher', () => {
    // base de la collation 50 kcal : plafond 1,5 × 50 = 75 < plancher 120 ; le reste du jour lui donne ≈ 143 kcal
    const r = ciblesRepas(
      1000, { petit_dejeuner: 25, dejeuner: 40, collation: 5, diner: 30 },
      { desactives: ['petit_dejeuner', 'dejeuner'], mangeAilleurs: {}, passes: {} },
    );
    expect(r.cibles.collation).toBeGreaterThanOrEqual(120);
  });
  it('aucun créneau', () => {
    const rien = ciblesRepas(2760, { petit_dejeuner: 0, dejeuner: 0, collation: 0, diner: 0 }, AJUSTEMENTS_VIDES);
    expect(rien.cibles).toEqual({});
    expect(rien.ecartKcal).toBe(-2760);
  });
});

describe('validerRepartition', () => {
  it('rejette une part > 45', () => {
    expect(validerRepartition({ petit_dejeuner: 0, dejeuner: 50, collation: 10, diner: 40 }).ok).toBe(false);
  });
  it('rejette une somme ≠ 100', () => {
    expect(validerRepartition({ petit_dejeuner: 25, dejeuner: 35, collation: 10, diner: 20 }).ok).toBe(false);
  });
  it('rejette négatif et non fini', () => {
    expect(validerRepartition({ petit_dejeuner: -5, dejeuner: 45, collation: 20, diner: 40 }).ok).toBe(false);
    expect(validerRepartition({ petit_dejeuner: NaN, dejeuner: 35, collation: 10, diner: 30 }).ok).toBe(false);
  });
  it('accepte la répartition par défaut et un créneau à 0', () => {
    expect(validerRepartition(R).ok).toBe(true);
    expect(validerRepartition({ petit_dejeuner: 0, dejeuner: 45, collation: 10, diner: 45 }).ok).toBe(true);
  });
});
