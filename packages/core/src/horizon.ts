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
  historique: readonly RepasPlanifie[];                       // repas avant dates[0]
  ajustementsParDate: Readonly<Record<string, AjustementsJour>>;
  conserves: readonly RepasPlanifie[];                         // repas déjà planifiés à garder (voir planifierHorizon)
  preparations: readonly Preparation[];                        // préparations existantes (cuisson dans conserves ou historique)
  joursApprovisionnes?: ReadonlySet<string>;                   // courses faites : jours figés en entier
}
export interface PlanHorizon { jours: PlanJour[]; preparations: Preparation[] }

const TOLERANCE_PORTION = 0.1;
const BUDGET_PORTION = 1.1;
const rang = (c: Creneau): number => CRENEAUX.indexOf(c);
const parCreneau = (ms: readonly RepasPlanifie[]): RepasPlanifie[] => [...ms].sort((a, b) => rang(a.creneau) - rang(b.creneau));

/** Ordre chronologique des repas : date, puis créneau. */
export const chronologique = (a: RepasPlanifie, b: RepasPlanifie): number =>
  a.date.localeCompare(b.date) || rang(a.creneau) - rang(b.creneau);

const cibleCreneau = (ctx: ContextePlan, aj: AjustementsJour | undefined, c: Creneau): number | undefined =>
  ciblesRepas(besoinCalorique(ctx.profil).cible, ctx.profil.repartition, aj ?? AJUSTEMENTS_VIDES).cibles[c];

/**
 * Portion de reste de `r` au créneau `c` de `date` si elle est autorisée, à ±10 % de la cible et dans le budget.
 * Le temps de préparation ne compte pas : une boîte se réchauffe (§4.11, I4) ; toutes les autres règles valent.
 */
export function portionPour(
  ctx: ContextePlan, r: Recette, c: Creneau, date: string, aj: AjustementsJour | undefined, prepId: string,
): RepasPlanifie | undefined {
  const cible = cibleCreneau(ctx, aj, c);
  const raisons = estAutorisee(r, c, date, ctx.preferences, ctx.ingredients, ctx.gout).raisons.filter((x) => x !== 'temps');
  if (cible === undefined || raisons.length > 0) return undefined;
  const m = construireRepas(ctx, r, c, date, facteurPourCible(r, ctx.ingredients, cible), 'reste', prepId);
  const ok = Math.abs(m.nutriments.kcal - cible) <= TOLERANCE_PORTION * cible && m.coutEur <= ctx.profil.budgets[c] * BUDGET_PORTION;
  return ok ? m : undefined;
}

/** Portions par cuisson (cuisson comprise) et fenêtre de conservation de `r`, ou undefined s'il n'y a pas de restes. */
export function reglesRestes(ctx: ContextePlan, r: Recette): { portions: number; fenetre: number } | undefined {
  const p = ctx.preferences.restes;
  if (!p.actif || r.portionsMax < 2) return undefined;
  return { portions: Math.min(p.portionsParCuisson, r.portionsMax), fenetre: Math.min(r.conservationJours, p.conservationMaxJours) };
}

/** Identifiant de préparation libre : `base`, sinon `base#2`, `base#3`… */
export function idPreparation(base: string, pris: ReadonlySet<string>): string {
  let id = base;
  for (let n = 2; pris.has(id); n++) id = `${base}#${n}`;
  return id;
}

/** Créneaux à planifier : actifs dans la répartition, ni désactivés, ni passés, ni mangés ailleurs, ni occupés. */
function creneauxLibres(ctx: ContextePlan, aj: AjustementsJour, occupes: readonly RepasPlanifie[]): Creneau[] {
  return CRENEAUX.filter((c) => ctx.profil.repartition[c] > 0 && !aj.desactives.includes(c) && aj.passes[c] === undefined
    && aj.mangeAilleurs[c] === undefined && !occupes.some((m) => m.creneau === c));
}

/** Cuisson conservée d'un jour non approvisionné, qui peut encore recevoir des portions (mode nocturne, C2). */
interface Lot {
  cuisson: RepasPlanifie; recette: Recette; prep: Preparation | undefined; id: string | undefined;
  limite: string; capacite: number; portions: RepasPlanifie[]; absentes: number; prolonge: boolean;
}

/**
 * Planifie `dates` (§4.4, §4.11).
 * - Jour approvisionné : figé, il reprend ses repas conservés.
 * - Autre jour : ses repas conservés sont imposés et ses créneaux libres planifiés ; sans créneau libre, il est
 *   repris tel quel, sans relâchements ni avertissements (l'appelant garde ceux déjà enregistrés).
 * - Avant de planifier un jour, chaque cuisson conservée d'un jour non approvisionné de `dates` qui a encore de la
 *   place (moins de min(portionsParCuisson, portionsMax) portions, jour dans sa fenêtre) y place une portion, par
 *   ordre chronologique des cuissons ; une cuisson seule devient alors une préparation (mode nocturne).
 * - Chaque nouvelle cuisson place ses portions sur les jours suivants, déjeuners emportés d'abord.
 * Préparations renvoyées : celles d'entrée encore portées par une cuisson des conserves ou de l'historique
 * (prolongées le cas échéant), puis les nouvelles, aux identifiants uniques. Un reste conservé dont la préparation
 * n'est pas gardée est écarté et son créneau replanifié, sauf sur un jour approvisionné.
 */
export function planifierHorizon(ctx: ContextePlan, e: EntreeHorizon): PlanHorizon {
  const recettes = new Map(ctx.recettes.map((r) => [r.id, r]));
  const appro = e.joursApprovisionnes ?? new Set<string>();
  const aPlanifier = new Set(e.dates.filter((d) => !appro.has(d)));
  const portees = new Set([...e.historique, ...e.conserves]
    .flatMap((m) => (m.origine === 'cuisine' && m.preparationId !== undefined ? [m.preparationId] : [])));
  const gardees = new Map<string, Preparation>();
  for (const p of e.preparations) if (portees.has(p.id) && !gardees.has(p.id)) gardees.set(p.id, p);
  const conserves = e.conserves.filter((m) => m.origine !== 'reste' || appro.has(m.date) || gardees.has(m.preparationId ?? ''));
  const pris = new Set(gardees.keys());
  const places = new Map<string, RepasPlanifie[]>();
  const placer = (p: RepasPlanifie): void => { places.set(p.date, [...(places.get(p.date) ?? []), p]); };
  const fixes = (d: string): RepasPlanifie[] => [...conserves.filter((m) => m.date === d), ...(places.get(d) ?? [])];
  const connus = [...e.historique, ...conserves];
  const lots = conserves
    .filter((m) => m.origine === 'cuisine' && m.statut === 'prevu' && CRENEAUX_PRINCIPAUX.includes(m.creneau) && aPlanifier.has(m.date))
    .sort(chronologique).flatMap(lotDe);
  const nouvelles: Preparation[] = [];
  const jours: PlanJour[] = [];
  const vus: RepasPlanifie[] = [...e.historique];

  for (const date of e.dates) {
    const aj = e.ajustementsParDate[date] ?? AJUSTEMENTS_VIDES;
    if (aPlanifier.has(date)) for (const lot of lots) prolonger(lot, date, aj);
    const imposes = fixes(date);
    let jour: PlanJour;
    if (!aPlanifier.has(date) || creneauxLibres(ctx, aj, imposes).length === 0) {
      const cibles = ciblesRepas(besoinCalorique(ctx.profil).cible, ctx.profil.repartition, aj);
      jour = { date, cibles, repas: parCreneau(imposes), relachements: [], avertissements: [] };
    } else {
      const plan = planifierJour(ctx, {
        date, ajustements: aj, historique: [...vus], imposes, lendemain: fixes(ajouterJours(date, 1)),
        futurs: conserves.filter((m) => m.date > date),
      });
      jour = { ...plan, repas: plan.repas.map((m) => (imposes.includes(m) ? m : planifierRestes(m, date))) };
    }
    jours.push(jour);
    vus.push(...jour.repas);
  }

  const liens = new Map<RepasPlanifie, string>();
  const prolongees = new Map<string, Preparation>();
  for (const lot of lots.filter((l) => l.prolonge)) {
    const id = lot.id as string;
    const anciens = lot.prep?.facteurs.slice(1, 1 + lot.absentes) ?? [];
    const facteurs = [lot.cuisson.facteur, ...anciens, ...[...lot.portions].sort(chronologique).map((p) => p.facteur)];
    if (lot.prep) prolongees.set(id, { ...lot.prep, facteurs });
    else {
      liens.set(lot.cuisson, id);
      nouvelles.push({ id, recetteId: lot.recette.id, dateCuisson: lot.cuisson.date, facteurs, dateLimite: lot.limite });
    }
  }
  const lier = (m: RepasPlanifie): RepasPlanifie => {
    const id = liens.get(m);
    return id === undefined ? m : { ...m, preparationId: id };
  };
  return {
    jours: jours.map((j) => (j.repas.some((m) => liens.has(m)) ? { ...j, repas: j.repas.map(lier) } : j)),
    preparations: [...[...gardees.values()].map((p) => prolongees.get(p.id) ?? p), ...nouvelles],
  };

  function lotDe(m: RepasPlanifie): Lot[] {
    const r = recettes.get(m.recetteId);
    const regles = r && reglesRestes(ctx, r);
    const prep = m.preparationId === undefined ? undefined : gardees.get(m.preparationId);
    if (!r || !regles || (m.preparationId !== undefined && !prep)) return [];
    const portions = prep ? connus.filter((x) => x.origine === 'reste' && x.preparationId === prep.id) : [];
    return [{
      cuisson: m, recette: r, prep, id: prep?.id, limite: prep?.dateLimite ?? ajouterJours(m.date, regles.fenetre),
      capacite: regles.portions, portions, absentes: prep ? Math.max(0, prep.facteurs.length - 1 - portions.length) : 0,
      prolonge: false,
    }];
  }

  /** Place une portion du lot sur `d` si la cuisson précède `d`, qu'il reste de la place et un créneau principal libre. */
  function prolonger(lot: Lot, d: string, aj: AjustementsJour): void {
    if (lot.cuisson.date >= d || d > lot.limite || 1 + lot.absentes + lot.portions.length >= lot.capacite) return;
    if (lot.portions.some((p) => p.date === d)) return;
    const id = lot.id ?? idPreparation(`${lot.recette.id}@${lot.cuisson.date}`, pris);
    for (const c of CRENEAUX_PRINCIPAUX) {
      if (fixes(d).some((x) => x.creneau === c)) continue;
      const p = portionPour(ctx, lot.recette, c, d, aj, id);
      if (!p) continue;
      lot.id = id;
      lot.prolonge = true;
      lot.portions.push(p);
      pris.add(id);
      placer(p);
      return;
    }
  }

  /** Place les restes d'un repas cuisiné neuf ; renvoie le repas, marqué de sa préparation si des portions sont placées. */
  function planifierRestes(m: RepasPlanifie, date: string): RepasPlanifie {
    const r = recettes.get(m.recetteId);
    const regles = r && reglesRestes(ctx, r);
    if (!r || !regles || m.origine !== 'cuisine' || !CRENEAUX_PRINCIPAUX.includes(m.creneau) || m.statut !== 'prevu') return m;
    const id = idPreparation(`${r.id}@${date}`, pris);
    const limite = ajouterJours(date, regles.fenetre);
    const emporte = ({ d, c }: { d: string; c: Creneau }): boolean =>
      c === 'dejeuner' && ctx.preferences.joursDejeunerEmporte.includes(jourSemaine(d));
    const candidats = e.dates
      .filter((d) => d > date && d <= limite && aPlanifier.has(d))
      .flatMap((d) => CRENEAUX_PRINCIPAUX.map((c) => ({ d, c })))
      .sort((a, b) => Number(!emporte(a)) - Number(!emporte(b)) || a.d.localeCompare(b.d) || rang(a.c) - rang(b.c));
    const portions: RepasPlanifie[] = [];
    for (const { d, c } of candidats) {
      if (portions.length >= regles.portions - 1) break;
      if (portions.some((p) => p.date === d) || fixes(d).some((x) => x.creneau === c)) continue;
      const p = portionPour(ctx, r, c, d, e.ajustementsParDate[d], id);
      if (!p) continue;
      portions.push(p);
      placer(p);
    }
    if (portions.length === 0) return m;
    pris.add(id);
    const facteurs = [m.facteur, ...portions.sort(chronologique).map((p) => p.facteur)];
    nouvelles.push({ id, recetteId: r.id, dateCuisson: date, facteurs, dateLimite: limite });
    return { ...m, preparationId: id };
  }
}

/**
 * « Autre chose » sur une portion (§4.11) : la portion passe sur le prochain repas cuisiné libre (hors
 * préparation) situé après elle dans ]dateCuisson, dateLimite], sur une date non approvisionnée et sans autre
 * portion de la même préparation ; ce repas est remplacé. Sinon la portion est retirée (perdue) ; si c'était
 * la dernière, la préparation disparaît et le repas cuisiné perd son preparationId. Les portions absentes de `h`
 * (antérieures, dans l'historique) gardent leurs facteurs, en tête.
 * Dans les deux cas le créneau d'origine est libéré : `remplacerDansHorizon` (edition.ts) le replanifie.
 * Lève une Error si le repas n'est pas un reste ou si sa préparation est inconnue.
 */
export function deplacerReste(
  ctx: ContextePlan, h: PlanHorizon, date: string, creneau: Creneau, joursApprovisionnes: ReadonlySet<string>,
  ajustementsParDate: Readonly<Record<string, AjustementsJour>> = {},
): { horizon: PlanHorizon; perdue: boolean } {
  const tous = h.jours.flatMap((j) => j.repas);
  const portion = tous.find((m) => m.date === date && m.creneau === creneau);
  const prep = h.preparations.find((p) => p.id === portion?.preparationId);
  const r = ctx.recettes.find((x) => x.id === portion?.recetteId);
  if (!portion || portion.origine !== 'reste' || !prep || !r) {
    throw new Error(`deplacerReste : ${date} ${creneau} n'est pas un reste d'une préparation connue`);
  }
  const autres = tous.filter((m) => m.preparationId === prep.id && m !== portion);
  const absentes = Math.max(0, prep.facteurs.length - 2 - autres.filter((m) => m.origine === 'reste').length);
  const cible = tous
    .filter((m) => (m.date > date || (m.date === date && rang(m.creneau) > rang(creneau)))
      && m.date > prep.dateCuisson && m.date <= prep.dateLimite && !joursApprovisionnes.has(m.date)
      && CRENEAUX_PRINCIPAUX.includes(m.creneau) && m.origine === 'cuisine' && m.preparationId === undefined
      && m.statut === 'prevu' && !autres.some((x) => x.date === m.date))
    .sort(chronologique)
    .map((m) => ({ m, p: portionPour(ctx, r, m.creneau, m.date, ajustementsParDate[m.date], prep.id) }))
    .find((x) => x.p !== undefined);

  const nouvelle = cible?.p;
  const remplace = (m: RepasPlanifie): RepasPlanifie | undefined =>
    m === portion ? undefined : m === cible?.m && nouvelle ? nouvelle : m;
  const jours = h.jours.map((j) => ({ ...j, repas: j.repas.flatMap((m) => remplace(m) ?? []) }));
  const portions = jours.flatMap((j) => j.repas).filter((m) => m.preparationId === prep.id && m.origine === 'reste')
    .sort(chronologique);
  if (portions.length === 0 && absentes === 0) {
    return {
      horizon: {
        jours: jours.map((j) => ({ ...j, repas: j.repas.map((m) => (m.preparationId === prep.id ? sansPreparation(m) : m)) })),
        preparations: h.preparations.filter((p) => p !== prep),
      },
      perdue: true,
    };
  }
  const facteurs = [prep.facteurs[0] ?? 1, ...prep.facteurs.slice(1, 1 + absentes), ...portions.map((m) => m.facteur)];
  return {
    horizon: { jours, preparations: h.preparations.map((p) => (p === prep ? { ...p, facteurs } : p)) },
    perdue: nouvelle === undefined,
  };
}

/** Le repas sans son preparationId. */
export function sansPreparation(m: RepasPlanifie): RepasPlanifie {
  const { preparationId: _omis, ...reste } = m;
  return reste;
}
