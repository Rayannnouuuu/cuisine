import { PENALITE_ACCOMPAGNEMENT, accompagnementsDe, choisirAccompagnements } from './accompagnement.ts';
import { besoinCalorique } from './calories.ts';
import { ajouterJours, ecartJours } from './dates.ts';
import { scoreGout } from './gout.ts';
import { evaluerRecette, facteurPourCible } from './nutrition.ts';
import { estAutorisee } from './regles.ts';
import { ciblesRepas } from './repartition.ts';
import { objectifsAtteints, objectifsJour, scoreSatiete } from './satiete.ts';
import { CRENEAUX } from './types.ts';
import type {
  Accompagnement, AjustementsJour, CiblesJour, Creneau, Ingredient, ModeleGout, PlanJour, Preferences, Profil, Recette,
  Relachement, RepasPlanifie,
} from './types.ts';
import { memePlatJourVoisin, violeVariete } from './variete.ts';

export interface ContextePlan {
  profil: Profil; preferences: Preferences; recettes: readonly Recette[];
  ingredients: ReadonlyMap<string, Ingredient>; prixUtilisateur: Readonly<Record<string, number>>;
  gout: ModeleGout; rng: () => number;
  /** Catalogue d'accompagnements (§4.12) ; absent, la fonction est désactivée. */
  accompagnements?: readonly Accompagnement[];
  /**
   * Nouveau générateur, de même graine que `rng`, pour chaque replanification de planifierSemaine (rejeu à
   * l'identique) ; absent, `rng` sert à toutes.
   */
  fabriqueRng?: () => () => number;
  /**
   * Objectif protéines du jour, en g (§6.6, objectifProteines du profil) : seuil des objectifs du jour (§5.4) et, avec
   * `prioriteProteines`, base de la priorité aux protéines ; absent, 1,2 g × poids.
   */
  objectifProteinesG?: number;
  /** Priorité aux protéines pendant la perte (§6.6, suiviActif du profil) : prime POIDS_PROTEINES dans le score. */
  prioriteProteines?: boolean;
}

export interface EntreeJour {
  date: string; ajustements: AjustementsJour;
  historique: readonly RepasPlanifie[];   // repas avant `date`
  imposes: readonly RepasPlanifie[];      // repas déjà fixés ce jour (restes placés, repas passés) : leurs créneaux ne sont pas planifiés
  lendemain?: readonly RepasPlanifie[];   // repas déjà fixés à date + 1 (variété vers l'avant)
  futurs?: readonly RepasPlanifie[];      // repas déjà planifiés après `date` (règle 1 vers l'avant)
  bonus?: (r: Recette) => number;         // bonus de score ajouté à chaque candidat (ex. ingrédients déjà achetés)
}

/** Niveau de relâchement (§4.4) : les relâchements se cumulent. */
interface Niveau {
  relachements: readonly Relachement[];
  variete: boolean;      // règles de variété appliquées
  budget: number;        // coût max = budget du créneau × ce facteur
  toleranceRepas: number; // |kcal − cible| ≤ tolérance × cible
  toleranceJour: number;  // |Σ kcal − cible du jour| ≤ tolérance × cible du jour
}

const TOLERANCE_JOUR_RELACHEE = 0.1;
/** Plafond de budget d'un repas au niveau relâché (`budget`) : budget du créneau × BUDGET_RELACHE. */
export const BUDGET_RELACHE = 1.25;
const NIVEAUX: readonly [Niveau, ...Niveau[]] = [
  { relachements: [], variete: true, budget: 1.1, toleranceRepas: 0.1, toleranceJour: 0.05 },
  { relachements: ['variete'], variete: false, budget: 1.1, toleranceRepas: 0.1, toleranceJour: 0.05 },
  { relachements: ['variete', 'budget'], variete: false, budget: BUDGET_RELACHE, toleranceRepas: 0.1, toleranceJour: 0.05 },
  { relachements: ['variete', 'budget', 'calories'], variete: false, budget: BUDGET_RELACHE, toleranceRepas: 0.2, toleranceJour: TOLERANCE_JOUR_RELACHEE },
];
/** Plafonds des variantes avec accompagnement : budget de chaque niveau (× 1,1 puis × 1,25), filtré ensuite par `valide`. */
const PLAFONDS_VARIANTES: readonly number[] = [...new Set(NIVEAUX.map((n) => n.budget))];
const DERNIER_NIVEAU = NIVEAUX[NIVEAUX.length - 1] as Niveau;
const PASSES_JOUR = 10;
const PASSES_SATIETE = 2;
const SEUIL_AVERTISSEMENT_JOUR = 0.05;

/** Plat plaisir (§6.8) : recette étiquetée `plaisir`. */
export function estPlaisir(r: Recette): boolean {
  return r.etiquettes.includes('plaisir');
}
/** Plats plaisir au plus sur 7 jours glissants : un de plus est refusé quand les 6 jours précédents en comptent autant. */
export const PLAISIR_MAX_7_JOURS = 3;
/**
 * Marge de budget d'un plat plaisir (§6.8) quand le profil a un budget de la semaine : à chaque niveau, son coût va
 * jusqu'au budget du créneau × BUDGET_PLAISIR (jamais moins que le facteur du niveau), ses variantes avec
 * accompagnement aussi. Avec des budgets déduits de 60 à 70 € par semaine, un dîner dispose de ≈ 2 € quand un plat
 * plaisir en coûte de 3,70 à 4,30 € : sans marge, il ne serait jamais proposé. Le contrôle du total de la semaine
 * (semaine.ts) reste le même : il réduit les budgets des repas, marge comprise, si la liste dépasse. Sans budget de la
 * semaine (budgets des repas fixés à la main, aucun contrôle de la liste), pas de marge.
 */
export const BUDGET_PLAISIR = 2;
/**
 * Prime de score d'un plat plaisir quand les 6 jours précédents n'en comptent aucun (§6.8 : 1 à 3 par semaine).
 * Réglage sur A-perte (profil A en perte, 28 jours, graine 2026), budgets de 5 € par repas : à 0, aucun plaisir ; de
 * 0,5 à 3, 4 plaisirs en 28 jours (1 par semaine, avec ou sans priorité aux protéines ; de même pour les graines 1 à
 * 4). Avec 90 € par semaine (marge BUDGET_PLAISIR) : 6 plaisirs sans priorité, 7 avec. 0,5 retenu : le plus petit qui
 * suffit, il écarte le moins les plats mieux notés (dès 0,75, un plaisir au facteur maximal prend le premier dîner
 * du plan de départ de recalcul.test.ts).
 */
export const BONUS_PLAISIR = 0.5;
/**
 * Poids de la priorité aux protéines (§6.6) : prime POIDS_PROTEINES × protéines du repas ÷ part de l'objectif
 * protéines du créneau (objectif du jour × cible du créneau ÷ cible du jour), sans plafond : les repas dépassent
 * souvent déjà leur part, une prime bornée à 1 ne départagerait plus rien (× 1,01 seulement sur A-perte).
 * Réglage sur A-perte (profil A en perte, 28 jours, graine 2026, objectif 115 g), 148,3 g par jour sans priorité ;
 * avec : 158,1 g à 0,25 (× 1,07), 159,2 g à 0,3, 161,9 g à 0,35 (× 1,09), 168,7 g à 0,4, 169,4 g à 0,5 (× 1,14 ;
 * × 1,11 à 1,16 pour les graines 1 à 4), 181,4 g à 1 (× 1,22). 0,5 retenu, sans repas manquant ni journée hors
 * tolérance. À 90 € par semaine, 127,4 → 140,6 g, sans dépassement du budget ; la priorité coûte plus cher : au
 * pas de 5 €, 85 € suffit sans priorité, pas avec (1 ou 2 semaines en dépassement pour un poids de 0,3 à 0,5).
 */
export const POIDS_PROTEINES = 0.5;

interface Candidat { recette: Recette; repas: RepasPlanifie; score: number }
type Choix = Partial<Record<Creneau, Candidat>>;

/** État d'une planification : entrées, créneaux à planifier et candidats triés par score décroissant. */
interface Planif {
  ctx: ContextePlan; e: EntreeJour; cibles: CiblesJour; ordre: readonly Creneau[];
  recettes: ReadonlyMap<string, Recette>; listes: ReadonlyMap<Creneau, readonly Candidat[]>;
  /** Aucun plat plaisir possible ce jour (plaisirFerme). */
  plaisirFerme: boolean;
}

const borne01 = (x: number): number => Math.min(1, Math.max(0, x));
const rang = (c: Creneau): number => CRENEAUX.indexOf(c);
const parCreneau = (ms: RepasPlanifie[]): RepasPlanifie[] => ms.sort((a, b) => rang(a.creneau) - rang(b.creneau));
const actif = (m: RepasPlanifie): boolean => m.statut !== 'mange_ailleurs' && m.statut !== 'desactive';
/** Objectif protéines du jour (g) : celui du contexte, sinon 1,2 g × poids. */
const proteinesMinJour = (ctx: ContextePlan): number => ctx.objectifProteinesG ?? 1.2 * ctx.profil.poidsKg;
/**
 * Facteur de budget de `r` là où un plat ordinaire a `f` : pour un plat plaisir avec un budget de la semaine,
 * BUDGET_PLAISIR, jamais moins que `f` ; sinon `f`.
 */
function facteurBudget(ctx: ContextePlan, r: Recette, f: number): number {
  const marge = estPlaisir(r) && (ctx.profil.budgetSemaineEur ?? 0) > 0;
  return marge ? Math.max(BUDGET_PLAISIR, f) : f;
}

/** Repas plaisir actif : recette retrouvée dans le catalogue du planificateur et étiquetée `plaisir`. */
function repasPlaisir(recettes: ReadonlyMap<string, Recette>, m: RepasPlanifie): boolean {
  const r = recettes.get(m.recetteId);
  return actif(m) && r !== undefined && estPlaisir(r);
}

/** Repas plaisir actifs de l'historique dans les 6 jours précédant `e.date`. */
function plaisirsRecents(e: EntreeJour, recettes: ReadonlyMap<string, Recette>): number {
  return e.historique.filter((m) => {
    const ecart = ecartJours(m.date, e.date);
    return ecart >= 1 && ecart <= 6 && repasPlaisir(recettes, m);
  }).length;
}

/**
 * Vrai si aucun plat plaisir ne peut être planifié le jour `e.date`, quel que soit le reste du jour (§6.8) : un repas
 * plaisir actif la veille (historique) ou le lendemain (`lendemain`, `futurs`), ou déjà PLAISIR_MAX_7_JOURS dans les
 * 6 jours précédents.
 */
function plaisirFerme(e: EntreeJour, recettes: ReadonlyMap<string, Recette>): boolean {
  const veille = ajouterJours(e.date, -1);
  const demain = ajouterJours(e.date, 1);
  const voisin = (m: RepasPlanifie, d: string): boolean => m.date === d && repasPlaisir(recettes, m);
  return e.historique.some((m) => voisin(m, veille))
    || [...(e.lendemain ?? []), ...(e.futurs ?? [])].some((m) => voisin(m, demain))
    || plaisirsRecents(e, recettes) >= PLAISIR_MAX_7_JOURS;
}

export function construireRepas(
  ctx: ContextePlan, r: Recette, c: Creneau, date: string, facteur: number,
  origine: 'cuisine' | 'reste', preparationId?: string,
): RepasPlanifie {
  const { nutriments, coutEur, poidsG, legumesG } = evaluerRecette(r, ctx.ingredients, facteur, ctx.prixUtilisateur);
  return {
    date, creneau: c, recetteId: r.id, facteur, nutriments, coutEur, poidsG, legumesG,
    satiete: scoreSatiete(nutriments, poidsG), origine,
    ...(preparationId === undefined ? {} : { preparationId }), statut: 'prevu',
  };
}

/**
 * Candidats autorisés d'un créneau, portion ajustée à la cible, triés par score décroissant (§5.6). Chaque recette
 * donne le plat seul et, s'il reste court même à sa portion maximale, ses variantes avec accompagnement (§4.12) hors
 * `interdits`, à chaque plafond de budget des niveaux (sans doublon), notées avec la même formule sur le repas total,
 * moins PENALITE_ACCOMPAGNEMENT (C6). Un seul tirage aléatoire par recette, partagé par ses variantes. Les plafonds
 * d'un plat plaisir passent par facteurBudget (BUDGET_PLAISIR).
 * Avec `ctx.prioriteProteines` (§6.6) : + POIDS_PROTEINES × protéines du repas ÷ part de l'objectif protéines du
 * créneau (objectif du jour × `cible` ÷ `cibleJour`), sans plafond.
 */
function candidats(
  ctx: ContextePlan, date: string, c: Creneau, cible: number, cibleJour: number, interdits: ReadonlySet<string>,
  bonus?: (r: Recette) => number,
): Candidat[] {
  const budget = ctx.profil.budgets[c];
  const proteinesCreneau = ctx.prioriteProteines && cibleJour > 0 ? (proteinesMinJour(ctx) * cible) / cibleJour : 0;
  const out: Candidat[] = [];
  for (const r of ctx.recettes) {
    if (!estAutorisee(r, c, date, ctx.preferences, ctx.ingredients, ctx.gout).ok) continue;
    const seul = construireRepas(ctx, r, c, date, facteurPourCible(r, ctx.ingredients, cible), 'cuisine');
    const gout = scoreGout(r, ctx.gout, ctx.preferences, ctx.ingredients);
    const prime = bonus?.(r) ?? 0;
    const alea = ctx.rng();
    const score = (repas: RepasPlanifie): number => {
      const n = repas.nutriments;
      const marge = budget > 0 ? borne01((budget - repas.coutEur) / budget) : 0;
      const s = 3 * gout
        + (2 * repas.satiete) / 100
        + (objectifsAtteints(c, n, repas.legumesG) ? 1 : 0)
        + marge
        - (4 * Math.abs(n.kcal - cible)) / cible
        + (proteinesCreneau > 0 ? (POIDS_PROTEINES * n.proteines) / proteinesCreneau : 0)
        + prime
        + 0.5 * alea;
      return repas.accompagnement ? s - PENALITE_ACCOMPAGNEMENT : s;
    };
    const plafonds = estPlaisir(r) ? [...new Set(PLAFONDS_VARIANTES.map((f) => facteurBudget(ctx, r, f)))] : PLAFONDS_VARIANTES;
    const variantes = plafonds.flatMap((f) => choisirAccompagnements(ctx, seul, cible, budget * f, interdits));
    const nouvelle = (v: RepasPlanifie, i: number): boolean => variantes.findIndex((w) => (
      w.accompagnement?.id === v.accompagnement?.id && w.accompagnement?.quantite === v.accompagnement?.quantite
    )) === i;
    for (const repas of [seul, ...variantes.filter(nouvelle)]) out.push({ recette: r, repas, score: score(repas) });
  }
  return out.sort((a, b) => b.score - a.score);
}

function repasDuJour(p: Planif, choix: Choix): RepasPlanifie[] {
  return [...p.e.imposes, ...p.ordre.flatMap((c) => choix[c]?.repas ?? [])];
}

const totalKcal = (ms: readonly RepasPlanifie[]): number => ms.reduce((s, m) => s + m.nutriments.kcal, 0);

function ecartJour(p: Planif, choix: Choix): number {
  return Math.abs(totalKcal(repasDuJour(p, choix)) - p.cibles.cibleJourKcal);
}

/** Repas principal suivant déjà fixé : dîner imposé pour un déjeuner, déjeuner du lendemain pour un dîner. */
function suivantFixe(p: Planif, c: Creneau): RepasPlanifie | undefined {
  if (c === 'dejeuner') return p.e.imposes.find((m) => m.creneau === 'diner' && actif(m));
  if (c === 'diner') return p.e.lendemain?.find((m) => m.creneau === 'dejeuner' && actif(m));
  return undefined;
}

/**
 * Plancher de variété, jamais relâché (invariant des jours consécutifs) : vrai si `r` figure parmi les repas actifs
 * de la veille (historique) ou du lendemain (`lendemain`, `futurs`), cuisson ou reste, à n'importe quel créneau.
 */
function repeteVeilleOuLendemain(p: Planif, r: Recette): boolean {
  return memePlatJourVoisin(r.id, p.e.date, [...p.e.historique, ...(p.e.lendemain ?? []), ...(p.e.futurs ?? [])]);
}

/**
 * Vrai si `x` peut occuper `c` à côté des autres repas du jour : jamais la même recette deux fois le même jour,
 * cuisson ou reste actif (R7), jamais un plat de la veille ou du lendemain (plancher de variété), jamais un plat
 * plaisir à côté d'un autre plaisir actif du jour (imposés, choix), de la veille ou du lendemain, ni au-delà de
 * PLAISIR_MAX_7_JOURS (§6.8), jamais l'accompagnement d'un autre repas actif du jour (§4.12) — ces quatre règles
 * valent même variété relâchée — et, si la variété est active, aucun repas nouvellement cuisiné du jour ne viole la
 * variété (historique, imposés, choix du jour et `futurs` comptent), ni vers l'avant : pas la même protéine
 * principale que le repas principal suivant déjà fixé.
 */
function compatible(p: Planif, choix: Choix, c: Creneau, x: Candidat, niv: Niveau): boolean {
  const autres = p.ordre.flatMap((k) => (k === c ? [] : choix[k] ?? []));
  const jour = [...p.e.imposes, ...autres.map((a) => a.repas)];
  if (jour.some((m) => m.recetteId === x.recette.id && actif(m))) return false;
  if (repeteVeilleOuLendemain(p, x.recette)) return false;
  if (estPlaisir(x.recette) && (p.plaisirFerme || jour.some((m) => repasPlaisir(p.recettes, m)))) return false;
  const accompagnement = x.repas.accompagnement?.id;
  if (accompagnement !== undefined && accompagnementsDe(jour).has(accompagnement)) return false;
  if (!niv.variete) return true;
  const suivant = suivantFixe(p, c);
  if (suivant && p.recettes.get(suivant.recetteId)?.proteinePrincipale === x.recette.proteinePrincipale) return false;
  const deja = [...p.e.historique, ...jour, x.repas];
  const viole = (y: Candidat): boolean => violeVariete(
    y.recette, y.repas.creneau, p.e.date, deja.filter((m) => m !== y.repas), p.recettes, p.ctx.preferences, p.ctx.gout,
    p.e.futurs,
  );
  return !viole(x) && !autres.some(viole);
}

/** Tolérances de calories et de budget du niveau (marge BUDGET_PLAISIR d'un plat plaisir), puis compatibilité avec le jour. */
function valide(p: Planif, choix: Choix, c: Creneau, x: Candidat, niv: Niveau): boolean {
  const cible = p.cibles.cibles[c] ?? 0;
  return Math.abs(x.repas.nutriments.kcal - cible) <= niv.toleranceRepas * cible
    && x.repas.coutEur <= p.ctx.profil.budgets[c] * facteurBudget(p.ctx, x.recette, niv.budget) && compatible(p, choix, c, x, niv);
}

/** Choix glouton : chaque créneau, par cible décroissante, reçoit son meilleur candidat valide. */
function remplir(p: Planif, niv: Niveau): Choix {
  const choix: Choix = {};
  for (const c of p.ordre) {
    const x = p.listes.get(c)?.find((y) => valide(p, choix, c, y, niv));
    if (x) choix[c] = x;
  }
  return choix;
}

/**
 * Remplace dans `choix` le repas d'un des créneaux (essayés du plus au moins prioritaire) par le premier
 * candidat valide accepté par `accepte`. Renvoie faux si aucun remplacement n'est possible.
 */
function remplacerUn(
  p: Planif, choix: Choix, niv: Niveau, creneaux: readonly Creneau[], accepte: (essai: Choix) => boolean,
): boolean {
  for (const c of creneaux) {
    const x = p.listes.get(c)?.find((y) => y !== choix[c] && valide(p, choix, c, y, niv) && accepte({ ...choix, [c]: y }));
    if (x) {
      choix[c] = x;
      return true;
    }
  }
  return false;
}

/** Contrôle de la journée (§5.3) avec au plus 10 passes d'amélioration ; vrai si dans la tolérance. */
function ajusterJour(p: Planif, choix: Choix, niv: Niveau): boolean {
  const tolerance = niv.toleranceJour * p.cibles.cibleJourKcal;
  const distance = (c: Creneau): number => Math.abs((choix[c]?.repas.nutriments.kcal ?? 0) - (p.cibles.cibles[c] ?? 0));
  for (let i = 0; i < PASSES_JOUR && ecartJour(p, choix) > tolerance; i++) {
    const avant = ecartJour(p, choix);
    const parEloignement = [...p.ordre].sort((a, b) => distance(b) - distance(a));
    if (!remplacerUn(p, choix, niv, parEloignement, (essai) => ecartJour(p, essai) < avant)) break;
  }
  return ecartJour(p, choix) <= tolerance;
}

/** Objectifs de satiété du jour (§5.4) : au plus 2 remplacements du repas le moins contributif. */
function completerSatiete(p: Planif, choix: Choix, niv: Niveau): void {
  const objectifs = (ch: Choix) => objectifsJour(repasDuJour(p, ch).filter(actif), proteinesMinJour(p.ctx));
  const tolerance = niv.toleranceJour * p.cibles.cibleJourKcal;
  for (let i = 0; i < PASSES_SATIETE; i++) {
    const avant = objectifs(choix);
    if (avant.proteines && avant.fibres) return;
    const jour = repasDuJour(p, choix).filter(actif);
    const total = (k: 'proteines' | 'fibres'): number => jour.reduce((s, m) => s + m.nutriments[k], 0) || 1;
    const contribution = (c: Creneau): number => {
      const n = choix[c]?.repas.nutriments;
      if (!n) return Infinity;
      return (avant.proteines ? 0 : n.proteines / total('proteines')) + (avant.fibres ? 0 : n.fibres / total('fibres'));
    };
    const moinsContributifs = [...p.ordre].sort((a, b) => contribution(a) - contribution(b));
    const plafondEcart = Math.max(tolerance, ecartJour(p, choix));
    const comble = (essai: Choix): boolean => {
      const apres = objectifs(essai);
      const garde = (!avant.proteines || apres.proteines) && (!avant.fibres || apres.fibres);
      const gagne = apres.proteines !== avant.proteines || apres.fibres !== avant.fibres;
      return garde && gagne && (p.cibles.modifie || ecartJour(p, essai) <= plafondEcart);
    };
    if (!remplacerUn(p, choix, niv, moinsContributifs, comble)) return;
  }
}

/** Planifie un niveau : vrai si tous les créneaux sont remplis et la journée dans la tolérance. */
function essayer(p: Planif, niv: Niveau): { choix: Choix; ok: boolean } {
  const choix = remplir(p, niv);
  if (p.ordre.some((c) => !choix[c])) return { choix, ok: false };
  return { choix, ok: p.cibles.modifie || ajusterJour(p, choix, niv) };
}

/** Les kcal des repas imposés comptent comme des repas passés (R10), sauf créneau désactivé ou mangé ailleurs. */
function ajustementsAvecImposes(e: EntreeJour): AjustementsJour {
  const aj = e.ajustements;
  const passes = { ...aj.passes };
  const imposes = e.imposes.filter((m) => !aj.desactives.includes(m.creneau) && aj.mangeAilleurs[m.creneau] === undefined);
  for (const c of new Set(imposes.map((m) => m.creneau))) passes[c] = totalKcal(imposes.filter((m) => m.creneau === c));
  return { ...aj, passes };
}

/**
 * Planifie une journée (§4.4, §5.3, §5.4). Un créneau qui n'a aucun candidat valide au dernier niveau de
 * relâchement, pris seul (ex. budget de 0 €), est écarté d'emblée et signalé `aucune_recette:<créneau>` ; les autres
 * créneaux sont planifiés au plus petit niveau qui marche au lieu de tout relâcher. Sa part va aux autres repas,
 * comme pour un créneau désactivé, sans rendre le jour « modifié » (contrôle de la journée à ±5 %) ; si ces cibles
 * agrandies laissent un autre créneau sans candidat, les autres repas gardent leurs cibles et le jour est traité
 * comme modifié (journée allégée signalée au-delà de 5 %).
 */
export function planifierJour(ctx: ContextePlan, e: EntreeJour): PlanJour {
  const aj = ajustementsAvecImposes(e);
  const cibleJour = besoinCalorique(ctx.profil).cible;
  const initiales = ciblesRepas(cibleJour, ctx.profil.repartition, aj);
  const occupes = new Set(e.imposes.map((m) => m.creneau));
  const ordreDe = (cibles: CiblesJour): Creneau[] => CRENEAUX
    .filter((c) => cibles.cibles[c] !== undefined && !occupes.has(c))
    .sort((a, b) => (cibles.cibles[b] ?? 0) - (cibles.cibles[a] ?? 0) || rang(a) - rang(b));
  if (ordreDe(initiales).length === 0) {
    return {
      date: e.date, cibles: initiales, repas: parCreneau([...e.imposes]), relachements: [], avertissements: ['aucun_repas_a_planifier'],
    };
  }

  const interdits = accompagnementsDe(e.imposes);
  const recettes = new Map(ctx.recettes.map((r) => [r.id, r]));
  const ferme = plaisirFerme(e, recettes);
  // BONUS_PLAISIR quand les 6 jours précédents ne comptent aucun plat plaisir actif (§6.8).
  const primePlaisir = plaisirsRecents(e, recettes) === 0 ? BONUS_PLAISIR : 0;
  const bonus = (r: Recette): number => (e.bonus?.(r) ?? 0) + (estPlaisir(r) ? primePlaisir : 0);
  const planif = (cibles: CiblesJour): Planif => {
    const ordre = ordreDe(cibles);
    const liste = (c: Creneau): Candidat[] => candidats(ctx, e.date, c, cibles.cibles[c] ?? 0, cibles.cibleJourKcal, interdits, bonus);
    const listes = new Map(ordre.map((c) => [c, liste(c)] as const));
    return { ctx, e, cibles, ordre, recettes, listes, plaisirFerme: ferme };
  };
  const sansCandidat = (q: Planif): Creneau[] => q.ordre
    .filter((c) => !(q.listes.get(c) ?? []).some((x) => valide(q, {}, c, x, DERNIER_NIVEAU)));

  let p = planif(initiales);
  const impossibles = sansCandidat(p);
  if (impossibles.length > 0) {
    const desactives = [...aj.desactives, ...impossibles];
    const agrandi = planif({ ...ciblesRepas(cibleJour, ctx.profil.repartition, { ...aj, desactives }), modifie: initiales.modifie });
    if (sansCandidat(agrandi).length === 0) p = agrandi;
    else {
      const retiree = impossibles.reduce((s, c) => s + (initiales.cibles[c] ?? 0), 0);
      const cibles = Object.fromEntries(Object.entries(initiales.cibles).filter(([c]) => !impossibles.includes(c as Creneau)));
      p = planif({ ...initiales, cibles, ecartKcal: Math.round((initiales.ecartKcal - retiree) * 10) / 10, modifie: true });
    }
  }
  const { cibles, ordre } = p;
  const manquants = (choix: Choix): string[] => CRENEAUX
    .filter((c) => impossibles.includes(c) || (ordre.includes(c) && !choix[c])).map((c) => `aucune_recette:${c}`);
  if (ordre.length === 0) {
    const repas = parCreneau([...e.imposes]);
    return {
      date: e.date, cibles, repas, relachements: [],
      avertissements: [...manquants({}), ...avertissementsJournee(ctx, cibles, e.ajustements, repas)],
    };
  }

  let niv = NIVEAUX[0];
  let essai = essayer(p, niv);
  for (const suivant of NIVEAUX.slice(1)) {
    if (essai.ok) break;
    niv = suivant;
    essai = essayer(p, niv);
  }
  const { choix } = essai;
  if (ordre.every((c) => choix[c])) completerSatiete(p, choix, niv);

  const repas = parCreneau(repasDuJour(p, choix));
  const avertissements = [...manquants(choix), ...avertissementsJournee(ctx, cibles, e.ajustements, repas)];
  return { date: e.date, cibles, repas, relachements: [...niv.relachements], avertissements };
}

/**
 * Kcal réelles de la journée : repas actifs, plus ce qui a été mangé hors du plan sur les créneaux sans repas
 * actif (kcal passées, mangé ailleurs ; mangé ailleurs sans kcal = la part normale du créneau, §5.2).
 */
function kcalJournee(ctx: ContextePlan, cibleJour: number, aj: AjustementsJour, repas: readonly RepasPlanifie[]): number {
  const actifs = repas.filter(actif);
  let total = totalKcal(actifs);
  for (const c of CRENEAUX) {
    if (actifs.some((m) => m.creneau === c)) continue;
    const ailleurs = aj.mangeAilleurs[c];
    total += (aj.passes[c] ?? 0) + (typeof ailleurs === 'number' ? ailleurs : 0);
    if (ailleurs === null) total += (cibleJour * ctx.profil.repartition[c]) / 100;
  }
  return total;
}

/**
 * Avertissements de calories de la journée, sur les kcal réelles (I1). Jour modifié (§5.2) : `journee_allegee:<k>`
 * ou `journee_depassee:<k>` au-delà de ±5 % de la cible. Jour non modifié : `journee_hors_tolerance:<±k>` au-delà
 * de ±10 % (R11).
 */
export function avertissementsJournee(
  ctx: ContextePlan, cibles: CiblesJour, aj: AjustementsJour, repas: readonly RepasPlanifie[],
): string[] {
  const ecart = kcalJournee(ctx, cibles.cibleJourKcal, aj, repas) - cibles.cibleJourKcal;
  if (!cibles.modifie) {
    return Math.abs(ecart) > TOLERANCE_JOUR_RELACHEE * cibles.cibleJourKcal ? [`journee_hors_tolerance:${Math.round(ecart)}`] : [];
  }
  const seuil = SEUIL_AVERTISSEMENT_JOUR * cibles.cibleJourKcal;
  if (ecart < -seuil) return [`journee_allegee:${Math.round(-ecart)}`];
  return ecart > seuil ? [`journee_depassee:${Math.round(ecart)}`] : [];
}
