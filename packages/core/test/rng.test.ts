import { describe, expect, it } from 'vitest';
import { creerRng } from '../src/rng.ts';

describe('creerRng', () => {
  it('est déterministe et reste dans [0, 1)', () => {
    const a = creerRng(42), b = creerRng(42);
    const sa = [a(), a(), a()], sb = [b(), b(), b()];
    expect(sa).toEqual(sb);
    sa.forEach(x => { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); });
  });
  it('varie selon la graine', () => {
    expect(creerRng(43)()).not.toBe(creerRng(42)());
  });
});
