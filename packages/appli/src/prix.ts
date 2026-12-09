/**
 * Prix corrigés (cahier §4.2) : l'utilisateur dit ce qu'il paie vraiment un ingrédient, dans l'unité de prix de
 * celui-ci (€/kg, €/L ou €/unité, celle que lit `prixEffectif` du cœur). Les prix sont écrits directement dans la
 * table `prix_utilisateur` (RLS : seulement ses lignes ; `utilisateur_id` vaut `auth.uid()` par défaut), que le serveur
 * relit à chaque calcul : ils valent pour les listes de courses et les prochains plans, pas pour les repas déjà
 * planifiés. Tout exige le réseau : sans lui, `ErreurApi(0, 'hors_ligne')` et rien n'est envoyé.
 */
import type { Ingredient } from '@cuisine/core';
import { NB, nombre } from './affichage.ts';
import { ErreurApi } from './api.ts';
import { sansReseau } from './reseau.ts';
import { supabase } from './supabase.ts';

export const PRIX_MIN = 0.01;
export const PRIX_MAX = 999.99;

/**
 * Prix saisi : espaces (dont insécables) et symbole « € » retirés, virgule française ou point. Rend le prix arrondi au
 * centime, de 0,01 € à 999,99 € ; `null` pour une saisie vide, nulle, négative, non numérique ou trop grande.
 */
export function lirePrix(texte: string): number | null {
  const t = texte.replace(/[\s  ]/g, '').replace(/^€|€$/g, '');
  if (!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(t)) return null;
  const p = Math.round((Number(t.replace(',', '.')) + Number.EPSILON) * 100) / 100;
  return p >= PRIX_MIN && p <= PRIX_MAX ? p : null;
}

const UNITES: Readonly<Record<Ingredient['unitePrix'], string>> = { kg: '€/kg', L: '€/L', unite: '€/unité' };

/** Unité de prix d'un ingrédient : « €/kg », « €/L » ou « €/unité ». */
export const libelleUnite = (u: Ingredient['unitePrix']): string => UNITES[u];

/** Prix dans son unité, présenté comme une estimation : « ≈ 2,40 €/kg ». */
export const prixUnitaire = (prix: number, u: Ingredient['unitePrix']): string => `≈${NB}${nombre(prix, 2)}${NB}${libelleUnite(u)}`;

type Reponse = { data?: unknown; error: { message: string } | null; status: number };

/**
 * Lance une requête sur `prix_utilisateur` et rend ses données. Le téléphone se sait hors ligne, ou la requête
 * n'aboutit pas (statut 0, rejet) : `hors_ligne`. Erreur de la base : `ErreurApi(statut, 'echec_serveur', [message])`.
 */
async function executer(requete: () => PromiseLike<Reponse>): Promise<unknown> {
  if (sansReseau()) throw new ErreurApi(0, 'hors_ligne');
  let r: Reponse;
  try {
    r = await requete();
  } catch {
    throw new ErreurApi(0, 'hors_ligne');
  }
  if (r.error) throw r.status === 0 ? new ErreurApi(0, 'hors_ligne') : new ErreurApi(r.status, 'echec_serveur', [r.error.message]);
  return r.data;
}

/** Les prix corrigés de l'utilisateur : identifiant d'ingrédient → prix dans son unité. */
export async function chargerPrixUtilisateur(): Promise<Record<string, number>> {
  const data = await executer(() => supabase.from('prix_utilisateur').select('ingredient_id,prix'));
  if (!Array.isArray(data)) throw new ErreurApi(200, 'reponse_invalide');
  const prix: Record<string, number> = {};
  for (const l of data as { ingredient_id: unknown; prix: unknown }[]) {
    const p = Number(l.prix); // `numeric` peut arriver en texte
    if (typeof l.ingredient_id === 'string' && Number.isFinite(p) && p > 0) prix[l.ingredient_id] = p;
  }
  return prix;
}

/** Enregistre (ou remplace) le prix d'un ingrédient ; la clé est `(utilisateur_id, ingredient_id)`. */
export async function enregistrerPrix(ingredientId: string, prix: number): Promise<void> {
  await executer(() => supabase.from('prix_utilisateur')
    .upsert({ ingredient_id: ingredientId, prix }, { onConflict: 'utilisateur_id,ingredient_id' }));
}

/** Retire le prix corrigé d'un ingrédient : son prix par défaut revient. */
export async function retablirPrix(ingredientId: string): Promise<void> {
  await executer(() => supabase.from('prix_utilisateur').delete().eq('ingredient_id', ingredientId));
}
