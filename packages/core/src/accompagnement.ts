import type { PlanHorizon } from './horizon.ts';
import { grammes, prixEffectif } from './nutrition.ts';
import type { ContextePlan } from './planificateur.ts';
import { famillesExclues } from './regles.ts';
import { scoreSatiete } from './satiete.ts';
import type { Accompagnement, Ingredient, LigneRecette, Nutriments, RepasPlanifie } from './types.ts';

/** §4.12 : un plat à moins de 10 % sous sa cible reçoit un accompagnement proposé. */
export const SEUIL_ACCOMPAGNEMENT = 0.1;
/** Pénalité de score d'un candidat accompagné (C6) : à qualité voisine, le plat seul reste préféré. */
export const PENALITE_ACCOMPAGNEMENT = 0.25;
const MAX_VARIANTES = 2;

const actif = (m: RepasPlanifie): boolean => m.statut !== 'mange_ailleurs' && m.statut !== 'desactive';

/**
 * Accompagnements des repas actifs de `repas` (ni désactivés ni mangés ailleurs) : jamais deux fois le même dans la
 * journée (§4.12), ils sont interdits aux autres repas du jour.
 */
export function accompagnementsDe(repas: readonly RepasPlanifie[]): Set<string> {
  return new Set(repas.flatMap((m) => (actif(m) && m.accompagnement ? [m.accompagnement.id] : [])));
}

/** Accompagnements des repas actifs de `h` le jour de `m`, hors `sauf` (par défaut `m` lui-même). */
export function interditsDuJour(h: PlanHorizon, m: RepasPlanifie, sauf: readonly RepasPlanifie[] = [m]): Set<string> {
  return accompagnementsDe((h.jours.find((j) => j.date === m.date)?.repas ?? []).filter((x) => !sauf.includes(x)));
}

/** Repas d'`apres` dont l'accompagnement est nouveau ou change (id ou quantité) face au repas du même créneau d'`avant`. */
export function accompagnementsModifies(avant: readonly RepasPlanifie[], apres: readonly RepasPlanifie[]): RepasPlanifie[] {
  return apres.filter((m) => {
    const a = m.accompagnement;
    const b = avant.find((x) => x.creneau === m.creneau)?.accompagnement;
    return a !== undefined && (a.id !== b?.id || a.quantite !== b.quantite);
  });
}

function ingredientDe(ctx: ContextePlan, a: Accompagnement): Ingredient {
  const ing = ctx.ingredients.get(a.ingredientId);
  if (!ing) throw new Error(`ingrédient inconnu : ${a.ingredientId}`);
  return ing;
}

/** Le repas plus `n` pas de `a` : calculé comme une ligne de recette non ajustable. */
export function avecAccompagnement(ctx: ContextePlan, repas: RepasPlanifie, a: Accompagnement, n: number): RepasPlanifie {
  const ing = ingredientDe(ctx, a);
  const quantite = n * a.pas;
  const ligne: LigneRecette = { ingredientId: a.ingredientId, quantite, unite: a.unite, ajustable: false };
  const g = grammes(ligne, ing);
  const nutriments: Nutriments = { ...repas.nutriments };
  const propres: Nutriments = { kcal: 0, proteines: 0, glucides: 0, lipides: 0, sucres: 0, fibres: 0 };
  for (const k of Object.keys(propres) as (keyof Nutriments)[]) {
    propres[k] = (ing.pour100g[k] * g) / 100;
    nutriments[k] += propres[k];
  }
  const prix = prixEffectif(ing, ctx.prixUtilisateur);
  const coutEur = ing.unitePrix === 'unite' ? (prix * g) / (ing.poidsUnitaireG as number) : (prix * g) / 1000;
  const poidsG = repas.poidsG + g;
  return {
    ...repas, nutriments, coutEur: repas.coutEur + coutEur, poidsG, satiete: scoreSatiete(nutriments, poidsG),
    accompagnement: { id: a.id, ingredientId: a.ingredientId, quantite, unite: a.unite, nutriments: propres, coutEur, poidsG: g },
  };
}

/** Au plus 2 variantes avec accompagnement, triées par écart à la cible puis satiété décroissante puis id. */
export function choisirAccompagnements(
  ctx: ContextePlan, repas: RepasPlanifie, cible: number, plafondEur: number, interdits: ReadonlySet<string> = new Set<string>(),
): RepasPlanifie[] {
  const catalogue = ctx.accompagnements;
  if (!catalogue || catalogue.length === 0 || repas.creneau === 'collation') return [];
  if (repas.nutriments.kcal >= (1 - SEUIL_ACCOMPAGNEMENT) * cible) return [];
  const familles = famillesExclues(ctx.preferences);
  const variantes: { v: RepasPlanifie; ecart: number; id: string }[] = [];
  for (const a of catalogue) {
    if (!a.creneaux.includes(repas.creneau) || interdits.has(a.id)) continue;
    const ing = ctx.ingredients.get(a.ingredientId);
    if (!ing || ctx.preferences.ingredientsExclus.includes(a.ingredientId)) continue;
    if (ing.familles.some((f) => familles.has(f))) continue;
    let meilleure: { v: RepasPlanifie; ecart: number } | null = null;
    for (let n = a.pasMin; n <= a.pasMax; n++) {
      const v = avecAccompagnement(ctx, repas, a, n);
      if (v.coutEur > plafondEur) continue;
      const ecart = Math.abs(v.nutriments.kcal - cible);
      if (meilleure === null || ecart < meilleure.ecart) meilleure = { v, ecart }; // égalité : plus petit n
    }
    if (meilleure === null) continue;
    variantes.push({ ...meilleure, id: a.id });
  }
  variantes.sort((x, y) => x.ecart - y.ecart || y.v.satiete - x.v.satiete || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return variantes.slice(0, MAX_VARIANTES).map((x) => x.v);
}
