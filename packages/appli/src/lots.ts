/**
 * Plat en plusieurs portions (§4.11) : la réponse du serveur ne porte pas les préparations, mais le plan en garde la
 * trace (chaque portion porte le `preparationId` de sa cuisson). On reconstitue le lot depuis les portions du plan.
 */
import type { RepasPlanifie } from '@cuisine/core';
import type { JourStocke } from './types.ts';

export interface LotCuisson {
  /** Un facteur par portion encore au plan (la portion cuisinée, puis les restes), dans l'ordre des repas. */
  facteurs: number[];
  /** Poids total du plat cuisiné, accompagnements exclus (ils s'ajoutent à part, hors boîte). */
  poidsG: number;
  /** Jour de la cuisson : celui de la portion d'origine `cuisine`. */
  dateCuisson?: string;
}

/** Le lot d'un repas ; undefined pour un plat à une portion (sans `preparationId`, ou seul de sa cuisson). */
export function lotDe(jours: readonly JourStocke[], repas: RepasPlanifie): LotCuisson | undefined {
  if (repas.preparationId === undefined) return undefined;
  const portions = jours.flatMap((j) => j.plan.repas)
    .filter((r) => r.preparationId === repas.preparationId && r.statut !== 'desactive')
    .sort((a, b) => a.date.localeCompare(b.date));
  if (portions.length < 2) return undefined;
  return {
    facteurs: portions.map((r) => r.facteur),
    poidsG: portions.reduce((s, r) => s + r.poidsG - (r.accompagnement?.poidsG ?? 0), 0),
    dateCuisson: portions.find((r) => r.origine === 'cuisine')?.date,
  };
}
