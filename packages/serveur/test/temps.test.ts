import { describe, expect, it } from 'vitest';
import { dateLocale, heureLocale } from '../src/temps.ts';

const P = 'Europe/Paris';
describe('temps local', () => {
  it('passe au jour suivant après minuit local (hiver)', () => {
    const t = new Date('2026-12-02T23:30:00Z');
    expect(dateLocale(t, P)).toBe('2026-12-03');
    expect(heureLocale(t, P)).toBe('00:30');
  });
  it('passe au jour suivant après minuit local (été)', () => {
    const t = new Date('2026-07-01T22:30:00Z');
    expect(dateLocale(t, P)).toBe('2026-07-02');
    expect(heureLocale(t, P)).toBe('00:30');
  });
  it('passage à l\'heure d\'été', () => {
    expect(heureLocale(new Date('2026-03-29T01:30:00Z'), P)).toBe('03:30');
  });
});
