import {
  AJUSTEMENTS_VIDES, CRENEAUX, ajouterJours, avecBudgetsDeduits, changerStatutRepas, construireModeleGout, ecartJours,
  garderJoursInchanges, objectifProteines, planifierSemaine, reajusterJourDansHorizon, regenererJourDansHorizon,
  remplacerDansHorizon, suiviActif,
} from '@cuisine/core';
import type {
  AjustementsJour, ContextePlan, Creneau, OptionsEdition, PlanHorizon, Preparation, RepasPlanifie, ResultatEdition,
} from '@cuisine/core';
import { fenetreCourses } from './cas-courses.ts';
import { egalProfond } from './canonique.ts';
import { ErreurMetier, FENETRE_HISTORIQUE_JOURS } from './etat.ts';
import type { EtatUtilisateur, JourStocke, Reference, Resultat } from './etat.ts';
import { dateLocale, heureLocale } from './temps.ts';

/** Fabrique de générateurs neufs de même graine (ContextePlan.fabriqueRng : essais de planifierSemaine comparables). */
export type FabriqueRng = () => () => number;

/**
 * Contexte de planification (§4.12 : accompagnements ajustables passés tels quels). Les budgets des repas sont
 * déduits du budget de la semaine quand le profil en a un (§7, avecBudgetsDeduits) ; l'état garde ceux enregistrés.
 * Objectif protéines du profil ; priorité aux protéines pendant un objectif de perte actif (§6.6).
 */
export function contexte(etat: EtatUtilisateur, ref: Reference, rng: () => number, fabriqueRng?: FabriqueRng): ContextePlan {
  const ingredients = new Map(ref.ingredients.map((i) => [i.id, i]));
  const recettes = new Map(ref.recettes.map((r) => [r.id, r]));
  return {
    profil: avecBudgetsDeduits(etat.profil), preferences: etat.preferences, recettes: ref.recettes, ingredients,
    prixUtilisateur: etat.prixUtilisateur, gout: construireModeleGout(etat.retours, recettes, ingredients), rng,
    accompagnements: ref.accompagnements, ...(fabriqueRng ? { fabriqueRng } : {}),
    objectifProteinesG: objectifProteines(etat.profil), prioriteProteines: suiviActif(etat.profil),
  };
}

/** Délai après l'heure habituelle d'un repas au-delà duquel il est « passé » (§9.2, C19). */
const DELAI_PASSE_MIN = 60;
const minutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Jours passés : prevu → mange ; aujourd'hui : prevu → mange une heure après l'heure du repas (heure + 60 min ≤ heure
 * locale, en minutes depuis minuit ; un repas de 23:00 ou plus tard attend le lendemain). Le petit-déjeuner reste ainsi
 * modifiable juste après la notification du matin (§3, §9.2).
 * Aujourd'hui encore, un créneau de la répartition resté vide (aucune recette ne convenait) dont l'heure + 60 min est
 * passée est fermé (ajouté aux désactivés) : un recalcul ne doit pas y planifier un repas qu'on n'a pas mangé.
 */
export function figerRepasPasses(etat: EtatUtilisateur, maintenant: Date): EtatUtilisateur {
  const { fuseau, heuresRepas } = etat.reglages;
  const aujourdhui = dateLocale(maintenant, fuseau);
  const heure = minutes(heureLocale(maintenant, fuseau));
  const passe = (c: Creneau): boolean => minutes(heuresRepas[c]) + DELAI_PASSE_MIN <= heure;
  const jours = etat.jours.map((j): JourStocke => {
    if (j.date > aujourdhui) return j;
    let change = false;
    const repas = j.plan.repas.map((m): RepasPlanifie => {
      if (m.statut !== 'prevu' || (j.date === aujourdhui && !passe(m.creneau))) return m;
      change = true;
      return { ...m, statut: 'mange' };
    });
    const aj = j.ajustements;
    const vides = j.date !== aujourdhui ? [] : CRENEAUX.filter((c) => etat.profil.repartition[c] > 0 && passe(c)
      && !j.plan.repas.some((m) => m.creneau === c) && !aj.desactives.includes(c)
      && aj.mangeAilleurs[c] === undefined && aj.passes[c] === undefined);
    if (vides.length === 0) return change ? { ...j, plan: { ...j.plan, repas } } : j;
    return { ...j, plan: { ...j.plan, repas }, ajustements: { ...aj, desactives: [...aj.desactives, ...vides] } };
  });
  return jours.some((j, i) => j !== etat.jours[i]) ? { ...etat, jours } : etat;
}

const dansFenetre = (d: string, du: string, auExclu: string): boolean => d >= du && d < auExclu;

/**
 * Horizon stocké (TOUS les jours stockés à partir d'aujourd'hui, quel que soit horizonJours : contrat M-d du cœur)
 * et historique stocké des 14 jours précédents. horizonJours ne décide que des jours que assurerHorizon crée.
 */
export function horizonEtHistorique(etat: EtatUtilisateur, aujourdhui: string): { h: PlanHorizon; historique: RepasPlanifie[] } {
  const debutHisto = ajouterJours(aujourdhui, -FENETRE_HISTORIQUE_JOURS);
  const jours = etat.jours.filter((j) => j.date >= aujourdhui).sort((a, b) => a.date.localeCompare(b.date));
  const historique = etat.jours.filter((j) => dansFenetre(j.date, debutHisto, aujourdhui))
    .sort((a, b) => a.date.localeCompare(b.date)).flatMap((j) => j.plan.repas);
  return { h: { jours: jours.map((j) => j.plan), preparations: etat.preparations }, historique };
}

/**
 * Planifie les jours manquants de l'horizon : d'aujourd'hui à la fin de la semaine de courses ouverte (fenetreCourses),
 * et au moins horizonJours jours ; sûr à relancer chaque nuit (§4.4, §7, C2, M-e). planifierSemaine favorise le panier
 * de la semaine et, quand la semaine est planifiée d'un bloc (premier lancement, après « Courses faites »), contrôle
 * son total face au budget de la semaine (`budget_semaine_depasse:<total>`). `fabriqueRng` présente, chaque passage
 * de planifierSemaine part d'un générateur neuf de même graine (`rng` est alors inutilisé) ; absente, `rng` sert à tous.
 */
export function assurerHorizon(
  etat: EtatUtilisateur, ref: Reference, aujourdhui: string, rng: () => number, fabriqueRng?: FabriqueRng,
): Resultat {
  const semaine = fenetreCourses(etat, aujourdhui);
  const n = Math.max(etat.reglages.horizonJours, ecartJours(aujourdhui, semaine.au) + 1);
  const dates = Array.from({ length: n }, (_, i) => ajouterJours(aujourdhui, i));
  const stockes = new Map(etat.jours.map((j) => [j.date, j]));
  if (dates.every((d) => stockes.has(d))) return { etat, avertissements: [], achatsEnPlus: [] };

  const dansH = dates.flatMap((d) => stockes.get(d) ?? []);
  const { historique } = horizonEtHistorique(etat, aujourdhui);
  const plan = planifierSemaine(contexte(etat, ref, fabriqueRng?.() ?? rng, fabriqueRng), {
    dates, historique,
    ajustementsParDate: Object.fromEntries(dansH.map((j) => [j.date, j.ajustements])),
    conserves: dansH.flatMap((j) => j.plan.repas),
    preparations: etat.preparations,
    joursApprovisionnes: new Set(dansH.filter((j) => j.approvisionne).map((j) => j.date)),
    semaine,
  });
  const avant = dansH.map((j) => j.plan);
  // Un jour sans créneau libre est repris par planifierHorizon avec des cibles complètes, alors que le plan stocké
  // a des cibles calculées hors repas imposés : mêmes repas et même cible du jour, on garde le jour stocké tel quel.
  const gardes = garderJoursInchanges(avant, plan.jours).map((p) => {
    const ancien = avant.find((a) => a.date === p.date);
    return ancien && p !== ancien && egalProfond(ancien.repas, p.repas) && ancien.cibles.cibleJourKcal === p.cibles.cibleJourKcal
      ? ancien : p;
  });
  const nouveaux = gardes.map((p): JourStocke => {
    const ancien = stockes.get(p.date);
    return ancien ? { ...ancien, plan: p } : { date: p.date, plan: p, ajustements: structuredClone(AJUSTEMENTS_VIDES), approvisionne: false };
  });
  const dedans = new Set(dates);
  const jours = [...etat.jours.filter((j) => !dedans.has(j.date)), ...nouveaux].sort((a, b) => a.date.localeCompare(b.date));
  const ids = new Set(plan.preparations.map((p) => p.id));
  const anciennes: Preparation[] = etat.preparations.filter((p) => p.dateCuisson < aujourdhui && !ids.has(p.id));
  return {
    etat: { ...etat, jours, preparations: [...anciennes, ...plan.preparations] },
    avertissements: plan.avertissements ?? [], achatsEnPlus: [],
  };
}

/**
 * Options du cœur tirées de l'état : ajustements, jours approvisionnés, ingrédients déjà achetés et semaine de courses
 * ouverte (panier de la semaine des jours qu'une édition replanifie).
 */
export function optionsEdition(etat: EtatUtilisateur, aujourdhui: string): OptionsEdition {
  return {
    ajustementsParDate: Object.fromEntries(etat.jours.map((j) => [j.date, j.ajustements])),
    joursApprovisionnes: new Set(etat.jours.filter((j) => j.approvisionne).map((j) => j.date)),
    ingredientsAchetes: new Set(etat.ingredientsAchetes),
    semaine: fenetreCourses(etat, aujourdhui),
  };
}

/** Reporte un horizon édité dans l'état : jours inchangés gardés tels quels, préparations remplacées. */
export function reporterHorizon(
  etat: EtatUtilisateur, h: PlanHorizon, ajustements: Readonly<Record<string, AjustementsJour>> = {},
): EtatUtilisateur {
  const plans = new Map(h.jours.map((p) => [p.date, p]));
  const jours = etat.jours.map((j): JourStocke => {
    const plan = plans.get(j.date);
    const aj = ajustements[j.date] ?? j.ajustements;
    return plan && (!egalProfond(plan, j.plan) || aj !== j.ajustements) ? { ...j, plan, ajustements: aj } : j;
  });
  const preparations = egalProfond(h.preparations, etat.preparations) ? etat.preparations : h.preparations;
  return { ...etat, jours, preparations };
}

const unique = <T>(a: readonly T[], b: readonly T[]): T[] => [...a, ...b.filter((x) => !a.includes(x))];

/** Contrôles communs : jour non passé, dans l'horizon, créneau présent (si donné). */
function preparerAction(etat: EtatUtilisateur, aujourdhui: string, date: string, creneau?: Creneau): ReturnType<typeof horizonEtHistorique> {
  if (date < aujourdhui) throw new ErreurMetier('jour_passe');
  const eh = horizonEtHistorique(etat, aujourdhui);
  const jour = eh.h.jours.find((j) => j.date === date);
  if (!jour) throw new ErreurMetier('jour_hors_horizon');
  if (creneau && !jour.repas.some((m) => m.creneau === creneau)) throw new ErreurMetier('repas_absent');
  return eh;
}

function conclure(etat: EtatUtilisateur, r: ResultatEdition, ajustements?: Record<string, AjustementsJour>): Resultat {
  return { etat: reporterHorizon(etat, r.horizon, ajustements), avertissements: r.avertissements, achatsEnPlus: r.achatsEnPlus };
}

/** « Autre chose » (§4.3) : remplace un repas prévu et note le plat comme écarté. */
export function autreChose(
  etat: EtatUtilisateur, ref: Reference, aujourdhui: string, date: string, creneau: Creneau, rng: () => number,
): Resultat {
  const { h, historique } = preparerAction(etat, aujourdhui, date, creneau);
  const ancien = h.jours.find((j) => j.date === date)?.repas.find((m) => m.creneau === creneau);
  const r = remplacerDansHorizon(contexte(etat, ref, rng), h, date, creneau, historique, optionsEdition(etat, aujourdhui));
  const res = conclure(etat, r);
  if (r.horizon === h || !ancien) return res; // repas non modifiable ou rien ne convient : rien n'est écrit
  return { ...res, etat: { ...res.etat, retours: [...res.etat.retours, { recetteId: ancien.recetteId, date: aujourdhui, type: 'autre_chose' }] } };
}

/** « Régénérer » (§4.3) : replanifie les repas cuisinés prévus du jour. */
export function regenerer(etat: EtatUtilisateur, ref: Reference, aujourdhui: string, date: string, rng: () => number): Resultat {
  const { h, historique } = preparerAction(etat, aujourdhui, date);
  return conclure(etat, regenererJourDansHorizon(contexte(etat, ref, rng), h, date, historique, optionsEdition(etat, aujourdhui)));
}

const sans = (cs: readonly Creneau[], c: Creneau): Creneau[] => cs.filter((x) => x !== c);

/**
 * Mangé / mangé ailleurs / désactivé (§4.4) ou « Réactiver » (`prevu`) : le reste du jour est rééquilibré, puis les
 * repas hors ±10 % remplacés. Réactiver un repas dont l'heure + 60 min est passée aujourd'hui est refusé
 * (`repas_non_modifiable:<creneau>`, état inchangé) ; `kcal` est alors sans effet.
 */
export function changerStatut(
  etat: EtatUtilisateur, ref: Reference, aujourdhui: string, date: string, creneau: Creneau,
  statut: 'mange' | 'mange_ailleurs' | 'desactive' | 'prevu', kcal: number | null | undefined, rng: () => number,
  maintenant: Date,
): Resultat {
  const { h, historique } = preparerAction(etat, aujourdhui, date, creneau);
  const { fuseau, heuresRepas } = etat.reglages;
  if (statut === 'prevu' && date === aujourdhui
    && minutes(heuresRepas[creneau]) + DELAI_PASSE_MIN <= minutes(heureLocale(maintenant, fuseau))) {
    return { etat, avertissements: [`repas_non_modifiable:${creneau}`], achatsEnPlus: [] };
  }
  const ancien = (etat.jours.find((j) => j.date === date) as JourStocke).ajustements;
  const { [creneau]: _retire, ...autres } = ancien.mangeAilleurs;
  const aj: AjustementsJour = {
    ...ancien,
    desactives: statut === 'desactive' ? unique(ancien.desactives, [creneau]) : sans(ancien.desactives, creneau),
    mangeAilleurs: statut === 'mange_ailleurs' ? { ...autres, [creneau]: kcal ?? null } : autres,
  };
  const base = optionsEdition(etat, aujourdhui);
  const options: OptionsEdition = { ...base, ajustementsParDate: { ...base.ajustementsParDate, [date]: aj } };
  const ctx = contexte(etat, ref, rng);

  let courant = h;
  let achats: string[] = [];
  let avertissements: string[] = [];
  const cumuler = (r: ResultatEdition): void => {
    courant = r.horizon;
    achats = unique(achats, r.achatsEnPlus);
    avertissements = [...avertissements, ...r.avertissements];
  };
  cumuler(changerStatutRepas(ctx, courant, date, creneau, statut, historique, options));
  cumuler(reajusterJourDansHorizon(ctx, courant, date, historique, options));
  const cibles = courant.jours.find((j) => j.date === date)?.cibles.cibles ?? {};
  for (const c of CRENEAUX) {
    const m = courant.jours.find((j) => j.date === date)?.repas.find((x) => x.creneau === c);
    const cible = cibles[c];
    if (m && m.statut === 'prevu' && cible !== undefined && Math.abs(m.nutriments.kcal - cible) > 0.1 * cible) {
      cumuler(remplacerDansHorizon(ctx, courant, date, c, historique, options));
    }
  }
  return conclure(etat, { horizon: courant, achatsEnPlus: achats, avertissements }, { [date]: aj });
}
