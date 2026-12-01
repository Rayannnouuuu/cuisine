import type { Ingredient, LigneRecette, Nutriments, Recette } from './types.ts';

export const FACTEUR_MIN = 0.75;
export const FACTEUR_MAX = 1.5;

function poidsUnitaire(ing: Ingredient): number {
  const p = ing.poidsUnitaireG;
  if (p === undefined || !Number.isFinite(p) || p <= 0) throw new Error(`poidsUnitaireG manquant ou invalide pour l'ingrédient ${ing.id}`);
  return p;
}

export function grammes(l: LigneRecette, ing: Ingredient): number {
  return l.unite === 'unite' ? l.quantite * poidsUnitaire(ing) : l.quantite;
}

export function prixEffectif(ing: Ingredient, prixUtilisateur?: Readonly<Record<string, number>>): number {
  const p = prixUtilisateur?.[ing.id];
  return p !== undefined && Number.isFinite(p) && p > 0 ? p : ing.prix;
}

function coutLigne(ing: Ingredient, g: number, prix: number): number {
  if (ing.unitePrix === 'unite') return (prix * g) / poidsUnitaire(ing);
  return (prix * g) / 1000;
}

function ingredientDe(ings: ReadonlyMap<string, Ingredient>, id: string): Ingredient {
  const ing = ings.get(id);
  if (!ing) throw new Error(`ingrédient inconnu : ${id}`);
  return ing;
}

export function evaluerRecette(
  r: Recette,
  ings: ReadonlyMap<string, Ingredient>,
  facteur: number,
  prixUtilisateur?: Readonly<Record<string, number>>,
): { nutriments: Nutriments; coutEur: number; poidsG: number; legumesG: number } {
  const nutriments: Nutriments = { kcal: 0, proteines: 0, glucides: 0, lipides: 0, sucres: 0, fibres: 0 };
  let coutEur = 0;
  let poidsG = 0;
  let legumesG = 0;
  for (const l of r.lignes) {
    const ing = ingredientDe(ings, l.ingredientId);
    const g = grammes(l, ing) * (l.ajustable ? facteur : 1);
    for (const k of Object.keys(nutriments) as (keyof Nutriments)[]) nutriments[k] += (ing.pour100g[k] * g) / 100;
    coutEur += coutLigne(ing, g, prixEffectif(ing, prixUtilisateur));
    poidsG += g;
    if (ing.familles.includes('legume')) legumesG += g;
  }
  return { nutriments, coutEur, poidsG, legumesG };
}

export function facteurPourCible(r: Recette, ings: ReadonlyMap<string, Ingredient>, cibleKcal: number): number {
  let fixe = 0;
  let ajustable = 0;
  for (const l of r.lignes) {
    const ing = ingredientDe(ings, l.ingredientId);
    const kcal = (ing.pour100g.kcal * grammes(l, ing)) / 100;
    if (l.ajustable) ajustable += kcal; else fixe += kcal;
  }
  if (ajustable === 0) return 1;
  return Math.min(FACTEUR_MAX, Math.max(FACTEUR_MIN, (cibleKcal - fixe) / ajustable));
}
