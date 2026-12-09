import { listeCourses } from './courses.ts';
import { ajouterJours } from './dates.ts';
import { planifierHorizon } from './horizon.ts';
import type { EntreeHorizon, PlanHorizon } from './horizon.ts';
import type { ContextePlan } from './planificateur.ts';
import { CRENEAUX } from './types.ts';
import type { Creneau, Profil } from './types.ts';

export { BONUS_PANIER, bonusPanier } from './panier.ts';

/*
 * Budget et courses à la semaine (§7 de la conception du plan 4) : budgets des repas déduits du budget de la
 * semaine, panier de la semaine (panier.ts) et contrôle du total de la liste quand une semaine est planifiée d'un bloc.
 */

/** Part du budget de la semaine laissée aux portions : ≈ 25 % partent dans les restes de paquets entiers. */
export const FACTEUR_PORTIONS = 0.75;
/** Replanifications au plus du contrôle de la semaine. */
export const ESSAIS_SEMAINE = 3;
/** Dépassement toléré du budget de la semaine avant de replanifier (5 %). */
export const SEUIL_SEMAINE = 0.05;
/** Hausse des budgets des repas quand des repas manquent alors que la liste tient le budget (budget trop bas). */
const HAUSSE_SEMAINE = 2;

/** Semaine de courses : 7 jours, `du` et `au` inclus. */
export interface FenetreCourses { du: string; au: string }

/**
 * Budgets des repas. Sans `budgetSemaineEur` : ceux du profil. Sinon : budget du jour = budget de la semaine ÷ 7 ×
 * FACTEUR_PORTIONS, réparti entre les repas au prorata de leur part de calories, arrondi au centime (part 0 ⇒ 0).
 */
export function budgetsRepas(profil: Profil): Record<Creneau, number> {
  const semaine = profil.budgetSemaineEur;
  if (semaine === undefined) return profil.budgets;
  const jour = (semaine / 7) * FACTEUR_PORTIONS;
  return Object.fromEntries(CRENEAUX.map((c) => [c, Math.round(jour * profil.repartition[c]) / 100])) as Record<Creneau, number>;
}

/** Le profil avec les budgets des repas déduits du budget de la semaine (inchangé sans budget de la semaine). */
export function avecBudgetsDeduits(profil: Profil): Profil {
  return profil.budgetSemaineEur === undefined ? profil : { ...profil, budgets: budgetsRepas(profil) };
}

/** Total estimé de la liste de courses de la fenêtre (paquets entiers, hors placard), jours approvisionnés exclus. */
export function totalSemaine(
  ctx: ContextePlan, h: PlanHorizon, f: FenetreCourses, joursApprovisionnes: ReadonlySet<string> = new Set(),
): number {
  const recettes = new Map(ctx.recettes.map((r) => [r.id, r]));
  return listeCourses(
    h.jours.flatMap((j) => j.repas), h.preparations, recettes, ctx.ingredients, ctx.prixUtilisateur, joursApprovisionnes, f.du, f.au,
  ).totalEur;
}

/** Vrai si toute la fenêtre est planifiée d'un bloc : chaque date à planifier, ni approvisionnée, ni déjà stockée. */
function planifieeDUnBloc(e: EntreeHorizon & { semaine: FenetreCourses }): boolean {
  const dates = new Set(e.dates);
  const stockees = new Set(e.conserves.map((m) => m.date));
  const appro = e.joursApprovisionnes ?? new Set<string>();
  let n = 0;
  for (let d = e.semaine.du; d <= e.semaine.au; d = ajouterJours(d, 1), n++) {
    if (!dates.has(d) || appro.has(d) || stockees.has(d)) return false;
  }
  return n > 0;
}

/** Créneaux restés vides faute de recette (`aucune_recette:<créneau>`) sur tout l'horizon. */
const repasManquants = (h: PlanHorizon): number =>
  h.jours.reduce((n, j) => n + j.avertissements.filter((a) => a.startsWith('aucune_recette:')).length, 0);

/**
 * Planifie l'horizon (planifierHorizon, panier de la semaine compris) puis, si `ctx.profil.budgetSemaineEur` est
 * défini et que les dates de `e.semaine` sont toutes planifiées d'un bloc (dans `e.dates`, ni approvisionnées, ni
 * dans `e.conserves`), contrôle le total de la liste de la semaine (totalSemaine). Au plus ESSAIS_SEMAINE
 * replanifications, chacune avec un générateur neuf (`ctx.fabriqueRng`, sinon `ctx.rng`) et les budgets des repas
 * du contexte multipliés par un facteur cumulé :
 * - total au-delà du budget × (1 + SEUIL_SEMAINE) : × budget ÷ total ;
 * - sinon, des repas manquent (`aucune_recette`) : budgets trop bas pour certains créneaux, × HAUSSE_SEMAINE ;
 * - sinon : arrêt.
 * Le plan gardé est celui qui a le moins de repas manquants, puis le plus petit total : réduire les budgets ne fait
 * jamais sauter de repas pour gagner de l'argent. S'il dépasse encore le budget × (1 + SEUIL_SEMAINE),
 * `budget_semaine_depasse:<total au centime>` s'ajoute à ses avertissements. Un plan est toujours rendu.
 */
export function planifierSemaine(ctx: ContextePlan, e: EntreeHorizon & { semaine: FenetreCourses }): PlanHorizon {
  const premier = planifierHorizon(ctx, e);
  const budget = ctx.profil.budgetSemaineEur;
  if (budget === undefined || !(budget > 0) || !planifieeDUnBloc(e)) return premier;

  const plafond = budget * (1 + SEUIL_SEMAINE);
  const evaluer = (h: PlanHorizon) => ({ h, total: totalSemaine(ctx, h, e.semaine, e.joursApprovisionnes), manquants: repasManquants(h) });
  let dernier = evaluer(premier);
  let meilleur = dernier;
  let facteur = 1;
  for (let essai = 0; essai < ESSAIS_SEMAINE; essai++) {
    if (dernier.total > plafond) facteur *= budget / dernier.total;
    else if (dernier.manquants > 0) facteur *= HAUSSE_SEMAINE;
    else break;
    const budgets = Object.fromEntries(CRENEAUX.map((c) => [c, ctx.profil.budgets[c] * facteur])) as Record<Creneau, number>;
    const rng = ctx.fabriqueRng?.() ?? ctx.rng;
    dernier = evaluer(planifierHorizon({ ...ctx, profil: { ...ctx.profil, budgets }, rng }, e));
    if (dernier.manquants < meilleur.manquants || (dernier.manquants === meilleur.manquants && dernier.total < meilleur.total)) {
      meilleur = dernier;
    }
  }
  if (meilleur.total <= plafond) return meilleur.h;
  return { ...meilleur.h, avertissements: [...(meilleur.h.avertissements ?? []), `budget_semaine_depasse:${meilleur.total.toFixed(2)}`] };
}
