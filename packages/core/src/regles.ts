import { estWeekend, jourSemaine } from './dates.ts';
import type { Creneau, Ingredient, ModeleGout, Preferences, Recette, Regime } from './types.ts';

const VEGETARIEN = ['viande', 'poisson', 'fruits_de_mer'];

export const FAMILLES_PAR_REGIME: Record<Regime, string[]> = {
  aucun: [],
  vegetarien: VEGETARIEN,
  vegan: [...VEGETARIEN, 'oeuf', 'laitier', 'miel'],
  pescetarien: ['viande'],
  sans_porc: ['porc'],
};

export function famillesExclues(p: Preferences): Set<string> {
  return new Set([...FAMILLES_PAR_REGIME[p.regime], ...p.famillesExclues]);
}

export function estAutorisee(
  r: Recette, c: Creneau, date: string, p: Preferences,
  ings: ReadonlyMap<string, Ingredient>, gout: ModeleGout,
): { ok: boolean; raisons: string[] } {
  const raisons: string[] = [];
  const ajouter = (code: string): void => {
    if (!raisons.includes(code)) raisons.push(code);
  };

  if (!r.creneaux.includes(c)) ajouter('creneau');

  const familles = famillesExclues(p);
  for (const ligne of r.lignes) {
    const ing = ings.get(ligne.ingredientId);
    // Ingrédient inconnu : la validation des données est faite ailleurs (Task 13).
    if (ing) {
      for (const f of ing.familles) if (familles.has(f)) ajouter(`famille:${f}`);
    }
    if (p.ingredientsExclus.includes(ligne.ingredientId)) ajouter(`ingredient:${ligne.ingredientId}`);
  }

  for (const m of r.materiel) if (!p.materiel.includes(m)) ajouter(`materiel:${m}`);

  const tempsMax = p.tempsMaxMin[estWeekend(date) ? 'weekend' : 'semaine'][c];
  if (r.tempsPreparationMin + r.tempsCuissonMin > tempsMax) ajouter('temps');

  if (c === 'dejeuner' && p.joursDejeunerEmporte.includes(jourSemaine(date)) && !r.transportable) ajouter('transportable');

  if (gout.exclues.includes(r.id)) ajouter('exclue');

  return { ok: raisons.length === 0, raisons };
}
