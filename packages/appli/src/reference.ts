/**
 * Données de référence (ingrédients, recettes, accompagnements) : lues par `rpc('charger_reference')`, gardées dans
 * IndexedDB pendant 24 h, et reprises du cache, même périmé, quand le réseau manque. Les écrans (jour, fiche recette,
 * courses) en ont besoin pour afficher les noms et les quantités ; le plan n'en porte que les identifiants.
 */
import type { Accompagnement, Ingredient, Recette } from '@cuisine/core';
import { get, set } from 'idb-keyval';
import { sansReseau } from './reseau.ts';
import { supabase } from './supabase.ts';

/** À changer quand la forme des données de référence change : un cache d'une autre version n'est plus servi à neuf. */
export const VERSION_REFERENCE = 1;
export const DUREE_CACHE_MS = 24 * 3600 * 1000;
const CLE_CACHE = 'reference';

export interface ReferenceBrute { ingredients: Ingredient[]; recettes: Recette[]; accompagnements: Accompagnement[] }
export interface ReferenceChargee {
  ingredients: Map<string, Ingredient>;
  recettes: Map<string, Recette>;
  accompagnements: Map<string, Accompagnement>;
}
interface EntreeCache { version: number; le: number; donnees: ReferenceBrute }

const parId = <T extends { id: string }>(l: T[]): Map<string, T> => new Map(l.map((x) => [x.id, x]));
const enMaps = (b: ReferenceBrute): ReferenceChargee => ({
  ingredients: parId(b.ingredients), recettes: parId(b.recettes), accompagnements: parId(b.accompagnements),
});

const estBrute = (x: unknown): x is ReferenceBrute => {
  const o = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
  return Array.isArray(o.ingredients) && Array.isArray(o.recettes) && Array.isArray(o.accompagnements);
};

async function lireCache(): Promise<EntreeCache | undefined> {
  try {
    const e = await get<EntreeCache>(CLE_CACHE);
    return e && typeof e.le === 'number' && estBrute(e.donnees) ? e : undefined;
  } catch {
    return undefined; // IndexedDB indisponible (navigation privée, stockage vidé) : on se passe du cache
  }
}

async function ecrireCache(donnees: ReferenceBrute): Promise<void> {
  try {
    await set(CLE_CACHE, { version: VERSION_REFERENCE, le: Date.now(), donnees } satisfies EntreeCache);
  } catch {
    // le cache est un confort : un échec d'écriture ne doit jamais empêcher d'afficher
  }
}

/**
 * Cache de moins de 24 h et de la bonne version : servi tel quel. Sinon `charger_reference`, mis en cache ; si le
 * réseau échoue, le cache, quel que soit son âge. Le téléphone se sait hors ligne : le cache, quel que soit son âge,
 * sans attendre la requête (avec un jeton expiré, elle attendrait ~25 s les réessais de rafraîchissement de la session).
 * Lève une erreur seulement sans réseau et sans cache.
 */
export async function chargerReference(): Promise<ReferenceChargee> {
  const cache = await lireCache();
  if (cache && cache.version === VERSION_REFERENCE && Date.now() - cache.le < DUREE_CACHE_MS) return enMaps(cache.donnees);
  if (cache && sansReseau()) return enMaps(cache.donnees);
  try {
    const { data, error } = await supabase.rpc('charger_reference');
    if (error || !estBrute(data)) throw new Error(error?.message ?? 'référence illisible');
    await ecrireCache(data);
    return enMaps(data);
  } catch (e) {
    if (cache) return enMaps(cache.donnees);
    throw e;
  }
}
