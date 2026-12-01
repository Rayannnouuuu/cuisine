import { describe, expect, it } from 'vitest';
import { ajouterJours, ecartJours, estWeekend, jourSemaine } from '../src/dates.ts';

describe('dates', () => {
  it('ajoute des jours en passant les frontières', () => {
    expect(ajouterJours('2026-12-30', 3)).toBe('2027-01-02');
    expect(ajouterJours('2026-03-28', 1)).toBe('2026-03-29');
  });
  it('donne le jour de semaine (0 = dimanche)', () => {
    expect(jourSemaine('2026-12-01')).toBe(2);
  });
  it('détecte le week-end', () => {
    expect(estWeekend('2026-12-05')).toBe(true);
    expect(estWeekend('2026-12-06')).toBe(true);
    expect(estWeekend('2026-12-07')).toBe(false);
  });
  it("calcule l'écart en jours", () => {
    expect(ecartJours('2026-12-01', '2026-12-08')).toBe(7);
    expect(ecartJours('2026-12-08', '2026-12-01')).toBe(-7);
  });
});
