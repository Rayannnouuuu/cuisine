import { ajouterJours } from './dates.ts';
import type { Ingredient, ModeleGout, Preferences, Recette, Retour } from './types.ts';

const POIDS: Record<'like' | 'dislike', { recette: number; ingredient: number; etiquette: number }> = {
  like: { recette: 3, ingredient: 1, etiquette: 0.5 },
  dislike: { recette: -3, ingredient: -1, etiquette: -0.5 },
};

const borner = (v: number, max: number): number => Math.max(-max, Math.min(max, v));
const ajouter = (m: Record<string, number>, cle: string, delta: number, max: number): void => {
  m[cle] = borner((m[cle] ?? 0) + delta, max);
};
const moyenne = (xs: number[]): number => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);

/** Clés de la map `etiquette` pour une recette : `cuisine:<cuisine>` puis chaque étiquette. */
function clesEtiquettes(r: Recette): string[] {
  return [`cuisine:${r.cuisine}`, ...r.etiquettes];
}

export function construireModeleGout(
  retours: readonly Retour[],
  recettes: ReadonlyMap<string, Recette>,
  ings: ReadonlyMap<string, Ingredient>,
): ModeleGout {
  const g: ModeleGout = { recette: {}, ingredient: {}, etiquette: {}, favoris: [], exclues: [], ecarteesJusquAu: {} };
  const tries = retours
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : a.i - b.i))
    .map((x) => x.r);

  for (const { recetteId: id, date, type } of tries) {
    switch (type) {
      case 'like':
      case 'dislike': {
        const w = POIDS[type];
        ajouter(g.recette, id, w.recette, 10);
        const rec = recettes.get(id);
        if (rec) {
          for (const ligne of rec.lignes) {
            const ing = ings.get(ligne.ingredientId);
            if (ing && !ing.placard) ajouter(g.ingredient, ing.id, w.ingredient, 5);
          }
          for (const cle of clesEtiquettes(rec)) ajouter(g.etiquette, cle, w.etiquette, 5);
        }
        break;
      }
      case 'autre_chose': {
        ajouter(g.recette, id, -0.5, 10);
        const jusqu = ajouterJours(date, 3);
        const actuel = g.ecarteesJusquAu[id];
        if (actuel === undefined || jusqu > actuel) g.ecarteesJusquAu[id] = jusqu;
        break;
      }
      case 'favori':
        if (!g.favoris.includes(id)) g.favoris.push(id);
        break;
      case 'retrait_favori':
        g.favoris = g.favoris.filter((f) => f !== id);
        break;
      case 'exclusion':
        if (!g.exclues.includes(id)) g.exclues.push(id);
        break;
      case 'retrait_exclusion':
        g.exclues = g.exclues.filter((x) => x !== id);
        break;
      default: {
        // Type inconnu (donnée corrompue, énumération qui dérive) : ignoré, jamais une exclusion (M4).
        const _inconnu: never = type;
        void _inconnu;
      }
    }
  }
  return g;
}

/**
 * Score de goût dans [-1, 1]. La moyenne des ingrédients porte sur les
 * ingrédients distincts non « placard » (un id absent de `ings` compte comme non placard).
 */
export function scoreGout(
  r: Recette, g: ModeleGout, p: Preferences, ings: ReadonlyMap<string, Ingredient>,
): number {
  const ids = [...new Set(r.lignes.map((l) => l.ingredientId))];
  const nonPlacard = ids.filter((i) => !ings.get(i)?.placard);
  let brut = g.recette[r.id] ?? 0;
  brut += moyenne(nonPlacard.map((i) => g.ingredient[i] ?? 0));
  brut += moyenne(clesEtiquettes(r).map((k) => g.etiquette[k] ?? 0));
  if (p.cuisinesPreferees.includes(r.cuisine)) brut += 1;
  if (ids.some((i) => p.ingredientsAimes.includes(i))) brut += 1;
  if (g.favoris.includes(r.id)) brut += 2;
  return Math.tanh(brut / 5);
}
