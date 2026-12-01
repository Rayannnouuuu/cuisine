import type { Ingredient, IngredientSource, Nutriments } from './types.ts';

export type ExtraitCiqual = Record<string, { nom: string; pour100g: Nutriments }>;

/** Fusionne les ingrédients sources et les nutriments Ciqual. Ne mute aucune entrée. */
export function chargerIngredients(
  sources: readonly IngredientSource[],
  extrait: ExtraitCiqual,
): Map<string, Ingredient> {
  const out = new Map<string, Ingredient>();
  for (const s of sources) {
    if (out.has(s.id)) throw new Error(`ingrédient en double : ${s.id}`);
    const c = Object.hasOwn(extrait, s.ciqualCode) ? extrait[s.ciqualCode] : undefined;
    if (!c) throw new Error(`ingrédient ${s.id} : code Ciqual ${s.ciqualCode} absent de l'extrait`);
    out.set(s.id, { ...s, familles: [...s.familles], pour100g: { ...c.pour100g } });
  }
  return out;
}
