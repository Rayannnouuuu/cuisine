import {
  AJUSTEMENTS_VIDES, ajouterJours, construireModeleGout, garderJoursInchanges, planifierHorizon,
} from '@cuisine/core';
import type { ContextePlan, PlanHorizon, Preparation, RepasPlanifie } from '@cuisine/core';
import { egalProfond } from './canonique.ts';
import { FENETRE_HISTORIQUE_JOURS } from './etat.ts';
import type { EtatUtilisateur, JourStocke, Reference, Resultat } from './etat.ts';
import { dateLocale, heureLocale } from './temps.ts';

/** Contexte de planification (§4.12 : accompagnements ajustables passés tels quels). */
export function contexte(etat: EtatUtilisateur, ref: Reference, rng: () => number): ContextePlan {
  const ingredients = new Map(ref.ingredients.map((i) => [i.id, i]));
  const recettes = new Map(ref.recettes.map((r) => [r.id, r]));
  return {
    profil: etat.profil, preferences: etat.preferences, recettes: ref.recettes, ingredients,
    prixUtilisateur: etat.prixUtilisateur, gout: construireModeleGout(etat.retours, recettes, ingredients), rng,
    accompagnements: ref.accompagnements,
  };
}

/** Jours passés : prevu → mange ; aujourd'hui : prevu dont l'heure du repas est atteinte → mange. */
export function figerRepasPasses(etat: EtatUtilisateur, maintenant: Date): EtatUtilisateur {
  const { fuseau, heuresRepas } = etat.reglages;
  const aujourdhui = dateLocale(maintenant, fuseau);
  const heure = heureLocale(maintenant, fuseau);
  const jours = etat.jours.map((j): JourStocke => {
    if (j.date > aujourdhui) return j;
    let change = false;
    const repas = j.plan.repas.map((m): RepasPlanifie => {
      if (m.statut !== 'prevu' || (j.date === aujourdhui && heuresRepas[m.creneau] > heure)) return m;
      change = true;
      return { ...m, statut: 'mange' };
    });
    return change ? { ...j, plan: { ...j.plan, repas } } : j;
  });
  return jours.some((j, i) => j !== etat.jours[i]) ? { ...etat, jours } : etat;
}

const dansFenetre = (d: string, du: string, auExclu: string): boolean => d >= du && d < auExclu;

/** Horizon stocké (aujourd'hui → + horizonJours − 1) et historique stocké des 14 jours précédents. */
export function horizonEtHistorique(etat: EtatUtilisateur, aujourdhui: string): { h: PlanHorizon; historique: RepasPlanifie[] } {
  const fin = ajouterJours(aujourdhui, etat.reglages.horizonJours);
  const debutHisto = ajouterJours(aujourdhui, -FENETRE_HISTORIQUE_JOURS);
  const jours = etat.jours.filter((j) => dansFenetre(j.date, aujourdhui, fin)).sort((a, b) => a.date.localeCompare(b.date));
  const historique = etat.jours.filter((j) => dansFenetre(j.date, debutHisto, aujourdhui))
    .sort((a, b) => a.date.localeCompare(b.date)).flatMap((j) => j.plan.repas);
  return { h: { jours: jours.map((j) => j.plan), preparations: etat.preparations }, historique };
}

/** Planifie les jours manquants de l'horizon ; sûr à relancer chaque nuit (§4.4, C2, M-e). */
export function assurerHorizon(etat: EtatUtilisateur, ref: Reference, aujourdhui: string, rng: () => number): Resultat {
  const dates = Array.from({ length: etat.reglages.horizonJours }, (_, i) => ajouterJours(aujourdhui, i));
  const stockes = new Map(etat.jours.map((j) => [j.date, j]));
  if (dates.every((d) => stockes.has(d))) return { etat, avertissements: [], achatsEnPlus: [] };

  const dansH = dates.flatMap((d) => stockes.get(d) ?? []);
  const { historique } = horizonEtHistorique(etat, aujourdhui);
  const plan = planifierHorizon(contexte(etat, ref, rng), {
    dates, historique,
    ajustementsParDate: Object.fromEntries(dansH.map((j) => [j.date, j.ajustements])),
    conserves: dansH.flatMap((j) => j.plan.repas),
    preparations: etat.preparations,
    joursApprovisionnes: new Set(dansH.filter((j) => j.approvisionne).map((j) => j.date)),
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
