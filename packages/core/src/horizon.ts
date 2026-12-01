import { besoinCalorique } from './calories.ts';
import { ajouterJours, jourSemaine } from './dates.ts';
import { construireRepas, planifierJour } from './planificateur.ts';
import type { ContextePlan } from './planificateur.ts';
import { facteurPourCible } from './nutrition.ts';
import { estAutorisee } from './regles.ts';
import { ciblesRepas } from './repartition.ts';
import { AJUSTEMENTS_VIDES, CRENEAUX, CRENEAUX_PRINCIPAUX } from './types.ts';
import type { AjustementsJour, Creneau, PlanJour, Preparation, Recette, RepasPlanifie } from './types.ts';

export interface EntreeHorizon {
  dates: readonly string[];                                   // consécutives, croissantes
  historique: readonly RepasPlanifie[];
  ajustementsParDate: Readonly<Record<string, AjustementsJour>>;
  conserves: readonly RepasPlanifie[];                         // repas à garder tels quels (jours approvisionnés)
  preparations: readonly Preparation[];                        // préparations existantes liées aux repas conservés
}
export interface PlanHorizon { jours: PlanJour[]; preparations: Preparation[] }

const TOLERANCE_PORTION = 0.1;
const BUDGET_PORTION = 1.1;
const rang = (c: Creneau): number => CRENEAUX.indexOf(c);

const cibleCreneau = (ctx: ContextePlan, aj: AjustementsJour | undefined, c: Creneau): number | undefined =>
  ciblesRepas(besoinCalorique(ctx.profil).cible, ctx.profil.repartition, aj ?? AJUSTEMENTS_VIDES).cibles[c];

/** Portion de reste de `r` au créneau `c` de `date` si elle est autorisée, à ±10 % de la cible et dans le budget. */
function portionPour(
  ctx: ContextePlan, r: Recette, c: Creneau, date: string, aj: AjustementsJour | undefined, prepId: string,
): RepasPlanifie | undefined {
  const cible = cibleCreneau(ctx, aj, c);
  if (cible === undefined || !estAutorisee(r, c, date, ctx.preferences, ctx.ingredients, ctx.gout).ok) return undefined;
  const m = construireRepas(ctx, r, c, date, facteurPourCible(r, ctx.ingredients, cible), 'reste', prepId);
  const ok = Math.abs(m.nutriments.kcal - cible) <= TOLERANCE_PORTION * cible && m.coutEur <= ctx.profil.budgets[c] * BUDGET_PORTION;
  return ok ? m : undefined;
}

export function planifierHorizon(ctx: ContextePlan, e: EntreeHorizon): PlanHorizon {
  const recettes = new Map(ctx.recettes.map((r) => [r.id, r]));
  const joursConserves = new Set(e.conserves.map((m) => m.date));
  const places = new Map<string, RepasPlanifie[]>();
  const parDate = (m: ReadonlyMap<string, RepasPlanifie[]>, d: string): RepasPlanifie[] => m.get(d) ?? [];
  const conservesDe = (d: string): RepasPlanifie[] => e.conserves.filter((m) => m.date === d);
  const fixes = (d: string): RepasPlanifie[] => [...conservesDe(d), ...parDate(places, d)];
  const preparations: Preparation[] = [...e.preparations];
  const jours: PlanJour[] = [];
  const vus: RepasPlanifie[] = [...e.historique];

  for (const date of e.dates) {
    const aj = e.ajustementsParDate[date];
    let jour: PlanJour;
    if (joursConserves.has(date)) {
      const cibles = ciblesRepas(besoinCalorique(ctx.profil).cible, ctx.profil.repartition, aj ?? AJUSTEMENTS_VIDES);
      jour = { date, cibles, repas: conservesDe(date), relachements: [], avertissements: [] };
    } else {
      jour = planifierJour(ctx, {
        date, ajustements: aj ?? AJUSTEMENTS_VIDES, historique: [...vus], imposes: fixes(date), lendemain: fixes(ajouterJours(date, 1)),
      });
      jour.repas = jour.repas.map((m) => planifierRestes(m, jour));
    }
    jours.push(jour);
    vus.push(...jour.repas);
  }
  return { jours, preparations };

  /** Place les restes d'un repas cuisiné neuf ; renvoie le repas, marqué de sa préparation si des portions sont placées. */
  function planifierRestes(m: RepasPlanifie, jour: PlanJour): RepasPlanifie {
    const r = recettes.get(m.recetteId);
    const imposeDeja = fixes(jour.date).includes(m);
    if (!ctx.preferences.restes.actif || imposeDeja || m.origine !== 'cuisine' || !CRENEAUX_PRINCIPAUX.includes(m.creneau)
      || !r || r.portionsMax < 2 || m.statut !== 'prevu') return m;
    const fenetre = Math.min(r.conservationJours, ctx.preferences.restes.conservationMaxJours);
    const voulues = Math.min(ctx.preferences.restes.portionsParCuisson, r.portionsMax) - 1;
    const id = `${r.id}@${jour.date}`;
    const limite = ajouterJours(jour.date, fenetre);
    const emporte = ({ d, c }: { d: string; c: Creneau }): boolean =>
      c === 'dejeuner' && ctx.preferences.joursDejeunerEmporte.includes(jourSemaine(d));
    const candidats = e.dates
      .filter((d) => d > jour.date && d <= limite && !joursConserves.has(d))
      .flatMap((d) => CRENEAUX_PRINCIPAUX.map((c) => ({ d, c })))
      .sort((a, b) => Number(!emporte(a)) - Number(!emporte(b)) || a.d.localeCompare(b.d) || rang(a.c) - rang(b.c));
    const portions: RepasPlanifie[] = [];
    for (const { d, c } of candidats) {
      if (portions.length >= voulues) break;
      if (portions.some((p) => p.date === d) || fixes(d).some((x) => x.creneau === c)) continue;
      const p = portionPour(ctx, r, c, d, e.ajustementsParDate[d], id);
      if (!p) continue;
      portions.push(p);
      places.set(d, [...parDate(places, d), p]);
    }
    if (portions.length === 0) return m;
    preparations.push({ id, recetteId: r.id, dateCuisson: jour.date, facteurs: [m.facteur, ...portions.map((p) => p.facteur)], dateLimite: limite });
    return { ...m, preparationId: id };
  }
}

/**
 * « Autre chose » sur une portion (§4.11) : la portion passe sur le prochain repas cuisiné libre
 * (hors préparation) de la fenêtre, sur une date non approvisionnée ; ce repas est remplacé. Le créneau
 * d'origine est alors libéré. Sinon la portion est retirée (perdue) : l'appelant replanifie son créneau.
 */
export function deplacerReste(
  ctx: ContextePlan, h: PlanHorizon, date: string, creneau: Creneau, joursApprovisionnes: ReadonlySet<string>,
): { horizon: PlanHorizon; perdue: boolean } {
  const portion = h.jours.find((j) => j.date === date)?.repas.find((m) => m.creneau === creneau);
  const prep = h.preparations.find((p) => p.id === portion?.preparationId);
  const r = ctx.recettes.find((x) => x.id === portion?.recetteId);
  if (!portion || portion.origine !== 'reste' || !prep || !r) return { horizon: h, perdue: false };

  const memePrep = h.jours.flatMap((j) => j.repas).filter((m) => m.preparationId === prep.id);
  const cible = h.jours
    .flatMap((j) => j.repas)
    .filter((m) => (m.date > date || rang(m.creneau) > rang(creneau)) && m.date <= prep.dateLimite
      && !joursApprovisionnes.has(m.date) && CRENEAUX_PRINCIPAUX.includes(m.creneau)
      && m.origine === 'cuisine' && m.preparationId === undefined && !memePrep.some((x) => x.date === m.date))
    .sort((a, b) => a.date.localeCompare(b.date) || rang(a.creneau) - rang(b.creneau))
    .map((m) => ({ m, p: portionPour(ctx, r, m.creneau, m.date, undefined, prep.id) }))
    .find((x) => x.p !== undefined);

  const facteurs = [...prep.facteurs];
  const i = facteurs.indexOf(portion.facteur);
  const retire = (j: PlanJour): PlanJour => (j.date === date ? { ...j, repas: j.repas.filter((m) => m !== portion) } : j);
  if (!cible?.p) {
    if (i >= 0) facteurs.splice(i, 1);
    return {
      horizon: { jours: h.jours.map(retire), preparations: h.preparations.map((p) => (p.id === prep.id ? { ...p, facteurs } : p)) },
      perdue: true,
    };
  }
  const { m: cuisine, p: nouvelle } = cible;
  if (i >= 0) facteurs[i] = nouvelle.facteur;
  const jours = h.jours.map(retire).map((j) => (j.date === cuisine.date ? { ...j, repas: j.repas.map((m) => (m === cuisine ? nouvelle : m)) } : j));
  return { horizon: { jours, preparations: h.preparations.map((p) => (p.id === prep.id ? { ...p, facteurs } : p)) }, perdue: false };
}
