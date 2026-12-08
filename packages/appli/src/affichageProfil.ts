/**
 * Ce que l'écran du jour tire du profil : les heures des repas (`reglages.heuresRepas`), les jours de déjeuner
 * emporté (`preferences.joursDejeunerEmporte`) et la répartition des kcal (`profil.repartition`). La réponse du serveur ne les porte pas : on les lit une fois dans la
 * table `profil` (RLS : seulement le sien), et on garde la dernière valeur dans IndexedDB pour l'ouverture hors ligne.
 * Toute erreur (réseau, IndexedDB, forme inattendue) donne `undefined` : l'écran retombe sur les valeurs par défaut.
 */
import { CRENEAUX } from '@cuisine/core';
import type { Creneau } from '@cuisine/core';
import { get, set } from 'idb-keyval';
import { supabase } from './supabase.ts';

export interface AffichageProfil {
  heuresRepas?: Record<Creneau, string>;
  joursDejeunerEmporte?: number[];
  /** Part de la cible du jour pour chaque repas, en % (`profil.repartition`). */
  repartition?: Record<Creneau, number>;
}

const CLE_CACHE = 'affichage-profil';
const estHeure = (x: unknown): x is string => typeof x === 'string' && /^\d{1,2}:\d{2}$/.test(x);

/** Ne garde que ce qui a la bonne forme ; le reste retombe sur les valeurs par défaut. */
export function nettoyer(x: unknown): AffichageProfil {
  const o = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
  const resultat: AffichageProfil = {};
  const h = o.heuresRepas;
  if (typeof h === 'object' && h !== null && CRENEAUX.every((c) => estHeure((h as Record<string, unknown>)[c]))) {
    resultat.heuresRepas = Object.fromEntries(CRENEAUX.map((c) => [c, (h as Record<string, string>)[c]])) as Record<Creneau, string>;
  }
  const j = o.joursDejeunerEmporte;
  if (Array.isArray(j) && j.every((n) => Number.isInteger(n) && n >= 0 && n <= 6)) resultat.joursDejeunerEmporte = j as number[];
  const r = o.repartition;
  if (typeof r === 'object' && r !== null && CRENEAUX.every((c) => Number.isFinite((r as Record<string, unknown>)[c]))) {
    resultat.repartition = Object.fromEntries(CRENEAUX.map((c) => [c, (r as Record<string, number>)[c]])) as Record<Creneau, number>;
  }
  return resultat;
}

/** La dernière valeur gardée (rapide, sans réseau) ; undefined si rien ou si IndexedDB est indisponible. */
export async function lireAffichageEnCache(): Promise<AffichageProfil | undefined> {
  try {
    const v = await get<unknown>(CLE_CACHE);
    return v === undefined ? undefined : nettoyer(v);
  } catch {
    return undefined;
  }
}

/** Lit le profil, garde le résultat en cache ; undefined si la lecture échoue (hors ligne, profil absent…). */
export async function lireAffichageDuProfil(): Promise<AffichageProfil | undefined> {
  try {
    const { data, error } = await supabase.from('profil').select('profil, preferences, reglages').maybeSingle();
    if (error || !data) return undefined;
    const valeur = nettoyer({
      heuresRepas: (data.reglages as { heuresRepas?: unknown } | null)?.heuresRepas,
      joursDejeunerEmporte: (data.preferences as { joursDejeunerEmporte?: unknown } | null)?.joursDejeunerEmporte,
      repartition: (data.profil as { repartition?: unknown } | null)?.repartition, // dans `profil`, pas `preferences`
    });
    try {
      await set(CLE_CACHE, valeur);
    } catch {
      // le cache est un confort
    }
    return valeur;
  } catch {
    return undefined;
  }
}
