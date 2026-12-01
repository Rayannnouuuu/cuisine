import { describe, expect, it } from 'vitest';
import { creerRng } from '../src/rng.ts';

describe('creerRng', () => {
  it('est déterministe et reste dans [0, 1)', () => {
    const a = creerRng(42), b = creerRng(42);
    const sa = [a(), a(), a()], sb = [b(), b(), b()];
    expect(sa).toEqual(sb);
    sa.forEach(x => { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); });
  });
  it('valeurs figées de mulberry32 (graine 42) : un plan enregistré se rejoue à l’identique', () => {
    const r = creerRng(42);
    expect(r()).toBe(0.6011037519201636);
    expect(r()).toBe(0.44829055899754167);
  });
  it('varie selon la graine', () => {
    expect(creerRng(43)()).not.toBe(creerRng(42)());
  });
});
