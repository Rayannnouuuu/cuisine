import { describe, expect, it } from 'vitest';
import { construireModeleGout, scoreGout } from '../src/gout.ts';
import { GOUT_VIDE } from '../src/types.ts';
import type { Retour } from '../src/types.ts';
import { ING, PREFS_TEST, recettesFixture } from './fixtures.ts';

const recettes = new Map(recettesFixture().map((r) => [r.id, r]));
const A = recettes.get('plat-poulet-riz_complet-brocoli')!;
const PARTAGE = recettes.get('plat-poulet-pates-courgette')!;
const NEUTRE = recettes.get('plat-boeuf-pates-courgette')!;
const r = (type: Retour['type'], date = '2026-12-01', recetteId = A.id): Retour => ({ recetteId, date, type });

describe('construireModeleGout', () => {
  it('like : score recette, ingrédients non placard et partage', () => {
    const g = construireModeleGout([r('like')], recettes, ING);
    expect(g.recette[A.id]).toBe(3);
    expect(g.ingredient['poulet']).toBe(1);
    expect(g.ingredient['huile_olive']).toBeUndefined();
    expect(scoreGout(A, g, PREFS_TEST, ING)).toBeGreaterThan(scoreGout(NEUTRE, g, PREFS_TEST, ING));
    expect(scoreGout(PARTAGE, g, PREFS_TEST, ING)).toBeGreaterThan(0);
  });
  it('dislike donne un score négatif', () => {
    const g = construireModeleGout([r('dislike')], recettes, ING);
    expect(scoreGout(A, g, PREFS_TEST, ING)).toBeLessThan(0);
    expect(g.recette[A.id]).toBe(-3);
    expect(g.ingredient['poulet']).toBe(-1);
    expect(g.etiquette[`cuisine:${A.cuisine}`]).toBe(-0.5);
  });
  it('autre_chose écarte 3 jours et garde la dernière date', () => {
    expect(construireModeleGout([r('autre_chose')], recettes, ING).ecarteesJusquAu[A.id]).toBe('2026-12-04');
    const g = construireModeleGout([r('autre_chose', '2026-12-05'), r('autre_chose', '2026-12-01')], recettes, ING);
    expect(g.ecarteesJusquAu[A.id]).toBe('2026-12-08');
    expect(g.recette[A.id]).toBe(-1);
  });
  it('favori puis retrait laisse favoris vide', () => {
    expect(construireModeleGout([r('favori', '2026-12-01'), r('retrait_favori', '2026-12-02')], recettes, ING).favoris).toEqual([]);
    expect(construireModeleGout([r('retrait_favori', '2026-12-02'), r('favori', '2026-12-01')], recettes, ING).favoris).toEqual([]);
  });
  it('exclusion', () => {
    expect(construireModeleGout([r('exclusion')], recettes, ING).exclues).toContain(A.id);
  });
  it('retrait_exclusion retire la recette des exclues', () => {
    const exclue = construireModeleGout([r('exclusion', '2026-12-01'), r('retrait_exclusion', '2026-12-02')], recettes, ING);
    expect(exclue.exclues).toEqual([]);
    const reexclue = construireModeleGout(
      [r('exclusion', '2026-12-01'), r('retrait_exclusion', '2026-12-02'), r('exclusion', '2026-12-03')], recettes, ING,
    );
    expect(reexclue.exclues).toEqual([A.id]);
    expect(construireModeleGout([r('retrait_exclusion')], recettes, ING).exclues).toEqual([]);
  });
  it('type de retour inconnu : ignoré, jamais une exclusion (M4)', () => {
    const inconnu = { ...r('like'), type: 'exclure' } as unknown as Retour;
    expect(construireModeleGout([inconnu], recettes, ING)).toEqual(GOUT_VIDE);
  });
  it('bornes : 10 likes', () => {
    const g = construireModeleGout(Array.from({ length: 10 }, () => r('like')), recettes, ING);
    expect(g.recette[A.id]).toBe(10);
    expect(g.ingredient['poulet']).toBe(5);
    expect(g.etiquette[`cuisine:${A.cuisine}`]).toBe(5);
  });
  it('recette inconnue : favoris et score mis à jour, pas d ingrédients', () => {
    const g = construireModeleGout([r('like', '2026-12-01', 'inconnue'), r('favori', '2026-12-01', 'inconnue')], recettes, ING);
    expect(g.recette['inconnue']).toBe(3);
    expect(g.favoris).toEqual(['inconnue']);
    expect(g.ingredient).toEqual({});
  });
  it('ne mute pas les entrées ni GOUT_VIDE', () => {
    const rs = [r('like', '2026-12-02'), r('dislike', '2026-12-01')];
    const copie = structuredClone(rs);
    construireModeleGout(rs, recettes, ING);
    expect(rs).toEqual(copie);
    expect(GOUT_VIDE).toEqual({ recette: {}, ingredient: {}, etiquette: {}, favoris: [], exclues: [], ecarteesJusquAu: {} });
  });
  it('score toujours dans [-1, 1]', () => {
    const likes = Array.from({ length: 50 }, () => r('like'));
    const dislikes = Array.from({ length: 50 }, () => r('dislike'));
    for (const rs of [[], likes, dislikes, [...likes, r('favori')]]) {
      const g = construireModeleGout(rs, recettes, ING);
      for (const rec of recettes.values()) {
        const s = scoreGout(rec, g, { ...PREFS_TEST, ingredientsAimes: ['poulet'], cuisinesPreferees: [rec.cuisine] }, ING);
        expect(s).toBeGreaterThanOrEqual(-1);
        expect(s).toBeLessThanOrEqual(1);
      }
    }
  });
  it('un ingrédient placard ne dilue pas la moyenne des ingrédients', () => {
    const sansHuile = { ...A, id: 'sans-huile', lignes: A.lignes.filter((l) => l.ingredientId !== 'huile_olive') };
    expect(sansHuile.lignes.length).toBe(A.lignes.length - 1);
    const g = { ...GOUT_VIDE, ingredient: { poulet: 1, riz_complet: 1, brocoli: 1 } };
    expect(scoreGout(A, g, PREFS_TEST, ING)).toBeCloseTo(Math.tanh(1 / 5));
    expect(scoreGout(A, g, PREFS_TEST, ING)).toBeCloseTo(scoreGout(sansHuile, g, PREFS_TEST, ING));
  });
  it('bonus préférences et favori', () => {
    const base = scoreGout(A, GOUT_VIDE, PREFS_TEST, ING);
    expect(base).toBe(0);
    expect(scoreGout(A, GOUT_VIDE, { ...PREFS_TEST, cuisinesPreferees: [A.cuisine] }, ING)).toBeCloseTo(Math.tanh(0.2));
    expect(scoreGout(A, { ...GOUT_VIDE, favoris: [A.id] }, PREFS_TEST, ING)).toBeCloseTo(Math.tanh(0.4));
  });
});
