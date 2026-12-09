import { accompagnementsDe, choisirAccompagnements, interditsDuJour } from './accompagnement.ts';
import { besoinCalorique } from './calories.ts';
import { ajouterJours, ecartJours, jourSemaine } from './dates.ts';
import { construireRepas, planifierJour } from './planificateur.ts';
import type { ContextePlan } from './planificateur.ts';
import { facteurPourCible } from './nutrition.ts';
import { bonusPanier } from './panier.ts';
import { estAutorisee } from './regles.ts';
import { ciblesRepas } from './repartition.ts';
import { AJUSTEMENTS_VIDES, CRENEAUX, CRENEAUX_PRINCIPAUX } from './types.ts';
import type { FenetreCourses } from './semaine.ts';
import { memePlatJourVoisin } from './variete.ts';
import type { AjustementsJour, Creneau, PlanJour, Preparation, Recette, RepasPlanifie } from './types.ts';

export interface EntreeHorizon {
  dates: readonly string[];                                   // consécutives, croissantes
  historique: readonly RepasPlanifie[];                       // repas avant dates[0]
  ajustementsParDate: Readonly<Record<string, AjustementsJour>>;
  conserves: readonly RepasPlanifie[];                         // repas déjà planifiés à garder (voir planifierHorizon)
  preparations: readonly Preparation[];                        // préparations existantes (cuisson dans conserves ou historique)
  joursApprovisionnes?: ReadonlySet<string>;                   // courses faites : jours figés en entier
  semaine?: FenetreCourses;                                    // semaine de courses : panier de la semaine (bonusPanier)
}
/** `avertissements` : ceux de planifierHorizon, qui les renvoie toujours (voir sa JSDoc). */
export interface PlanHorizon { jours: PlanJour[]; preparations: Preparation[]; avertissements?: string[] }

/** Écart minimal, en jours, entre une cuisson et ses restes : jamais le lendemain, au plus tôt le surlendemain. */
export const ECART_MIN_RESTE_JOURS = 2;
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
 * Une portion courte reçoit le meilleur accompagnement (§4.12) hors `interdits` (ceux des autres repas du jour) ; la
 * tolérance et le budget portent alors sur le total.
 */
export function portionPour(
  ctx: ContextePlan, r: Recette, c: Creneau, date: string, aj: AjustementsJour | undefined, prepId: string,
  interdits: ReadonlySet<string> = new Set<string>(),
): RepasPlanifie | undefined {
  const cible = cibleCreneau(ctx, aj, c);
  const raisons = estAutorisee(r, c, date, ctx.preferences, ctx.ingredients, ctx.gout).raisons.filter((x) => x !== 'temps');
  if (cible === undefined || raisons.length > 0) return undefined;
  const plafond = ctx.profil.budgets[c] * BUDGET_PORTION;
  const seul = construireRepas(ctx, r, c, date, facteurPourCible(r, ctx.ingredients, cible), 'reste', prepId);
  const m = choisirAccompagnements(ctx, seul, cible, plafond, interdits)[0] ?? seul;
  return Math.abs(m.nutriments.kcal - cible) <= TOLERANCE_PORTION * cible && m.coutEur <= plafond ? m : undefined;
}

/**
 * Portions par cuisson (cuisson comprise) et fenêtre de conservation de `r`, ou undefined s'il n'y a pas de restes :
 * restes désactivés, recette d'une seule portion, ou fenêtre plus courte que ECART_MIN_RESTE_JOURS.
 */
export function reglesRestes(ctx: ContextePlan, r: Recette): { portions: number; fenetre: number } | undefined {
  const p = ctx.preferences.restes;
  const fenetre = Math.min(r.conservationJours, p.conservationMaxJours);
  if (!p.actif || r.portionsMax < 2 || fenetre < ECART_MIN_RESTE_JOURS) return undefined;
  return { portions: Math.min(p.portionsParCuisson, r.portionsMax), fenetre };
}

/** Vrai si une portion d'une cuisson du jour `cuisson` peut être mangée le jour `d` (au plus tôt J + 2). */
export const resteAutorise = (cuisson: string, d: string): boolean => ecartJours(cuisson, d) >= ECART_MIN_RESTE_JOURS;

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

/**
 * Cuisson qui peut encore placer des portions : lot existant à qui il manque des portions déjà achetées, ou cuisson
 * d'un jour à planifier qui a encore de la place (mode nocturne, C2).
 */
interface Lot {
  cuisson: RepasPlanifie; recette: Recette; id: string | undefined;
  limite: string; capacite: number; portions: RepasPlanifie[]; prolonge: boolean;
}

/**
 * Planifie `dates` (§4.4, §4.11). `historique` : repas avant dates[0], au moins sur la fenêtre de conservation.
 * - Jour approvisionné : figé, il reprend ses repas conservés.
 * - Autre jour : ses repas conservés sont imposés et ses créneaux libres planifiés ; sans créneau libre, il est
 *   repris tel quel, sans relâchements ni avertissements (l'appelant garde ceux déjà enregistrés).
 * - Avant de planifier un jour, par ordre chronologique des cuissons, chaque lot y place une portion s'il le peut
 *   (créneau principal libre, mêmes règles que les nouvelles portions) : une cuisson d'un jour à planifier qui a
 *   moins de min(portionsParCuisson, portionsMax) portions (une cuisson seule devient une préparation), ou une
 *   préparation gardée dont des portions achetées ne sont plus dans les conserves (jour recalculé).
 * - Chaque nouvelle cuisson place ses portions sur les jours suivants, déjeuners emportés d'abord.
 * - Une portion n'est jamais placée le lendemain de sa cuisson : au plus tôt à J + ECART_MIN_RESTE_JOURS, toujours
 *   dans la fenêtre de conservation.
 * - Invariant des jours consécutifs : une portion ne va pas sur un jour d dont la veille, le jour même ou le
 *   lendemain porte déjà la recette (repas actif connu : historique, jours planifiés, conservés, portions placées) ;
 *   deux portions d'une cuisson ne se suivent donc jamais. Une portion sans place n'est pas créée (lot plus petit).
 * Préparations renvoyées : celles d'entrée encore portées par une cuisson des conserves ou de l'historique, facteurs
 * recalculés sur leurs portions présentes, puis les nouvelles, aux identifiants uniques. Un reste conservé dont la
 * préparation n'est pas gardée est écarté et son créneau replanifié, sauf sur un jour approvisionné ou s'il n'est plus
 * prévu : il reste alors en place, statut inchangé, comme repas autonome (origine `cuisine`, sans préparation), comme dans
 * reaffecter (I-1).
 * Avertissements (M-c) : `portions_achetees_perdues:<id>:<n>` quand une préparation gardée d'un lot engagé (cuisson
 * sur un jour approvisionné, mangée ou dans l'historique : ses portions sont achetées) perd n portions faute de place.
 * Semaine de courses (`semaine`) : chaque jour planifié de la fenêtre favorise les ingrédients déjà dans le panier
 * (bonusPanier sur les repas connus des autres jours de la fenêtre : conservés, déjà planifiés ou portions placées).
 */
export function planifierHorizon(ctx: ContextePlan, e: EntreeHorizon): PlanHorizon {
  const recettes = new Map(ctx.recettes.map((r) => [r.id, r]));
  const appro = e.joursApprovisionnes ?? new Set<string>();
  const aPlanifier = new Set(e.dates.filter((d) => !appro.has(d)));
  const cuissons = new Map<string, RepasPlanifie>();
  for (const m of [...e.historique, ...e.conserves]) {
    const id = m.preparationId;
    if (m.origine === 'cuisine' && id !== undefined && !cuissons.has(id)) cuissons.set(id, m);
  }
  const gardees = new Map<string, Preparation>();
  for (const p of e.preparations) if (cuissons.has(p.id) && !gardees.has(p.id)) gardees.set(p.id, p);
  // Un reste non prévu (mangé, mangé ailleurs, désactivé) d'un lot non gardé reste en place, détaché (comme reaffecter) :
  // son créneau, que les ajustements du jour ferment souvent, ne serait jamais replanifié.
  const conserves = e.conserves.flatMap((m): RepasPlanifie[] => {
    if (m.origine !== 'reste' || gardees.has(m.preparationId ?? '')) return [m];
    // Jour approvisionné : le repas reste (courses faites), détaché, quel que soit son statut.
    return m.statut === 'prevu' && !appro.has(m.date) ? [] : [{ ...sansPreparation(m), origine: 'cuisine' }];
  });
  const pris = new Set(gardees.keys());
  const places = new Map<string, RepasPlanifie[]>();
  const placer = (p: RepasPlanifie): void => { places.set(p.date, [...(places.get(p.date) ?? []), p]); };
  const fixes = (d: string): RepasPlanifie[] => [...conserves.filter((m) => m.date === d), ...(places.get(d) ?? [])];
  const connus = [...e.historique, ...conserves];
  const lots = [
    ...[...gardees.keys()].flatMap((id) => cuissons.get(id) ?? []),
    ...conserves.filter((m) => m.origine === 'cuisine' && m.preparationId === undefined && aPlanifier.has(m.date)),
  ].sort(chronologique).flatMap(lotDe);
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
        futurs: conserves.filter((m) => m.date > date), ...bonusSemaine(date),
      });
      jour = { ...plan, repas: plan.repas.map((m) => (imposes.includes(m) ? m : planifierRestes(m, date))) };
    }
    jours.push(jour);
    vus.push(...jour.repas);
  }

  const placees = [...places.values()].flat();
  const facteursDe = (cuisson: RepasPlanifie, id: string): number[] => [cuisson.facteur, ...[...connus, ...placees]
    .filter((m) => m.origine === 'reste' && m.preparationId === id).sort(chronologique).map((m) => m.facteur)];
  const liens = new Map<RepasPlanifie, string>();
  for (const lot of lots.filter((l) => l.prolonge && l.cuisson.preparationId === undefined)) {
    const id = lot.id as string;
    liens.set(lot.cuisson, id);
    const facteurs = facteursDe(lot.cuisson, id);
    nouvelles.push({ id, recetteId: lot.recette.id, dateCuisson: lot.cuisson.date, facteurs, dateLimite: lot.limite });
  }
  const lier = (m: RepasPlanifie): RepasPlanifie => {
    const id = liens.get(m);
    return id === undefined ? m : { ...m, preparationId: id };
  };
  const engage = (c: RepasPlanifie): boolean => appro.has(c.date) || c.statut === 'mange' || e.historique.includes(c);
  const avertissements: string[] = [];
  const recalculees = [...gardees.values()].map((p) => {
    const cuisson = cuissons.get(p.id) as RepasPlanifie;
    const facteurs = facteursDe(cuisson, p.id);
    const perdues = p.facteurs.length - facteurs.length;
    if (engage(cuisson) && perdues > 0) avertissements.push(`portions_achetees_perdues:${p.id}:${perdues}`);
    return { ...p, facteurs };
  });
  return {
    jours: jours.map((j) => (j.repas.some((m) => liens.has(m)) ? { ...j, repas: j.repas.map(lier) } : j)),
    preparations: [...recalculees, ...nouvelles],
    avertissements,
  };

  /** Vrai si la recette est déjà là (repas actif connu) la veille, le jour même ou le lendemain de `d`. */
  function touche(recetteId: string, d: string): boolean {
    return memePlatJourVoisin(recetteId, d, [...vus, ...conserves, ...[...places.values()].flat()], true);
  }

  /** Bonus du panier de la semaine pour un jour de la fenêtre : repas connus des autres jours de la fenêtre. */
  function bonusSemaine(date: string): { bonus?: (r: Recette) => number } {
    const s = e.semaine;
    if (!s || date < s.du || date > s.au) return {};
    const connusSemaine = [...vus, ...conserves, ...[...places.values()].flat()]
      .filter((m) => m.date >= s.du && m.date <= s.au && m.date !== date);
    return { bonus: bonusPanier(ctx, connusSemaine) };
  }

  function lotDe(m: RepasPlanifie): Lot[] {
    const r = recettes.get(m.recetteId);
    const prep = m.preparationId === undefined ? undefined : gardees.get(m.preparationId);
    const regles = r && reglesRestes(ctx, r);
    const portions = prep ? connus.filter((x) => x.origine === 'reste' && x.preparationId === prep.id) : [];
    const extensible = regles !== undefined && aPlanifier.has(m.date) && m.statut === 'prevu'
      && CRENEAUX_PRINCIPAUX.includes(m.creneau);
    const cuite = m.statut === 'prevu' || m.statut === 'mange';
    const capacite = extensible ? regles.portions : (prep?.facteurs.length ?? 0);
    const limite = prep?.dateLimite ?? (regles ? ajouterJours(m.date, regles.fenetre) : m.date);
    if (!r || !cuite || 1 + portions.length >= capacite) return [];
    return [{ cuisson: m, recette: r, id: prep?.id, limite, capacite, portions, prolonge: false }];
  }

  /** Place une portion du lot sur `d` si la cuisson précède `d`, qu'il reste de la place et un créneau principal libre. */
  function prolonger(lot: Lot, d: string, aj: AjustementsJour): void {
    if (!resteAutorise(lot.cuisson.date, d) || d > lot.limite || 1 + lot.portions.length >= lot.capacite) return;
    if (lot.portions.some((p) => p.date === d) || touche(lot.recette.id, d)) return;
    const id = lot.id ?? idPreparation(`${lot.recette.id}@${lot.cuisson.date}`, pris);
    for (const c of CRENEAUX_PRINCIPAUX) {
      if (fixes(d).some((x) => x.creneau === c)) continue;
      const p = portionPour(ctx, lot.recette, c, d, aj, id, accompagnementsDe(fixes(d)));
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
      .filter((d) => resteAutorise(date, d) && d <= limite && aPlanifier.has(d))
      .flatMap((d) => CRENEAUX_PRINCIPAUX.map((c) => ({ d, c })))
      .sort((a, b) => Number(!emporte(a)) - Number(!emporte(b)) || a.d.localeCompare(b.d) || rang(a.c) - rang(b.c));
    const portions: RepasPlanifie[] = [];
    for (const { d, c } of candidats) {
      if (portions.length >= regles.portions - 1) break;
      if (fixes(d).some((x) => x.creneau === c) || touche(r.id, d)) continue;
      const p = portionPour(ctx, r, c, d, e.ajustementsParDate[d], id, accompagnementsDe(fixes(d)));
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
 * préparation) situé après elle dans [dateCuisson + ECART_MIN_RESTE_JOURS, dateLimite], sur une date non approvisionnée et sans autre
 * portion de la même préparation, dont ni la veille, ni le jour même, ni le lendemain ne porte déjà la recette (repas
 * actifs de `h` et de `historique`, hors la portion déplacée et le repas remplacé : jours consécutifs) ; ce repas est
 * remplacé (portionPour : un accompagnement éventuel n'est pris à aucun
 * autre repas du jour cible). Sinon la portion est retirée (perdue) ; si c'était
 * la dernière et que la cuisson est dans `h`, la préparation disparaît et le repas cuisiné perd son preparationId.
 * Si la cuisson n'est pas dans `h` (elle est dans l'historique, NB-1), la préparation reste et chaque repas garde son
 * preparationId. Les portions absentes de `h` (antérieures, dans l'historique) gardent leurs facteurs, en tête.
 * Dans les deux cas le créneau d'origine est libéré : `remplacerDansHorizon` (edition.ts) le replanifie.
 * Lève une Error si le repas n'est pas un reste ou si sa préparation est inconnue.
 */
export function deplacerReste(
  ctx: ContextePlan, h: PlanHorizon, date: string, creneau: Creneau, joursApprovisionnes: ReadonlySet<string>,
  ajustementsParDate: Readonly<Record<string, AjustementsJour>> = {}, historique: readonly RepasPlanifie[] = [],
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
      && resteAutorise(prep.dateCuisson, m.date) && m.date <= prep.dateLimite && !joursApprovisionnes.has(m.date)
      && CRENEAUX_PRINCIPAUX.includes(m.creneau) && m.origine === 'cuisine' && m.preparationId === undefined
      && m.statut === 'prevu' && !autres.some((x) => x.date === m.date)
      && !memePlatJourVoisin(r.id, m.date, [...historique, ...tous].filter((x) => x !== portion && x !== m), true))
    .sort(chronologique)
    .map((m) => ({
      m, p: portionPour(ctx, r, m.creneau, m.date, ajustementsParDate[m.date], prep.id, interditsDuJour(h, m, [m, portion])),
    }))
    .find((x) => x.p !== undefined);

  const nouvelle = cible?.p;
  const remplace = (m: RepasPlanifie): RepasPlanifie | undefined =>
    m === portion ? undefined : m === cible?.m && nouvelle ? nouvelle : m;
  const jours = h.jours.map((j) => ({ ...j, repas: j.repas.flatMap((m) => remplace(m) ?? []) }));
  const portions = jours.flatMap((j) => j.repas).filter((m) => m.preparationId === prep.id && m.origine === 'reste')
    .sort(chronologique);
  const cuissonDansH = tous.some((m) => m.preparationId === prep.id && m.origine === 'cuisine');
  if (portions.length === 0 && absentes === 0 && cuissonDansH) {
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
