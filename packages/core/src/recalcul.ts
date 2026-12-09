import { garderJoursInchanges, reajusterJourDansHorizon, remplacerDansHorizon } from './edition.ts';
import type { OptionsEdition, ResultatEdition } from './edition.ts';
import { planifierHorizon } from './horizon.ts';
import type { PlanHorizon } from './horizon.ts';
import type { ContextePlan } from './planificateur.ts';
import { estAutorisee, famillesExclues } from './regles.ts';
import { planifierSemaine } from './semaine.ts';
import { CRENEAUX } from './types.ts';
import type { RepasPlanifie } from './types.ts';

/** Réglage modifié par l'utilisateur (§4.4) : exclusions, cibles (profil), budgets ou goûts. */
export type ChangementReglages = 'exclusions' | 'cibles' | 'budgets' | 'gouts';

/** Repas prévu devenu interdit par les nouveaux réglages (le temps ne compte pas pour un reste : une boîte se réchauffe). */
function interdit(ctx: ContextePlan, m: RepasPlanifie): boolean {
  const r = ctx.recettes.find((x) => x.id === m.recetteId);
  if (!r) return false;
  const raisons = estAutorisee(r, m.creneau, m.date, ctx.preferences, ctx.ingredients, ctx.gout).raisons
    .filter((x) => m.origine !== 'reste' || x !== 'temps');
  return raisons.length > 0 || ctx.gout.exclues.includes(r.id);
}

/** Accompagnement d'un repas prévu devenu interdit (§4.12 : mêmes exclusions que les recettes). */
function accompagnementInterdit(ctx: ContextePlan, m: RepasPlanifie): boolean {
  const a = m.accompagnement;
  if (!a || m.statut !== 'prevu') return false;
  const familles = famillesExclues(ctx.preferences);
  return ctx.preferences.ingredientsExclus.includes(a.ingredientId)
    || (ctx.ingredients.get(a.ingredientId)?.familles ?? []).some((f) => familles.has(f));
}

const sansDoublon = (a: readonly string[], b: readonly string[]): string[] => [...a, ...b.filter((x) => !a.includes(x))];

/**
 * Met à jour un horizon planifié après un changement de réglages (§4.4). `ctx` porte les nouveaux réglages ; `h`
 * contient tous les jours planifiés à partir d'aujourd'hui (M-d).
 * - `gouts` seul, ou aucun changement : `h` inchangé (les goûts n'agissent que sur les prochaines planifications).
 * - `exclusions`, `cibles` ou `budgets` : les jours non approvisionnés sont replanifiés (planifierHorizon, ou
 *   planifierSemaine si `options.semaine` est fourni : panier et contrôle du budget de la semaine,
 *   `budget_semaine_depasse:<total>`), les repas non prévus et les jours approvisionnés conservés ;
 *   garderJoursInchanges garde les jours identiques.
 * - `exclusions` : sur les jours approvisionnés, chaque repas prévu devenu interdit est remplacé
 *   (remplacerDansHorizon), par ordre chronologique ; `achatsEnPlus` s'accumule, sans doublon.
 * - `exclusions` encore : un jour approvisionné dont un repas prévu porte un accompagnement devenu interdit est
 *   réajusté (mêmes recettes, accompagnement reconstruit) ; `cibles` le fait déjà pour tous ces jours.
 * - `cibles` : les portions des jours approvisionnés sont recalculées (reajusterJourDansHorizon).
 * - `budgets` : les jours approvisionnés ne changent pas. Un repas non prévu n'est jamais modifié.
 * Les avertissements de planifierHorizon (`portions_achetees_perdues:…`) précèdent ceux des remplacements (C2).
 */
export function recalculerApresReglages(
  ctx: ContextePlan, h: PlanHorizon, historique: readonly RepasPlanifie[],
  changements: readonly ChangementReglages[], options: OptionsEdition = {},
): ResultatEdition {
  const exclusions = changements.includes('exclusions');
  const cibles = changements.includes('cibles');
  if (!exclusions && !cibles && !changements.includes('budgets')) return { horizon: h, achatsEnPlus: [], avertissements: [] };

  const appro = options.joursApprovisionnes ?? new Set<string>();
  const entree = {
    dates: h.jours.map((j) => j.date), historique, ajustementsParDate: options.ajustementsParDate ?? {},
    conserves: h.jours.flatMap((j) => j.repas.filter((m) => appro.has(j.date) || m.statut !== 'prevu')),
    preparations: h.preparations, joursApprovisionnes: appro,
  };
  const plan = options.semaine ? planifierSemaine(ctx, { ...entree, semaine: options.semaine }) : planifierHorizon(ctx, entree);
  let courant: PlanHorizon = {
    jours: garderJoursInchanges(h.jours, plan.jours), preparations: plan.preparations,
    ...(plan.avertissements ? { avertissements: plan.avertissements } : {}),
  };
  let achats: string[] = [];
  let avertissements = [...(plan.avertissements ?? [])];
  const cumuler = (r: ResultatEdition): void => {
    courant = { ...r.horizon, ...(courant.avertissements ? { avertissements: courant.avertissements } : {}) };
    achats = sansDoublon(achats, r.achatsEnPlus);
    avertissements = [...avertissements, ...r.avertissements];
  };

  const joursAppro = h.jours.map((j) => j.date).filter((d) => appro.has(d)).sort();
  if (exclusions) {
    for (const date of joursAppro) {
      for (const creneau of CRENEAUX) {
        // le repas est relu à chaque fois : un remplacement précédent a pu déplacer ou replanifier des restes
        const m = courant.jours.find((j) => j.date === date)?.repas.find((x) => x.creneau === creneau);
        if (m && m.statut === 'prevu' && interdit(ctx, m)) cumuler(remplacerDansHorizon(ctx, courant, date, creneau, historique, options));
      }
    }
  }
  if (exclusions && !cibles) {
    // mêmes recettes : reajusterJour reconstruit l'accompagnement avec les nouvelles préférences (C10)
    for (const date of joursAppro) {
      if (courant.jours.find((j) => j.date === date)?.repas.some((m) => accompagnementInterdit(ctx, m))) {
        cumuler(reajusterJourDansHorizon(ctx, courant, date, historique, options));
      }
    }
  }
  if (cibles) for (const date of joursAppro) cumuler(reajusterJourDansHorizon(ctx, courant, date, historique, options));
  return { horizon: courant, achatsEnPlus: achats, avertissements };
}
