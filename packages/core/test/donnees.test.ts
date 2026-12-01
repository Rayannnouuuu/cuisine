import { describe, expect, it } from 'vitest';
import { lireTeneur } from '../src/donnees.ts';

describe('lireTeneur', () => {
  it('convertit la virgule décimale', () => {
    expect(lireTeneur(' 12,5 ')).toBe(12.5);
    expect(lireTeneur('274')).toBe(274);
  });
  it('traces vaut 0', () => {
    expect(lireTeneur('traces')).toBe(0);
  });
  it('< x vaut x / 2', () => {
    expect(lireTeneur('< 0,5')).toBe(0.25);
    expect(lireTeneur('<20')).toBe(10);
  });
  it('valeur absente ou illisible : null', () => {
    expect(lireTeneur('-')).toBeNull();
    expect(lireTeneur('  ')).toBeNull();
    expect(lireTeneur('abc')).toBeNull();
  });
});
