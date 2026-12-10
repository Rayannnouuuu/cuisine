import { accompagnementsModifies, interditsDuJour } from './accompagnement.ts';
import { ajouterJours } from './dates.ts';
import { chronologique, deplacerReste, idPreparation, portionPour, reglesRestes, resteAutorise, sansPreparation } from './horizon.ts';
import type { PlanHorizon } from './horizon.ts';
import { bonusPanier } from './panier.ts';
import { planifierJour } from './planificateur.ts';
import type { ContextePlan } from './planificateur.ts';
import { achatsEnPlus, bonusAchetes, reajusterJour, unionRelachements } from './remplacement.ts';
import type { FenetreCourses } from './semaine.ts';
import { AJUSTEMENTS_VIDES, CRENEAUX, CRENEAUX_PRINCIPAUX } from './types.ts';
import { memePlatJourVoisin } from './variete.ts';
import type { AjustementsJour, Creneau, PlanJour, Preparation, Recette, RepasPlanifie, StatutRepas } from './types.ts';

/*
 * Édition d'un horizon planifié, consciente des restes (§4.4, §4.6, §4.11) : « Autre chose », « Régénérer »,
 * « Mangé ailleurs » / « Désactiver » / « Mangé ». Contrairement à remplacerRepas / regenererJour (jour isolé),
 * ces opérations gardent les préparations cohérentes (verifierHorizon) : une cuisson remplacée emporte son lot,
 * dont les portions sont recuisinées avec la nouvelle recette ou replanifiées une à une.
 * Avertissements de l'opération : `repas_non_modifiable:<creneau>` (repas non prévu, horizon inchangé),
 * `aucune_recette:<creneau>` (rien ne convient, horizon inchangé), `reste_perdu:<date>:<creneau>`,
 * `restes_replanifies:<n>` (n créneaux de portions replanifiés sans le lot). Ceux de chaque jour restent dans son
 * PlanJour. Les ingrédients achetés ne valent que sur les jours approvisionnés : bonus de score et `achatsEnPlus`
 * (nouvelles recettes et accompagnements ajoutés ou changés de ces jours, ordre des lignes, sans doublon). Un jour
 * non approvisionné de la semaine de courses (`semaine`) favorise le panier de la semaine (bonusPanier).
 * `h` doit contenir **tous** les jours planifiés postérieurs à `historique` (M-d) : les opérations ne voient que les
 * repas de `h` et de l'historique, et les portions situées après le dernier jour de `h` deviendraient orphelines.
 */

export interface OptionsEdition {
  ingredientsAchetes?: ReadonlySet<string>;                        // achats déjà faits
  ajustementsParDate?: Readonly<Record<string, AjustementsJour>>; // ajustements enregistrés de chaque jour (R15)
  joursApprovisionnes?: ReadonlySet<string>;
  semaine?: FenetreCourses;                                        // semaine de courses ouverte (panier de la semaine)
}
export interface ResultatEdition { horizon: PlanHorizon; achatsEnPlus: string[]; avertissements: string[] }

/** État d'une opération : horizon courant, repas créés ou d'accompagnement changé (achats en plus), avertissements. */
interface Etat {
  ctx: ContextePlan; options: OptionsEdition; appro: ReadonlySet<string>; historique: readonly RepasPlanifie[];
  h: PlanHorizon; crees: RepasPlanifie[]; avertissements: string[];
}

const rang = (c: Creneau): number => CRENEAUX.indexOf(c);

/** Repas de l'historique hors des dates de l'horizon. */
function anterieurs(h: PlanHorizon, historique: readonly RepasPlanifie[]): RepasPlanifie[] {
  const dates = new Set(h.jours.map((j) => j.date));
  return historique.filter((m) => !dates.has(m.date));
}

/** Repas de l'horizon et de l'historique (hors dates de l'horizon), par ordre chronologique. */
function tousLesRepas(h: PlanHorizon, historique: readonly RepasPlanifie[]): RepasPlanifie[] {
  return [...anterieurs(h, historique), ...h.jours.flatMap((j) => j.repas)].sort(chronologique);
}

function jourDe(h: PlanHorizon, date: string): PlanJour {
  const jour = h.jours.find((j) => j.date === date);
  if (!jour) throw new Error(`édition : le jour ${date} n'est pas dans l'horizon`);
  return jour;
}

const inchange = (h: PlanHorizon, avertissements: string[]): ResultatEdition => (
  { horizon: h, achatsEnPlus: [], avertissements }
);

function demarrer(ctx: ContextePlan, h: PlanHorizon, historique: readonly RepasPlanifie[], options: OptionsEdition): Etat {
  return {
    ctx, options, appro: options.joursApprovisionnes ?? new Set(), historique: anterieurs(h, historique),
    h, crees: [], avertissements: [],
  };
}

function resultat(e: Etat): ResultatEdition {
  const achetes = e.options.ingredientsAchetes;
  const achats = achetes ? achatsEnPlus(e.ctx, e.crees.filter((m) => e.appro.has(m.date)), achetes) : [];
  return { horizon: e.h, achatsEnPlus: achats, avertissements: e.avertissements };
}

const ajustements = (e: Etat, date: string): AjustementsJour => e.options.ajustementsParDate?.[date] ?? AJUSTEMENTS_VIDES;

function majJour(e: Etat, jour: PlanJour): void {
  e.h = { ...e.h, jours: e.h.jours.map((j) => (j.date === jour.date ? jour : j)) };
}

/** Bonus de score de `date` : ingrédients achetés sur un jour approvisionné, sinon panier de la semaine de courses. */
function bonusDuJour(e: Etat, date: string): ((r: Recette) => number) | undefined {
  const achetes = e.options.ingredientsAchetes;
  if (e.appro.has(date)) return achetes ? bonusAchetes(e.ctx, achetes) : undefined;
  const s = e.options.semaine;
  if (!s || date < s.du || date > s.au) return undefined;
  return bonusPanier(e.ctx, e.h.jours.filter((j) => j.date >= s.du && j.date <= s.au && j.date !== date).flatMap((j) => j.repas));
}

/**
 * Replanifie les créneaux `liberes` de `date` (et tout autre créneau vide du jour) avec planifierJour : autres repas
 * imposés, recettes `exclues` écartées, variété face au passé et aux jours suivants de l'horizon (I2), bonus des
 * ingrédients achetés sur un jour approvisionné, sinon du panier de la semaine (repas des autres jours de la
 * fenêtre). Les relâchements déjà signalés du jour restent (M1). Renvoie les repas créés.
 */
function replanifier(e: Etat, date: string, liberes: readonly Creneau[], exclues: readonly string[]): RepasPlanifie[] {
  const jour = jourDe(e.h, date);
  const imposes = jour.repas.filter((m) => !liberes.includes(m.creneau));
  const bonus = bonusDuJour(e, date);
  const plan = planifierJour({ ...e.ctx, gout: { ...e.ctx.gout, exclues: [...e.ctx.gout.exclues, ...exclues] } }, {
    date, ajustements: ajustements(e, date), imposes,
    historique: [...e.historique, ...e.h.jours.filter((j) => j.date < date).flatMap((j) => j.repas)],
    futurs: e.h.jours.filter((j) => j.date > date).flatMap((j) => j.repas),
    lendemain: e.h.jours.find((j) => j.date === ajouterJours(date, 1))?.repas ?? [],
    ...(bonus ? { bonus } : {}),
  });
  majJour(e, { ...plan, relachements: unionRelachements(jour.relachements, plan.relachements) });
  const crees = plan.repas.filter((m) => !imposes.includes(m));
  e.crees.push(...crees);
  return crees;
}

/**
 * La cuisson du lot `prepId` est remplacée par `nouveau`, ou n'a pas lieu (`nouveau` absent). Ses portions prévues
 * sur des jours non approvisionnés sont recuisinées avec la nouvelle recette quand elle s'y prête, que sa cuisson
 * n'est pas sur un jour approvisionné et que le créneau l'accepte (mêmes règles que l'horizon, I4, jamais le
 * lendemain de la cuisson, jamais à côté de la nouvelle recette : ni la veille, ni le jour même, ni le lendemain
 * n'en portent déjà un repas actif, autres portions recuisinées comprises) ; les autres
 * créneaux de portions sont replanifiés un à un (`restes_replanifies:<n>`). Une portion non prévue (désactivée,
 * mangée ailleurs) se détache du lot. L'ancienne préparation disparaît.
 */
function reaffecter(e: Etat, prepId: string, nouveau: RepasPlanifie | undefined): void {
  const ancienne = e.h.preparations.find((p) => p.id === prepId);
  const portions = e.h.jours.flatMap((j) => j.repas).filter((m) => m.preparationId === prepId && m.origine === 'reste')
    .sort(chronologique);
  const r = nouveau && e.ctx.recettes.find((x) => x.id === nouveau.recetteId);
  const regles = r && nouveau && !e.appro.has(nouveau.date) && CRENEAUX_PRINCIPAUX.includes(nouveau.creneau)
    ? reglesRestes(e.ctx, r) : undefined;
  const autresIds = new Set(e.h.preparations.filter((p) => p.id !== prepId).map((p) => p.id));
  const id = r && nouveau ? idPreparation(`${r.id}@${nouveau.date}`, autresIds) : '';
  const limite = nouveau && regles ? ajouterJours(nouveau.date, regles.fenetre) : '';
  const lot: RepasPlanifie[] = [];
  const aReplanifier: RepasPlanifie[] = [];
  const devient = new Map<RepasPlanifie, RepasPlanifie | undefined>();
  for (const p of portions) {
    if (p.statut !== 'prevu') {
      devient.set(p, { ...sansPreparation(p), origine: 'cuisine' });
      continue;
    }
    const accepte = r && regles && nouveau && resteAutorise(nouveau.date, p.date) && p.date <= limite && !e.appro.has(p.date)
      && lot.length < regles.portions - 1
      && !memePlatJourVoisin(r.id, p.date, [...tousLesRepas(e.h, e.historique).filter((x) => x !== p), ...lot], true);
    const q = accepte ? portionPour(e.ctx, r, p.creneau, p.date, ajustements(e, p.date), id, interditsDuJour(e.h, p)) : undefined;
    devient.set(p, q);
    if (q) lot.push(q);
    else aReplanifier.push(p);
  }
  const cuisson = nouveau && lot.length > 0 ? { ...nouveau, preparationId: id } : nouveau;
  const remplacer = (m: RepasPlanifie): RepasPlanifie[] => {
    if (devient.has(m)) return [devient.get(m)].flatMap((x) => x ?? []);
    if (m === nouveau && cuisson) return [cuisson];
    return [m.preparationId === prepId ? sansPreparation(m) : m];
  };
  const facteurs = nouveau ? [nouveau.facteur, ...lot.map((m) => m.facteur)] : [];
  const nouvelle: Preparation[] = r && nouveau && lot.length > 0
    ? [{ id, recetteId: r.id, dateCuisson: nouveau.date, facteurs, dateLimite: limite }]
    : [];
  e.h = {
    jours: e.h.jours.map((j) => ({ ...j, repas: j.repas.flatMap(remplacer) })),
    preparations: [...e.h.preparations.filter((p) => p.id !== prepId), ...nouvelle],
  };
  for (const p of aReplanifier) replanifier(e, p.date, [p.creneau], [ancienne?.recetteId ?? p.recetteId]);
  if (aReplanifier.length > 0) e.avertissements.push(`restes_replanifies:${aReplanifier.length}`);
}

/**
 * « Autre chose » sur un repas d'un horizon (§4.4, §4.11). Un reste est d'abord déplacé (deplacerReste) ou perdu
 * (`reste_perdu:<date>:<creneau>`) ; le créneau libéré, un créneau vide ou un reste orphelin (préparation inconnue)
 * reçoit une nouvelle cuisson. Une cuisson
 * remplacée qui nourrissait un lot l'emporte (voir reaffecter). Statut ≠ prévu : `repas_non_modifiable` (R16).
 * Lève une Error si la date n'est pas dans l'horizon.
 */
export function remplacerDansHorizon(
  ctx: ContextePlan, h: PlanHorizon, date: string, creneau: Creneau, historique: readonly RepasPlanifie[],
  options: OptionsEdition = {},
): ResultatEdition {
  const actuel = jourDe(h, date).repas.find((m) => m.creneau === creneau);
  if (actuel && actuel.statut !== 'prevu') return inchange(h, [`repas_non_modifiable:${creneau}`]);
  const e = demarrer(ctx, h, historique, options);
  if (actuel?.origine === 'reste' && h.preparations.some((p) => p.id === actuel.preparationId)) {
    const { horizon, perdue } = deplacerReste(ctx, h, date, creneau, e.appro, options.ajustementsParDate, e.historique);
    e.h = horizon;
    if (perdue) e.avertissements.push(`reste_perdu:${date}:${creneau}`);
  }
  const nouveau = replanifier(e, date, [creneau], actuel ? [actuel.recetteId] : []).find((m) => m.creneau === creneau);
  if (!nouveau) return inchange(h, [`aucune_recette:${creneau}`]);
  if (actuel?.origine === 'cuisine' && actuel.preparationId !== undefined) reaffecter(e, actuel.preparationId, nouveau);
  return resultat(e);
}

/**
 * « Régénérer » un jour d'un horizon (§4.4, §4.6) : ses repas cuisinés prévus sont replanifiés sans leurs recettes
 * actuelles ; les lots qu'ils nourrissaient suivent leur nouvelle cuisson (voir reaffecter). Un créneau resté sans
 * recette garde son repas d'origine, et son lot. Lève une Error si la date n'est pas dans l'horizon.
 */
export function regenererJourDansHorizon(
  ctx: ContextePlan, h: PlanHorizon, date: string, historique: readonly RepasPlanifie[], options: OptionsEdition = {},
): ResultatEdition {
  const libres = jourDe(h, date).repas.filter((m) => m.origine === 'cuisine' && m.statut === 'prevu');
  if (libres.length === 0) return inchange(h, []);
  const e = demarrer(ctx, h, historique, options);
  const crees = replanifier(e, date, libres.map((m) => m.creneau), libres.map((m) => m.recetteId));
  const manquants = libres.filter((m) => !crees.some((n) => n.creneau === m.creneau));
  if (manquants.length > 0) {
    const jour = jourDe(e.h, date);
    majJour(e, { ...jour, repas: [...jour.repas, ...manquants].sort((a, b) => rang(a.creneau) - rang(b.creneau)) });
  }
  for (const m of libres) {
    const nouveau = crees.find((n) => n.creneau === m.creneau);
    if (m.preparationId !== undefined && nouveau) reaffecter(e, m.preparationId, nouveau);
  }
  return resultat(e);
}

/**
 * Change le statut d'un repas (« Mangé », « Mangé ailleurs », « Désactiver »). Si une cuisson qui nourrissait un lot
 * est mangée ailleurs ou désactivée, personne ne cuisine le lot : ses portions prévues sont replanifiées et la
 * préparation disparaît. Un reste ne change que de statut (la boîte reste cuisinée). Le rééquilibrage des autres
 * repas du jour (§5.2) suit les nouveaux ajustements : reajusterJourDansHorizon ou regenererJourDansHorizon.
 * Lève une Error si le créneau est vide ou la date hors de l'horizon.
 */
export function changerStatutRepas(
  ctx: ContextePlan, h: PlanHorizon, date: string, creneau: Creneau, statut: StatutRepas,
  historique: readonly RepasPlanifie[], options: OptionsEdition = {},
): ResultatEdition {
  const jour = jourDe(h, date);
  const m = jour.repas.find((x) => x.creneau === creneau);
  if (!m) throw new Error(`changerStatutRepas : aucun repas au créneau ${creneau} du ${date}`);
  if (m.statut === statut) return inchange(h, []);
  const e = demarrer(ctx, h, historique, options);
  majJour(e, { ...jour, repas: jour.repas.map((x) => (x === m ? { ...m, statut } : x)) });
  const cuisinait = m.statut === 'prevu' || m.statut === 'mange';
  if (m.origine === 'cuisine' && m.preparationId !== undefined && cuisinait && statut !== 'mange') {
    reaffecter(e, m.preparationId, undefined);
  }
  return resultat(e);
}

/**
 * Lots déjà cuisinés (M-b) : cuisson mangée, ou dans l'historique antérieur à `h` sans être mangée ailleurs ni
 * désactivée. Leurs boîtes ne changent plus de taille.
 */
export function preparationsCuisinees(h: PlanHorizon, historique: readonly RepasPlanifie[]): Set<string> {
  const cuites = [
    ...h.jours.flatMap((j) => j.repas).filter((m) => m.statut === 'mange'),
    ...anterieurs(h, historique).filter((m) => m.statut !== 'mange_ailleurs' && m.statut !== 'desactive'),
  ];
  return new Set(cuites.flatMap((m) => (m.origine === 'cuisine' && m.preparationId !== undefined ? [m.preparationId] : [])));
}

/**
 * Mêmes recettes, portions recalculées (reajusterJour) pour un jour de l'horizon, avec ses ajustements enregistrés ;
 * les facteurs des préparations touchées suivent (les portions absentes de l'horizon et de l'historique gardent les
 * leurs, en tête). Les restes d'un lot déjà cuisiné (preparationsCuisinees) gardent leur taille, et les facteurs de
 * sa préparation ne sont pas réécrits (M-b). Lève une Error si la date n'est pas dans l'horizon.
 */
export function reajusterJourDansHorizon(
  ctx: ContextePlan, h: PlanHorizon, date: string, historique: readonly RepasPlanifie[], options: OptionsEdition = {},
): ResultatEdition {
  const e = demarrer(ctx, h, historique, options);
  const figees = preparationsCuisinees(h, historique);
  const jour = reajusterJour(ctx, jourDe(h, date), ajustements(e, date), figees);
  majJour(e, jour);
  e.crees.push(...accompagnementsModifies(jourDe(h, date).repas, jour.repas)); // §4.12 : à acheter si approvisionné
  const connus = tousLesRepas(e.h, e.historique);
  const touchees = new Set(jour.repas.flatMap((m) => (
    m.preparationId === undefined || figees.has(m.preparationId) ? [] : [m.preparationId]
  )));
  const facteurs = (p: Preparation): number[] => {
    const liees = connus.filter((m) => m.preparationId === p.id);
    const portions = liees.filter((m) => m.origine === 'reste');
    const absentes = Math.max(0, p.facteurs.length - 1 - portions.length);
    const cuisson = liees.find((m) => m.origine === 'cuisine')?.facteur ?? p.facteurs[0] ?? 1;
    return [cuisson, ...p.facteurs.slice(1, 1 + absentes), ...portions.map((m) => m.facteur)];
  };
  e.h = { ...e.h, preparations: e.h.preparations.map((p) => (touchees.has(p.id) ? { ...p, facteurs: facteurs(p) } : p)) };
  return resultat(e);
}

/**
 * Invariants des restes d'un horizon (liste vide = cohérent). `historique` : repas antérieurs, où peuvent se
 * trouver une cuisson ou des portions. Codes : `preparation_en_double:<id>`, `reste_orphelin:<date>:<creneau>`,
 * `cuisson_sans_preparation:<date>:<creneau>`, `preparation_orpheline:<id>` (aucune cuisson ne la porte),
 * `cuissons_multiples:<id>`, `cuisson_incoherente:<id>` (date ou recette), `meme_jour:<id>:<date>`,
 * `portion_incoherente:<id>:<date>` (recette), `portion_hors_fenetre:<id>:<date>` (hors [dateCuisson + 2, dateLimite] :
 * jamais le jour de la cuisson ni le lendemain, ECART_MIN_RESTE_JOURS),
 * `facteurs_incoherents:<id>` (facteurs ≠ [cuisson, …portions par ordre chronologique]), `lot_non_cuisine:<id>`
 * (cuisson mangée ailleurs ou désactivée alors qu'une portion est encore prévue, M-a),
 * `meme_plat_jours_consecutifs:<recetteId>:<date>` (la recette figure parmi les repas actifs de `date` et de la veille,
 * cuisson ou reste, tout créneau, et l'un des deux est encore prévu dans `h` : deux repas figés — historique, mangés —
 * ne sont pas signalés ; un repas mangé ailleurs ou désactivé ne compte pas), `meme_plat_meme_jour:<recetteId>:<date>`
 * (deux repas actifs de la recette le même jour, cuisson ou reste, dont un encore prévu dans `h`).
 */
export function verifierHorizon(h: PlanHorizon, historique: readonly RepasPlanifie[] = []): string[] {
  const erreurs: string[] = [];
  const preps = new Map<string, Preparation>();
  for (const p of h.preparations) {
    if (preps.has(p.id)) erreurs.push(`preparation_en_double:${p.id}`);
    else preps.set(p.id, p);
  }
  const tous = tousLesRepas(h, historique);
  for (const m of tous) {
    const connue = m.preparationId !== undefined && preps.has(m.preparationId);
    if (m.origine === 'reste' && !connue) erreurs.push(`reste_orphelin:${m.date}:${m.creneau}`);
    if (m.origine === 'cuisine' && m.preparationId !== undefined && !connue) {
      erreurs.push(`cuisson_sans_preparation:${m.date}:${m.creneau}`);
    }
  }
  for (const p of preps.values()) {
    const liees = tous.filter((m) => m.preparationId === p.id);
    const cuissons = liees.filter((m) => m.origine === 'cuisine');
    const [cuisson] = cuissons;
    if (!cuisson) erreurs.push(`preparation_orpheline:${p.id}`);
    else if (cuissons.length > 1) erreurs.push(`cuissons_multiples:${p.id}`);
    else if (cuisson.date !== p.dateCuisson || cuisson.recetteId !== p.recetteId) erreurs.push(`cuisson_incoherente:${p.id}`);
    for (const d of new Set(liees.map((m) => m.date))) {
      if (liees.filter((m) => m.date === d).length > 1) erreurs.push(`meme_jour:${p.id}:${d}`);
    }
    const portions = liees.filter((m) => m.origine === 'reste');
    for (const m of portions) {
      if (m.recetteId !== p.recetteId) erreurs.push(`portion_incoherente:${p.id}:${m.date}`);
      if (!resteAutorise(p.dateCuisson, m.date) || m.date > p.dateLimite) erreurs.push(`portion_hors_fenetre:${p.id}:${m.date}`);
    }
    const nonCuisine = cuisson?.statut === 'mange_ailleurs' || cuisson?.statut === 'desactive';
    if (nonCuisine && portions.some((m) => m.statut === 'prevu')) erreurs.push(`lot_non_cuisine:${p.id}`);
    const attendus = [cuisson?.facteur ?? p.facteurs[0], ...portions.map((m) => m.facteur)];
    if (attendus.length !== p.facteurs.length || attendus.some((f, i) => f !== p.facteurs[i])) {
      erreurs.push(`facteurs_incoherents:${p.id}`);
    }
  }
  const actifs = tous.filter((m) => m.statut !== 'mange_ailleurs' && m.statut !== 'desactive');
  const prevus = new Set(h.jours.flatMap((j) => j.repas).filter((m) => m.statut === 'prevu'));
  const consecutifs = new Set<string>();
  for (const m of actifs) {
    const memeJour = actifs.filter((x) => x !== m && x.recetteId === m.recetteId && x.date === m.date);
    if (memeJour.length > 0 && (prevus.has(m) || memeJour.some((x) => prevus.has(x)))) {
      consecutifs.add(`meme_plat_meme_jour:${m.recetteId}:${m.date}`);
    }
    const veille = actifs.filter((x) => x.recetteId === m.recetteId && x.date === ajouterJours(m.date, -1));
    if (veille.length > 0 && (prevus.has(m) || veille.some((x) => prevus.has(x)))) {
      consecutifs.add(`meme_plat_jours_consecutifs:${m.recetteId}:${m.date}`);
    }
  }
  return [...erreurs, ...consecutifs];
}

/** Sérialisation canonique (clés triées, propriétés undefined omises) : deux valeurs égales donnent la même chaîne. */
const canonique = (v: unknown): string => JSON.stringify(v, (_cle, x: unknown) => (
  x !== null && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : x
));
const repasCanoniques = (j: PlanJour): string => canonique([...j.repas].sort((a, b) => rang(a.creneau) - rang(b.creneau)));

/**
 * Après une replanification (nuit, changement de réglages), garde les jours qui n'ont pas changé (M-e) :
 * repas ET `cibles` structurellement égaux → le jour d'`avant` lui-même, avec ses relâchements et avertissements
 * enregistrés (C3 : des cibles changées rendraient ses `cibles` et ses avertissements `journee_*` périmés).
 * Un jour dont les repas ou les cibles ont changé est celui d'`apres`, ses relâchements unis à ceux d'avant (unionRelachements, M1) ;
 * un jour absent d'`avant` est celui d'`apres`, tel quel. Renvoie les jours d'`apres`, dans leur ordre.
 */
export function garderJoursInchanges(avant: readonly PlanJour[], apres: readonly PlanJour[]): PlanJour[] {
  const anciens = new Map(avant.map((j) => [j.date, j]));
  return apres.map((j) => {
    const ancien = anciens.get(j.date);
    if (!ancien) return j;
    if (repasCanoniques(ancien) === repasCanoniques(j) && canonique(ancien.cibles) === canonique(j.cibles)) return ancien;
    return { ...j, relachements: unionRelachements(ancien.relachements, j.relachements) };
  });
}
