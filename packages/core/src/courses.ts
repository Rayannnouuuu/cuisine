import { grammes, prixEffectif } from './nutrition.ts';
import type { Ingredient, Preparation, Rayon, Recette, RepasPlanifie } from './types.ts';

export interface LigneCourses {
  ingredientId: string; nom: string; rayon: Rayon; grammes: number;
  conditionnements: number | null; coutEstimeEur: number; placard: boolean;
}
export interface ListeCourses { du: string; au: string; lignes: LigneCourses[]; totalEur: number; totalPortionsEur: number }

const ORDRE_RAYONS: readonly Rayon[] = ['fruits_legumes', 'boucherie', 'frais', 'boulangerie', 'epicerie', 'surgeles'];
const arrondi2 = (x: number): number => Math.round(x * 100) / 100;
const ARRONDI = 1e-9; // bruit flottant : 3,0000000001 unités font 3 unités, pas 4
const poidsValide = (p: number | undefined): p is number => p !== undefined && Number.isFinite(p) && p > 0;

/**
 * Taille d'un conditionnement en grammes (1 g/ml), null si inconnue. Sans conditionnement, un ingrédient vendu à
 * l'unité s'achète par unité entière (M9).
 */
function tailleConditionnementG(ing: Ingredient): number | null {
  const c = ing.conditionnement;
  if (!c && ing.unitePrix === 'unite') return poidsValide(ing.poidsUnitaireG) ? ing.poidsUnitaireG : null;
  if (!c || !Number.isFinite(c.quantite) || c.quantite <= 0) return null;
  if (c.unite !== 'unite') return c.quantite;
  return poidsValide(ing.poidsUnitaireG) ? c.quantite * ing.poidsUnitaireG : null;
}

/** Coût de `g` grammes au prix effectif (kg/L : /1000 ; unité : / poids unitaire). */
function coutG(ing: Ingredient, g: number, prix: number): number {
  if (ing.unitePrix !== 'unite') return (prix * g) / 1000;
  return poidsValide(ing.poidsUnitaireG) ? (prix * g) / ing.poidsUnitaireG : 0;
}

/**
 * Besoins en grammes par ingrédient : recettes des repas cuisinés (restes jamais recomptés : achetés avec leur
 * cuisson) et accompagnement de chaque repas, reste compris (§4.12 : il se prépare le jour même).
 */
function besoins(
  retenus: readonly RepasPlanifie[], preparations: readonly Preparation[],
  recettes: ReadonlyMap<string, Recette>, ings: ReadonlyMap<string, Ingredient>,
): Map<string, number> {
  const parId = new Map(preparations.map((p) => [p.id, p]));
  const total = new Map<string, number>();
  for (const m of retenus) {
    const a = m.accompagnement;
    if (a && ings.has(a.ingredientId)) total.set(a.ingredientId, (total.get(a.ingredientId) ?? 0) + a.poidsG);
    const recette = recettes.get(m.recetteId);
    if (m.origine !== 'cuisine' || !recette) continue;
    const prep = m.preparationId === undefined ? undefined : parId.get(m.preparationId);
    const multAjustable = prep ? prep.facteurs.reduce((s, f) => s + f, 0) : m.facteur;
    const multFixe = prep ? prep.facteurs.length : 1;
    for (const l of recette.lignes) {
      const ing = ings.get(l.ingredientId);
      if (!ing) continue;
      const g = grammes(l, ing) * (l.ajustable ? multAjustable : multFixe);
      total.set(l.ingredientId, (total.get(l.ingredientId) ?? 0) + g);
    }
  }
  return total;
}

export function listeCourses(
  repas: readonly RepasPlanifie[], preparations: readonly Preparation[], recettes: ReadonlyMap<string, Recette>,
  ings: ReadonlyMap<string, Ingredient>, prixUtilisateur: Readonly<Record<string, number>>,
  joursApprovisionnes: ReadonlySet<string>, du: string, au: string,
): ListeCourses {
  const dansPlage = repas.filter((m) => m.date >= du && m.date <= au && !joursApprovisionnes.has(m.date) && m.statut === 'prevu');
  const totalPortionsEur = dansPlage.reduce((s, m) => s + m.coutEur, 0); // accompagnements compris (coutEur total)

  const lignes: LigneCourses[] = [];
  for (const [id, g] of besoins(dansPlage, preparations, recettes, ings)) {
    const ing = ings.get(id) as Ingredient;
    const prix = prixEffectif(ing, prixUtilisateur);
    const taille = tailleConditionnementG(ing);
    const conditionnements = taille === null ? null : Math.ceil(g / taille - ARRONDI);
    const cout = taille === null || conditionnements === null ? coutG(ing, g, prix) : conditionnements * coutG(ing, taille, prix);
    lignes.push({
      ingredientId: id, nom: ing.nom, rayon: ing.rayon, grammes: g, conditionnements,
      coutEstimeEur: arrondi2(cout), placard: ing.placard,
    });
  }
  lignes.sort((a, b) => ORDRE_RAYONS.indexOf(a.rayon) - ORDRE_RAYONS.indexOf(b.rayon) || a.nom.localeCompare(b.nom, 'fr'));

  const totalEur = lignes.filter((l) => !l.placard).reduce((s, l) => s + l.coutEstimeEur, 0);
  return { du, au, lignes, totalEur: arrondi2(totalEur), totalPortionsEur: arrondi2(totalPortionsEur) };
}
