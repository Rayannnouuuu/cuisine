import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chargerIngredients, lireTeneur } from '../src/donnees.ts';
import type { ExtraitCiqual } from '../src/donnees.ts';
import type { Accompagnement, IngredientSource } from '../src/types.ts';
import { validerAccompagnement } from '../src/validation.ts';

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

describe('data/accompagnements.json', () => {
  const racine = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data');
  const lire = <T>(f: string): T => JSON.parse(readFileSync(join(racine, f), 'utf8')) as T;
  const accompagnements = lire<Accompagnement[]>('accompagnements.json');
  const ings = chargerIngredients(lire<IngredientSource[]>('ingredients.json'), lire<ExtraitCiqual>('ciqual-extrait.json'));

  it('10 entrées aux identifiants uniques', () => {
    expect(accompagnements).toHaveLength(10);
    expect(new Set(accompagnements.map((a) => a.id)).size).toBe(10);
  });
  it('chacune est valide avec les vrais ingrédients', () => {
    for (const a of accompagnements) expect(validerAccompagnement(a, ings), a.id).toEqual([]);
  });
});
