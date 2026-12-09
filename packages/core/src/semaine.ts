import { besoinCalorique } from './calories.ts';
import { listeCourses } from './courses.ts';
import { planifierHorizon } from './horizon.ts';
import type { EntreeHorizon, PlanHorizon } from './horizon.ts';
import { evaluerRecette, facteurPourCible } from './nutrition.ts';
import { BUDGET_RELACHE } from './planificateur.ts';
import type { ContextePlan } from './planificateur.ts';
import { estAutorisee } from './regles.ts';
import { ciblesRepas } from './repartition.ts';
import { AJUSTEMENTS_VIDES, CRENEAUX } from './types.ts';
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
/**
 * Hausse des budgets des repas quand des repas manquent alors que la liste tient le budget (budget trop bas).
 * × 1,5 plutôt que × 2 : sur le profil réel (09/12), × 2 rendait un budget de 50 € plus cher (≈ 74 €) qu'un budget de
 * 60 € (≈ 67 €) ; × 1,5 donne ≈ 65 € sans repas manquant, × 1,3 laissait encore des repas manquants.
 */
const HAUSSE_SEMAINE = 1.5;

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

/**
 * Vrai si le contrôle de la semaine s'applique au plan `premier` : aucun jour de la fenêtre n'est approvisionné (les
 * courses de la semaine ne sont pas faites) et au moins un repas de la fenêtre était à planifier (repas absent des
 * conserves, ou créneau resté vide : `aucune_recette`). Les repas conservés comptent dans le total sans changer.
 */
function controlable(e: EntreeHorizon & { semaine: FenetreCourses }, premier: PlanHorizon): boolean {
  const { du, au } = e.semaine;
  if ([...(e.joursApprovisionnes ?? [])].some((d) => d >= du && d <= au)) return false;
  const conserves = new Set(e.conserves);
  return premier.jours.some((j) => j.date >= du && j.date <= au
    && (j.repas.some((m) => !conserves.has(m)) || j.avertissements.some((a) => a.startsWith('aucune_recette:'))));
}

/** Créneaux restés vides faute de recette (`aucune_recette:<créneau>`) sur tout l'horizon. */
const repasManquants = (h: PlanHorizon): number =>
  h.jours.reduce((n, j) => n + j.avertissements.filter((a) => a.startsWith('aucune_recette:')).length, 0);

/**
 * Repas manquants (`aucune_recette:<c>`) qu'une hausse des budgets peut faire revenir : budget du créneau positif et
 * au moins une recette autorisée ce jour-là au-dessus du plafond relâché (budget × BUDGET_RELACHE), portion à la cible
 * normale du créneau — une hausse élargit alors le choix, que les recettes dans le budget soient trop peu nombreuses
 * ou écartées par la variété. Les autres manques sont structurels (budget à 0, aucune recette autorisée, ou toutes
 * déjà dans le budget) : une hausse n'y changerait rien.
 */
function manquantsParBudget(
  ctx: ContextePlan, e: EntreeHorizon, h: PlanHorizon, budgets: Readonly<Record<Creneau, number>>,
): number {
  const cibleJour = besoinCalorique(ctx.profil).cible;
  let n = 0;
  for (const j of h.jours) {
    for (const a of j.avertissements) {
      if (!a.startsWith('aucune_recette:')) continue;
      const c = a.slice('aucune_recette:'.length) as Creneau;
      const cible = ciblesRepas(cibleJour, ctx.profil.repartition, e.ajustementsParDate[j.date] ?? AJUSTEMENTS_VIDES).cibles[c];
      if (!(budgets[c] > 0) || cible === undefined) continue;
      const couts = ctx.recettes
        .filter((r) => estAutorisee(r, c, j.date, ctx.preferences, ctx.ingredients, ctx.gout).ok)
        .map((r) => evaluerRecette(r, ctx.ingredients, facteurPourCible(r, ctx.ingredients, cible), ctx.prixUtilisateur).coutEur);
      if (couts.some((k) => k > budgets[c] * BUDGET_RELACHE)) n++;
    }
  }
  return n;
}

/**
 * Planifie l'horizon (planifierHorizon, panier de la semaine compris) puis, si `ctx.profil.budgetSemaineEur` est
 * défini, qu'aucun jour de `e.semaine` n'est approvisionné et qu'au moins un repas de la fenêtre vient d'être planifié,
 * contrôle le total de la liste de la semaine (totalSemaine, repas conservés compris : ils comptent mais ne changent
 * jamais ; seuls les budgets des repas nouvellement planifiés sont réduits ou relevés). La nuit, quand un seul jour
 * s'ajoute aux jours gardés, chaque passage ne planifie que ce jour. Au plus ESSAIS_SEMAINE
 * replanifications, chacune avec un générateur neuf (`ctx.fabriqueRng`, sinon `ctx.rng`) et les budgets des repas
 * du contexte multipliés par un facteur cumulé :
 * - total au-delà du budget × (1 + SEUIL_SEMAINE) : × budget ÷ total ;
 * - sinon, des repas manquent qu'une hausse peut faire revenir (manquantsParBudget : des recettes autorisées du
 *   créneau dépassent son plafond) : × HAUSSE_SEMAINE ;
 * - sinon : arrêt. Un manque structurel (budget du créneau à 0, aucune recette autorisée, toutes déjà dans le budget)
 *   n'entraîne donc aucune replanification inutile.
 * Le plan gardé est celui qui a le moins de repas manquants, puis le plus petit total : on ne saute jamais un repas
 * pour gagner de l'argent, quitte à garder un plan plus cher (décision du plan 4). S'il dépasse encore le budget ×
 * (1 + SEUIL_SEMAINE), `budget_semaine_depasse:<total au centime>` s'ajoute à ses avertissements. Un plan est
 * toujours rendu.
 */
export function planifierSemaine(ctx: ContextePlan, e: EntreeHorizon & { semaine: FenetreCourses }): PlanHorizon {
  const premier = planifierHorizon(ctx, e);
  const budget = ctx.profil.budgetSemaineEur;
  if (budget === undefined || !(budget > 0) || !controlable(e, premier)) return premier;

  const plafond = budget * (1 + SEUIL_SEMAINE);
  const evaluer = (h: PlanHorizon) => ({ h, total: totalSemaine(ctx, h, e.semaine, e.joursApprovisionnes), manquants: repasManquants(h) });
  let dernier = evaluer(premier);
  let meilleur = dernier;
  const budgetsA = (f: number): Record<Creneau, number> =>
    Object.fromEntries(CRENEAUX.map((c) => [c, ctx.profil.budgets[c] * f])) as Record<Creneau, number>;
  let facteur = 1;
  for (let essai = 0; essai < ESSAIS_SEMAINE; essai++) {
    if (dernier.total > plafond) facteur *= budget / dernier.total;
    else if (dernier.manquants > 0 && manquantsParBudget(ctx, e, dernier.h, budgetsA(facteur)) > 0) facteur *= HAUSSE_SEMAINE;
    else break;
    const budgets = budgetsA(facteur);
    const rng = ctx.fabriqueRng?.() ?? ctx.rng;
    dernier = evaluer(planifierHorizon({ ...ctx, profil: { ...ctx.profil, budgets }, rng }, e));
    if (dernier.manquants < meilleur.manquants || (dernier.manquants === meilleur.manquants && dernier.total < meilleur.total)) {
      meilleur = dernier;
    }
  }
  if (meilleur.total <= plafond) return meilleur.h;
  return { ...meilleur.h, avertissements: [...(meilleur.h.avertissements ?? []), `budget_semaine_depasse:${meilleur.total.toFixed(2)}`] };
}
