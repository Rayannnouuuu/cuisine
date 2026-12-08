/**
 * Ingrédients de la référence, pour la recherche des aliments refusés et aimés. Lus une fois par ouverture de l'appli
 * (table `ingredient`, lecture seule pour tout utilisateur connecté) ; seuls l'identifiant et le nom servent ici.
 */
import { supabase } from './supabase.ts';

export interface IngredientCourt { id: string; nom: string }

let cache: Promise<IngredientCourt[]> | undefined;

export function chargerIngredients(): Promise<IngredientCourt[]> {
  cache ??= (async () => {
    const { data, error } = await supabase.from('ingredient').select('id, nom:donnees->>nom');
    if (error) throw new Error(error.message);
    const lignes = (data ?? []) as unknown as { id: string; nom: string }[];
    return lignes.map((l) => ({ id: l.id, nom: l.nom })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  })().catch((e: unknown) => {
    cache = undefined; // un échec (hors ligne) ne reste pas en mémoire : la prochaine ouverture réessaie
    throw e;
  });
  return cache;
}
