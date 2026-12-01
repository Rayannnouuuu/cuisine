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

/**
 * Lit une teneur Ciqual : virgule décimale, `traces` → 0, `< x` → x / 2.
 * Retourne `null` pour une valeur absente (`-`, vide) ou illisible.
 */
export function lireTeneur(s: string): number | null {
  const t = s.trim().toLowerCase();
  if (t === 'traces') return 0;
  const inf = t.startsWith('<');
  const num = /^\d+(?:\.\d+)?$/.test(t.slice(inf ? 1 : 0).trim().replace(',', '.'))
    ? Number(t.slice(inf ? 1 : 0).trim().replace(',', '.'))
    : null;
  if (num === null) return null;
  return inf ? num / 2 : num;
}
