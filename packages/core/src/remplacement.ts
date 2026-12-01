import { planifierJour } from './planificateur.ts';
import type { ContextePlan } from './planificateur.ts';
import type { AjustementsJour, Creneau, PlanJour, Recette, RepasPlanifie } from './types.ts';

const BONUS_ACHETES = 2;

/** Ajustements de la journée déduits des repas existants (désactivés, mangés ailleurs). */
function ajustementsDe(jour: PlanJour): AjustementsJour {
  const desactives: Creneau[] = [];
  const mangeAilleurs: AjustementsJour['mangeAilleurs'] = {};
  for (const m of jour.repas) {
    if (m.statut === 'desactive') desactives.push(m.creneau);
    else if (m.statut === 'mange_ailleurs') mangeAilleurs[m.creneau] = m.nutriments.kcal;
  }
  return { desactives, mangeAilleurs, passes: {} };
}

const nonPlacard = (r: Recette, ctx: ContextePlan): string[] =>
  r.lignes.map((l) => l.ingredientId).filter((i) => !ctx.ingredients.get(i)?.placard);

/**
 * Replanifie `libres` (créneaux de `jour`) en gardant les autres repas imposés et en excluant, pour cet appel,
 * les recettes actuelles des créneaux libres. Renvoie le plan produit par `planifierJour`.
 */
function replanifier(
  ctx: ContextePlan, jour: PlanJour, libres: readonly RepasPlanifie[], historique: readonly RepasPlanifie[],
  bonus?: (r: Recette) => number,
): PlanJour {
  const gout = { ...ctx.gout, exclues: [...ctx.gout.exclues, ...libres.map((m) => m.recetteId)] };
  return planifierJour({ ...ctx, gout }, {
    date: jour.date, ajustements: ajustementsDe(jour), historique,
    imposes: jour.repas.filter((m) => !libres.includes(m)), ...(bonus ? { bonus } : {}),
  });
}

/** « Autre chose » (§4.4) : remplace le repas d'un créneau, les autres repas du jour restent identiques. */
export function remplacerRepas(
  ctx: ContextePlan, jour: PlanJour, creneau: Creneau, historique: readonly RepasPlanifie[],
  options?: { ingredientsAchetes?: ReadonlySet<string> },
): { jour: PlanJour; achatsEnPlus: string[] } {
  const actuel = jour.repas.find((m) => m.creneau === creneau);
  if (!actuel) return { jour, achatsEnPlus: [] };
  const achetes = options?.ingredientsAchetes;
  const bonus = achetes && ((r: Recette): number => {
    const lignes = nonPlacard(r, ctx);
    return lignes.length === 0 ? 0 : (BONUS_ACHETES * lignes.filter((i) => achetes.has(i)).length) / lignes.length;
  });
  const plan = replanifier(ctx, jour, [actuel], historique, bonus);
  const nouveau = plan.repas.find((m) => m.creneau === creneau);
  if (!nouveau || nouveau === actuel) {
    const avertissement = `aucune_recette:${creneau}`;
    return { jour: { ...jour, avertissements: [...jour.avertissements.filter((a) => a !== avertissement), avertissement] }, achatsEnPlus: [] };
  }
  const choisie = ctx.recettes.find((r) => r.id === nouveau.recetteId);
  const achatsEnPlus = choisie && achetes ? [...new Set(nonPlacard(choisie, ctx).filter((i) => !achetes.has(i)))] : [];
  return { jour: { ...plan, repas: jour.repas.map((m) => (m === actuel ? nouveau : m)) }, achatsEnPlus };
}

/** « Régénérer » (§4.6) : replanifie les repas cuisinés au statut prévu, sans leurs recettes actuelles. */
export function regenererJour(ctx: ContextePlan, jour: PlanJour, historique: readonly RepasPlanifie[]): PlanJour {
  const libres = jour.repas.filter((m) => m.origine === 'cuisine' && m.statut === 'prevu');
  if (libres.length === 0) return jour;
  const plan = replanifier(ctx, jour, libres, historique);
  // un créneau resté sans recette garde son repas d'origine (l'avertissement aucune_recette l'indique)
  const manquants = libres.filter((m) => !plan.repas.some((p) => p.creneau === m.creneau));
  const repas = [...plan.repas, ...manquants].sort((a, b) => jour.repas.findIndex((m) => m.creneau === a.creneau) - jour.repas.findIndex((m) => m.creneau === b.creneau));
  return { ...plan, repas };
}
