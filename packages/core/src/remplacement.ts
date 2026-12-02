import { besoinCalorique } from './calories.ts';
import { facteurPourCible } from './nutrition.ts';
import { avertissementsJournee, construireRepas, planifierJour } from './planificateur.ts';
import type { ContextePlan } from './planificateur.ts';
import { ciblesRepas } from './repartition.ts';
import { AJUSTEMENTS_VIDES } from './types.ts';
import type { AjustementsJour, Creneau, PlanJour, Recette, Relachement, RepasPlanifie } from './types.ts';

const BONUS_ACHETES = 2;
const ORDRE_RELACHEMENTS: readonly Relachement[] = ['variete', 'budget', 'calories'];

const nonPlacard = (r: Recette, ctx: ContextePlan): string[] =>
  r.lignes.map((l) => l.ingredientId).filter((i) => !ctx.ingredients.get(i)?.placard);

const avertir = (jour: PlanJour, a: string): PlanJour => (
  { ...jour, avertissements: [...jour.avertissements.filter((x) => x !== a), a] }
);

/** Union des relâchements, dans l'ordre du §4.4 (M1 : un remplacement n'efface pas ceux déjà signalés). */
export function unionRelachements(a: readonly Relachement[], b: readonly Relachement[]): Relachement[] {
  return ORDRE_RELACHEMENTS.filter((x) => a.includes(x) || b.includes(x));
}

/** Bonus de score : part des ingrédients non placard de la recette déjà achetés (§4.6). */
export function bonusAchetes(ctx: ContextePlan, achetes: ReadonlySet<string>): (r: Recette) => number {
  return (r) => {
    const lignes = nonPlacard(r, ctx);
    return lignes.length === 0 ? 0 : (BONUS_ACHETES * lignes.filter((i) => achetes.has(i)).length) / lignes.length;
  };
}

/** Ingrédients non placard à acheter en plus pour ces repas : ordre des lignes, sans doublon. */
export function achatsEnPlus(ctx: ContextePlan, repas: readonly RepasPlanifie[], achetes: ReadonlySet<string>): string[] {
  const recettes = repas.flatMap((m) => ctx.recettes.find((r) => r.id === m.recetteId) ?? []);
  return [...new Set(recettes.flatMap((r) => nonPlacard(r, ctx)).filter((i) => !achetes.has(i)))];
}

/**
 * Replanifie `libres` (créneaux de `jour`) en gardant les autres repas imposés et en excluant, pour cet appel,
 * les recettes actuelles des créneaux libres. Renvoie le plan produit par `planifierJour`.
 */
function replanifier(
  ctx: ContextePlan, jour: PlanJour, libres: readonly RepasPlanifie[], historique: readonly RepasPlanifie[],
  ajustements: AjustementsJour, achetes?: ReadonlySet<string>,
): PlanJour {
  const gout = { ...ctx.gout, exclues: [...ctx.gout.exclues, ...libres.map((m) => m.recetteId)] };
  const plan = planifierJour({ ...ctx, gout }, {
    date: jour.date, ajustements, historique,
    imposes: jour.repas.filter((m) => !libres.includes(m)), ...(achetes ? { bonus: bonusAchetes(ctx, achetes) } : {}),
  });
  return { ...plan, relachements: unionRelachements(jour.relachements, plan.relachements) };
}

/**
 * « Autre chose » (§4.4) sur un jour isolé, sans restes : remplace le repas d'un créneau, les autres repas du jour
 * restent identiques. Un repas non prévu (R16) ou lié à une préparation (cuisson d'un lot ou reste) est refusé :
 * jour inchangé et `repas_non_modifiable:<creneau>`. Pour un horizon avec restes : `remplacerDansHorizon`.
 */
export function remplacerRepas(
  ctx: ContextePlan, jour: PlanJour, creneau: Creneau, historique: readonly RepasPlanifie[],
  options?: { ingredientsAchetes?: ReadonlySet<string>; ajustements?: AjustementsJour },
): { jour: PlanJour; achatsEnPlus: string[] } {
  const actuel = jour.repas.find((m) => m.creneau === creneau);
  if (!actuel) return { jour, achatsEnPlus: [] };
  if (actuel.statut !== 'prevu' || actuel.preparationId !== undefined) {
    return { jour: avertir(jour, `repas_non_modifiable:${creneau}`), achatsEnPlus: [] };
  }
  const achetes = options?.ingredientsAchetes;
  const plan = replanifier(ctx, jour, [actuel], historique, options?.ajustements ?? AJUSTEMENTS_VIDES, achetes);
  const nouveau = plan.repas.find((m) => m.creneau === creneau);
  if (!nouveau || nouveau === actuel) return { jour: avertir(jour, `aucune_recette:${creneau}`), achatsEnPlus: [] };
  return {
    jour: { ...plan, repas: jour.repas.map((m) => (m === actuel ? nouveau : m)) },
    achatsEnPlus: achetes ? achatsEnPlus(ctx, [nouveau], achetes) : [],
  };
}

/**
 * « Régénérer » (§4.4, §4.6) sur un jour isolé, sans restes : replanifie les repas cuisinés au statut prévu, sans
 * leurs recettes actuelles, en favorisant les ingrédients déjà achetés. Une cuisson liée à une préparation est
 * gardée (`repas_non_modifiable:<creneau>`) ; un créneau resté sans recette garde son repas d'origine.
 * `achatsEnPlus` : union sur les nouvelles recettes. Pour un horizon avec restes : `regenererJourDansHorizon`.
 */
export function regenererJour(
  ctx: ContextePlan, jour: PlanJour, historique: readonly RepasPlanifie[],
  options?: { ajustements?: AjustementsJour; ingredientsAchetes?: ReadonlySet<string> },
): { jour: PlanJour; achatsEnPlus: string[] } {
  const cuisines = jour.repas.filter((m) => m.origine === 'cuisine' && m.statut === 'prevu');
  const lies = cuisines.filter((m) => m.preparationId !== undefined);
  const libres = cuisines.filter((m) => m.preparationId === undefined);
  const refus = (j: PlanJour): PlanJour => lies.reduce((x, m) => avertir(x, `repas_non_modifiable:${m.creneau}`), j);
  if (libres.length === 0) return { jour: refus(jour), achatsEnPlus: [] };
  const achetes = options?.ingredientsAchetes;
  const plan = replanifier(ctx, jour, libres, historique, options?.ajustements ?? AJUSTEMENTS_VIDES, achetes);
  const manquants = libres.filter((m) => !plan.repas.some((p) => p.creneau === m.creneau));
  const place = (c: Creneau): number => jour.repas.findIndex((m) => m.creneau === c);
  const repas = [...plan.repas, ...manquants].sort((a, b) => place(a.creneau) - place(b.creneau));
  const nouveaux = plan.repas.filter((m) => !jour.repas.includes(m));
  return { jour: refus({ ...plan, repas }), achatsEnPlus: achetes ? achatsEnPlus(ctx, nouveaux, achetes) : [] };
}

/**
 * Mêmes recettes, portions recalculées pour les cibles actuelles (§4.4 : cible, répartition ou poids changés sur un
 * jour approvisionné ; rééquilibrage après « mangé ailleurs »). Les repas non prévus restent tels quels ; les kcal
 * d'un repas mangé comptent comme passées (R10). Chaque repas prévu reçoit le facteur de sa nouvelle cible
 * (×0,75 à ×1,5), restes compris, qui gardent leur préparation : `reajusterJourDansHorizon` en met les facteurs à jour.
 * Seule exception (M-b) : un reste d'une préparation de `figees` (lot déjà cuisiné) garde son facteur, car une boîte
 * cuisinée ne change plus de taille.
 */
export function reajusterJour(
  ctx: ContextePlan, jour: PlanJour, ajustements: AjustementsJour = AJUSTEMENTS_VIDES, figees: ReadonlySet<string> = new Set(),
): PlanJour {
  const passes = { ...ajustements.passes };
  for (const m of jour.repas) {
    if (m.statut === 'mange' && !ajustements.desactives.includes(m.creneau) && ajustements.mangeAilleurs[m.creneau] === undefined) {
      passes[m.creneau] = m.nutriments.kcal;
    }
  }
  const cibles = ciblesRepas(besoinCalorique(ctx.profil).cible, ctx.profil.repartition, { ...ajustements, passes });
  const repas = jour.repas.map((m) => {
    const r = ctx.recettes.find((x) => x.id === m.recetteId);
    const cible = cibles.cibles[m.creneau];
    const fige = m.origine === 'reste' && m.preparationId !== undefined && figees.has(m.preparationId);
    if (m.statut !== 'prevu' || !r || cible === undefined || fige) return m;
    return construireRepas(ctx, r, m.creneau, m.date, facteurPourCible(r, ctx.ingredients, cible), m.origine, m.preparationId);
  });
  const avertissements = [
    ...jour.avertissements.filter((a) => !a.startsWith('journee_')),
    ...avertissementsJournee(ctx, cibles, ajustements, repas),
  ];
  return { ...jour, cibles, repas, avertissements };
}
