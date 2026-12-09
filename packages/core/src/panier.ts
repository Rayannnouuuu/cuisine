import { evaluerRecette } from './nutrition.ts';
import type { ContextePlan } from './planificateur.ts';
import type { LigneRecette, Recette, RepasPlanifie } from './types.ts';

/*
 * Panier de la semaine (§7 de la conception du plan 4). Module à part de semaine.ts pour que horizon.ts et edition.ts
 * s'en servent sans dépendance circulaire ; semaine.ts le réexporte.
 */

/** Bonus de score d'un candidat dont tous les ingrédients hors placard sont déjà dans le panier de la semaine. */
export const BONUS_PANIER = 4;

/**
 * Bonus de score « panier de la semaine » : BONUS_PANIER × la part, en coût au prorata (facteur 1, prix de
 * l'utilisateur), des lignes hors placard de la recette dont l'ingrédient est déjà acheté pour `panier`. Le panier
 * compte les ingrédients des recettes des repas cuisinés et l'accompagnement de chaque repas, restes compris (comme
 * la liste de courses) ; les repas mangés ailleurs ou désactivés n'achètent rien. 0 si la recette n'a aucun coût
 * hors placard.
 */
export function bonusPanier(ctx: ContextePlan, panier: readonly RepasPlanifie[]): (r: Recette) => number {
  const recettes = new Map(ctx.recettes.map((r) => [r.id, r]));
  const achetes = new Set<string>();
  for (const m of panier) {
    if (m.statut === 'mange_ailleurs' || m.statut === 'desactive') continue;
    if (m.accompagnement) achetes.add(m.accompagnement.ingredientId);
    if (m.origine === 'cuisine') for (const l of recettes.get(m.recetteId)?.lignes ?? []) achetes.add(l.ingredientId);
  }
  const cout = (r: Recette, lignes: LigneRecette[]): number => (
    lignes.length === 0 ? 0 : evaluerRecette({ ...r, lignes }, ctx.ingredients, 1, ctx.prixUtilisateur).coutEur
  );
  return (r) => {
    if (achetes.size === 0) return 0;
    const horsPlacard = r.lignes.filter((l) => ctx.ingredients.get(l.ingredientId)?.placard === false);
    const total = cout(r, horsPlacard);
    return total > 0 ? (BONUS_PANIER * cout(r, horsPlacard.filter((l) => achetes.has(l.ingredientId)))) / total : 0;
  };
}
