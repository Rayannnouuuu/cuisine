import { planifierJour } from './planificateur.ts';
import type { ContextePlan } from './planificateur.ts';
import { AJUSTEMENTS_VIDES } from './types.ts';
import type { AjustementsJour, Creneau, PlanJour, Recette, RepasPlanifie } from './types.ts';

const BONUS_ACHETES = 2;

const nonPlacard = (r: Recette, ctx: ContextePlan): string[] =>
  r.lignes.map((l) => l.ingredientId).filter((i) => !ctx.ingredients.get(i)?.placard);

const avertir = (jour: PlanJour, a: string): PlanJour => (
  { ...jour, avertissements: [...jour.avertissements.filter((x) => x !== a), a] }
);

/**
 * Replanifie `libres` (créneaux de `jour`) en gardant les autres repas imposés et en excluant, pour cet appel,
 * les recettes actuelles des créneaux libres. Renvoie le plan produit par `planifierJour`.
 */
function replanifier(
  ctx: ContextePlan, jour: PlanJour, libres: readonly RepasPlanifie[], historique: readonly RepasPlanifie[],
  ajustements: AjustementsJour, bonus?: (r: Recette) => number,
): PlanJour {
  const gout = { ...ctx.gout, exclues: [...ctx.gout.exclues, ...libres.map((m) => m.recetteId)] };
  return planifierJour({ ...ctx, gout }, {
    date: jour.date, ajustements, historique,
    imposes: jour.repas.filter((m) => !libres.includes(m)), ...(bonus ? { bonus } : {}),
  });
}

/** « Autre chose » (§4.4) : remplace le repas d'un créneau, les autres repas du jour restent identiques. */
export function remplacerRepas(
  ctx: ContextePlan, jour: PlanJour, creneau: Creneau, historique: readonly RepasPlanifie[],
  options?: { ingredientsAchetes?: ReadonlySet<string>; ajustements?: AjustementsJour },
): { jour: PlanJour; achatsEnPlus: string[] } {
  const actuel = jour.repas.find((m) => m.creneau === creneau);
  if (!actuel) return { jour, achatsEnPlus: [] };
  if (actuel.statut !== 'prevu') {
    const avertissement = `repas_non_modifiable:${creneau}`;
    return { jour: avertir(jour, avertissement), achatsEnPlus: [] };
  }
  const achetes = options?.ingredientsAchetes;
  const bonus = achetes && ((r: Recette): number => {
    const lignes = nonPlacard(r, ctx);
    return lignes.length === 0 ? 0 : (BONUS_ACHETES * lignes.filter((i) => achetes.has(i)).length) / lignes.length;
  });
  const plan = replanifier(ctx, jour, [actuel], historique, options?.ajustements ?? AJUSTEMENTS_VIDES, bonus);
  const nouveau = plan.repas.find((m) => m.creneau === creneau);
  if (!nouveau || nouveau === actuel) {
    const avertissement = `aucune_recette:${creneau}`;
    return { jour: avertir(jour, avertissement), achatsEnPlus: [] };
  }
  const choisie = ctx.recettes.find((r) => r.id === nouveau.recetteId);
  const achatsEnPlus = choisie && achetes ? [...new Set(nonPlacard(choisie, ctx).filter((i) => !achetes.has(i)))] : [];
  return { jour: { ...plan, repas: jour.repas.map((m) => (m === actuel ? nouveau : m)) }, achatsEnPlus };
}

/** « Régénérer » (§4.6) : replanifie les repas cuisinés au statut prévu, sans leurs recettes actuelles. */
export function regenererJour(
  ctx: ContextePlan, jour: PlanJour, historique: readonly RepasPlanifie[],
  ajustements: AjustementsJour = AJUSTEMENTS_VIDES,
): PlanJour {
  const libres = jour.repas.filter((m) => m.origine === 'cuisine' && m.statut === 'prevu');
  if (libres.length === 0) return jour;
  const plan = replanifier(ctx, jour, libres, historique, ajustements);
  // un créneau resté sans recette garde son repas d'origine (l'avertissement aucune_recette l'indique)
  const manquants = libres.filter((m) => !plan.repas.some((p) => p.creneau === m.creneau));
  const place = (c: Creneau): number => jour.repas.findIndex((m) => m.creneau === c);
  const repas = [...plan.repas, ...manquants].sort((a, b) => place(a.creneau) - place(b.creneau));
  return { ...plan, repas };
}
