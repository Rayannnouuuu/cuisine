/**
 * Favoris et exclusions de l'utilisateur, pour la bibliothèque de recettes. Ils sont rejoués depuis la table
 * `retour` (RLS : seulement ses propres lignes), dans l'ordre où ils ont été donnés : le dernier favori / retrait du
 * favori l'emporte, et de même pour exclusion / retrait. Gardés sur le téléphone (IndexedDB) pour le hors-ligne et
 * mis à jour après chaque action réussie. Les actions passent par la fonction `cuisine` (action `retour`), qui
 * recalcule les jours à venir après une exclusion.
 */
import { get, set } from 'idb-keyval';
import { appelerCuisine } from './api.ts';
import type { ReponsePlan } from './api.ts';
import { sansReseau } from './reseau.ts';
import { supabase } from './supabase.ts';

export interface EtatRecettes { favoris: ReadonlySet<string>; exclues: ReadonlySet<string> }
export type RetourRecette = 'favori' | 'retrait_favori' | 'exclusion' | 'retrait_exclusion';

export const TYPES_ETAT_RECETTES: readonly RetourRecette[] = ['favori', 'retrait_favori', 'exclusion', 'retrait_exclusion'];
export const CLE_ETAT_RECETTES = 'cuisine-etat-recettes';
export const ETAT_RECETTES_VIDE: EtatRecettes = { favoris: new Set(), exclues: new Set() };

/** Forme gardée dans IndexedDB : des tableaux, plus simples à relire qu'un `Set`. */
interface EntreeCache { favoris: string[]; exclues: string[] }

/** Applique un retour à l'état (sans le modifier) ; un autre type de retour (like, autre_chose…) ne change rien. */
export function appliquerRetour(etat: EtatRecettes, recetteId: string, type: string): EtatRecettes {
  const favoris = new Set(etat.favoris);
  const exclues = new Set(etat.exclues);
  switch (type) {
    case 'favori': favoris.add(recetteId); break;
    case 'retrait_favori': favoris.delete(recetteId); break;
    case 'exclusion': exclues.add(recetteId); break;
    case 'retrait_exclusion': exclues.delete(recetteId); break;
    default: return etat;
  }
  return { favoris, exclues };
}

/** Rejoue des lignes de `retour` déjà triées par `cree_le` puis `id`. */
export function replier(lignes: readonly { recette_id: string; type: string }[]): EtatRecettes {
  return lignes.reduce((e, l) => appliquerRetour(e, l.recette_id, l.type), ETAT_RECETTES_VIDE);
}

const chaines = (x: unknown): x is string[] => Array.isArray(x) && x.every((v) => typeof v === 'string');

async function lireCache(): Promise<EtatRecettes | undefined> {
  try {
    const e = await get<unknown>(CLE_ETAT_RECETTES);
    const o = typeof e === 'object' && e !== null ? (e as Record<string, unknown>) : {};
    return chaines(o.favoris) && chaines(o.exclues) ? { favoris: new Set(o.favoris), exclues: new Set(o.exclues) } : undefined;
  } catch {
    return undefined; // IndexedDB indisponible : on se passe du cache
  }
}

async function ecrireCache(etat: EtatRecettes): Promise<void> {
  try {
    await set(CLE_ETAT_RECETTES, { favoris: [...etat.favoris], exclues: [...etat.exclues] } satisfies EntreeCache);
  } catch {
    // le cache est un confort : un échec d'écriture ne doit jamais empêcher d'afficher
  }
}

/**
 * L'état lu dans `retour`, puis gardé sur le téléphone. Sans réseau, ou si la lecture échoue : l'état gardé, sinon
 * un état vide. Ne lève jamais d'erreur.
 */
export async function chargerEtatRecettes(): Promise<EtatRecettes> {
  if (sansReseau()) return (await lireCache()) ?? ETAT_RECETTES_VIDE;
  try {
    const { data, error } = await supabase
      .from('retour').select('recette_id,type').in('type', [...TYPES_ETAT_RECETTES]).order('cree_le').order('id');
    if (error || !Array.isArray(data)) throw new Error(error?.message ?? 'retours illisibles');
    const etat = replier(data as { recette_id: string; type: string }[]);
    await ecrireCache(etat);
    return etat;
  } catch {
    return (await lireCache()) ?? ETAT_RECETTES_VIDE;
  }
}

/**
 * Envoie un favori, un retrait du favori, une exclusion ou un retrait d'exclusion (action `retour`) et rend le plan
 * du serveur (une exclusion recalcule les jours à venir). L'état gardé n'est mis à jour qu'après la réussite ; une
 * erreur (`ErreurApi`) remonte telle quelle.
 */
export async function envoyerRetourRecette(recetteId: string, type: RetourRecette): Promise<ReponsePlan> {
  const plan = await appelerCuisine<ReponsePlan>({ action: 'retour', recetteId, type });
  await ecrireCache(appliquerRetour((await lireCache()) ?? ETAT_RECETTES_VIDE, recetteId, type));
  return plan;
}
