import {
  besoinCalorique, CRENEAUX, FAMILLES, MATERIELS, metabolismeBase, recalculerApresReglages, suiviActif, validerCibleManuelle,
  validerProfil, validerRepartition,
} from '@cuisine/core';
import type { AjustementCible, ChangementReglages, Preferences, Profil, Retour } from '@cuisine/core';
import { egalProfond } from './canonique.ts';
import { assurerHorizon, contexte, horizonEtHistorique, optionsEdition, reporterHorizon } from './cas-plan.ts';
import type { FabriqueRng } from './cas-plan.ts';
import { ErreurMetier } from './etat.ts';
import type { EtatUtilisateur, Reference, Reglages, Resultat } from './etat.ts';

export interface Saisie { profil: Profil; preferences: Preferences; reglages: Reglages }

const REGIMES = ['aucun', 'vegetarien', 'vegan', 'pescetarien', 'sans_porc'];
const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const TYPES_RETOUR: readonly Retour['type'][] = [
  'like', 'dislike', 'autre_chose', 'favori', 'retrait_favori', 'exclusion', 'retrait_exclusion',
];

let fuseaux: Set<string> | undefined;
/** Nom IANA connu, ou exactement 'UTC' (un décalage comme '+01:00' serait lu par Postgres comme un fuseau POSIX inversé). */
function fuseauValide(f: unknown): boolean {
  if (typeof f !== 'string') return false;
  if (f === 'UTC') return true;
  fuseaux ??= new Set(Intl.supportedValuesOf('timeZone'));
  return fuseaux.has(f);
}

const objet = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const nombre = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const entierDans = (x: unknown, min: number, max: number): boolean => Number.isInteger(x) && (x as number) >= min && (x as number) <= max;
const chaines = (x: unknown): x is string[] => Array.isArray(x) && x.every((v) => typeof v === 'string');

/**
 * Listes de préférences (I-3, sécurité alimentaire) : tableaux de chaînes ; familles du vocabulaire du cœur,
 * ingrédients de la référence. Une chaîne seule serait lue lettre par lettre et n'exclurait plus rien.
 */
function validerListes(p: Record<string, unknown>, ref: Reference, e: string[]): void {
  for (const champ of ['famillesExclues', 'ingredientsExclus', 'ingredientsAimes', 'cuisinesPreferees']) {
    if (!chaines(p[champ])) e.push(`${champ} doit être une liste de chaînes`);
  }
  const ids = new Set(ref.ingredients.map((i) => i.id));
  const inconnues = (x: unknown, connue: (v: string) => boolean): string[] => (chaines(x) ? x.filter((v) => !connue(v)) : []);
  for (const f of inconnues(p.famillesExclues, (v) => FAMILLES.includes(v))) e.push(`famille exclue inconnue : ${f}`);
  for (const i of inconnues(p.ingredientsExclus, (v) => ids.has(v))) e.push(`ingrédient exclu inconnu : ${i}`);
  for (const i of inconnues(p.ingredientsAimes, (v) => ids.has(v))) e.push(`ingrédient aimé inconnu : ${i}`);
}

function validerPreferences(p: Record<string, unknown>, ref: Reference, e: string[]): void {
  if (!REGIMES.includes(p.regime as string)) e.push(`régime inconnu : ${String(p.regime)}`);
  validerListes(p, ref, e);
  if (!Array.isArray(p.materiel)) e.push('matériel invalide');
  else for (const m of p.materiel) if (!MATERIELS.includes(m)) e.push(`matériel inconnu : ${String(m)}`);
  const restes = objet(p.restes) ? p.restes : {};
  if (typeof restes.actif !== 'boolean') e.push('restes.actif doit être un booléen');
  if (!entierDans(restes.portionsParCuisson, 2, 4)) e.push('portionsParCuisson doit être entre 2 et 4');
  if (!entierDans(restes.conservationMaxJours, 1, 3)) e.push('conservationMaxJours doit être entre 1 et 3');
  if (!nombre(p.varieteJours) || p.varieteJours < 1) e.push('varieteJours doit être au moins 1');
  if (!entierDans(p.varieteJoursFavori, 1, Infinity)) e.push('varieteJoursFavori doit être au moins 1');
  const temps = objet(p.tempsMaxMin) ? p.tempsMaxMin : {};
  for (const saison of ['semaine', 'weekend']) {
    const t = objet(temps[saison]) ? temps[saison] as Record<string, unknown> : {};
    for (const c of CRENEAUX) if (!nombre(t[c]) || t[c] < 0) e.push(`temps ${saison} ${c} : valeur négative ou absente`);
  }
  const jours = p.joursDejeunerEmporte;
  if (!Array.isArray(jours) || !jours.every((j) => entierDans(j, 0, 6))) e.push('joursDejeunerEmporte : jours entre 0 et 6');
}

function validerReglages(r: Record<string, unknown>, e: string[]): void {
  if (!entierDans(r.horizonJours, 1, 7)) e.push('horizonJours doit être entre 1 et 7');
  if (typeof r.heureNotification !== 'string' || !HEURE.test(r.heureNotification)) e.push('heureNotification doit être au format HH:MM (00:00 à 23:59)');
  const heures = objet(r.heuresRepas) ? r.heuresRepas : {};
  for (const c of CRENEAUX) {
    if (typeof heures[c] !== 'string' || !HEURE.test(heures[c] as string)) e.push(`heure du repas ${c} doit être au format HH:MM (00:00 à 23:59)`);
  }
  if (!fuseauValide(r.fuseau)) e.push(`fuseau inconnu : ${String(r.fuseau)} (nom IANA attendu, par exemple Europe/Paris)`);
  if (typeof r.notificationsActives !== 'boolean') e.push('notificationsActives doit être un booléen');
}

/** Un message par problème ; [] = valide. `ref` : ingrédients connus des listes de préférences. */
export function validerSaisie(s: unknown, ref: Reference): string[] {
  if (!objet(s) || !objet(s.profil) || !objet(s.preferences) || !objet(s.reglages)) {
    return ['saisie invalide : profil, preferences et reglages sont attendus'];
  }
  const e: string[] = [];
  const profil = s.profil as unknown as Profil;
  for (const champ of validerProfil(profil)) e.push(`profil : ${champ} invalide`);
  const rep = objet(profil.repartition) ? profil.repartition : undefined;
  const r = rep ? validerRepartition(rep as Profil['repartition']) : { ok: false as const, raison: 'répartition absente' };
  if (!r.ok) e.push(`répartition : ${r.raison}`);
  const budgets: Record<string, unknown> = objet(profil.budgets) ? profil.budgets : {};
  for (const c of CRENEAUX) if (!nombre(budgets[c]) || (budgets[c] as number) < 0) e.push(`budget ${c} : valeur négative ou absente`);
  // budgetSemaineEur absent : budgets des repas enregistrés (anciens profils) ; présent, ils en sont déduits (§7)
  const semaine = profil.budgetSemaineEur as unknown;
  if (semaine !== undefined && !(nombre(semaine) && semaine >= 10 && semaine <= 1000)) e.push('budgetSemaineEur doit être entre 10 et 1000');
  // deficitPct absent : 15 % par défaut (cœur) ; présent, refusé hors de 5 à 20 plutôt que borné en silence
  const deficit = profil.deficitPct as unknown;
  if (deficit !== undefined && !(nombre(deficit) && deficit >= 5 && deficit <= 20)) e.push('deficitPct doit être entre 5 et 20');
  const manuelle = profil.cibleManuelleKcal as number | null | undefined; // null : pas de cible (voir sansCibleNulle)
  if (manuelle !== undefined && manuelle !== null && [profil.age, profil.tailleCm, profil.poidsKg].every(nombre)) {
    const c = validerCibleManuelle(manuelle, metabolismeBase(profil));
    if (!c.ok) e.push(`cibleManuelleKcal : ${c.raison}`);
  }
  validerPreferences(s.preferences, ref, e);
  validerReglages(s.reglages, e);
  return e;
}

/**
 * Ce qui change entre l'état enregistré et la saisie (§4.4). Le budget de la semaine compte comme les budgets des
 * repas, qu'il remplace (§7) : jours approvisionnés inchangés.
 */
export function changements(avant: EtatUtilisateur, s: Saisie): ChangementReglages[] {
  const a = avant.preferences;
  const b = s.preferences;
  const { budgets: ba, budgetSemaineEur: sa, ...pa } = avant.profil;
  const { budgets: bb, budgetSemaineEur: sb, ...pb } = s.profil;
  const exclusions = a.regime !== b.regime || !egalProfond(
    [a.famillesExclues, a.ingredientsExclus, a.materiel, a.tempsMaxMin, a.joursDejeunerEmporte],
    [b.famillesExclues, b.ingredientsExclus, b.materiel, b.tempsMaxMin, b.joursDejeunerEmporte],
  );
  const { regime: _r1, famillesExclues: _f1, ingredientsExclus: _i1, materiel: _m1, tempsMaxMin: _t1, joursDejeunerEmporte: _j1, ...ga } = a;
  const { regime: _r2, famillesExclues: _f2, ingredientsExclus: _i2, materiel: _m2, tempsMaxMin: _t2, joursDejeunerEmporte: _j2, ...gb } = b;
  const liste: ChangementReglages[] = [];
  if (exclusions) liste.push('exclusions');
  if (!egalProfond(pa, pb)) liste.push('cibles');
  if (!egalProfond(ba, bb) || sa !== sb) liste.push('budgets');
  if (!egalProfond(ga, gb)) liste.push('gouts');
  return liste;
}

/** `cibleManuelleKcal: null` (pas de cible manuelle) : la clé est retirée du profil enregistré. */
function sansCibleNulle(s: Saisie): Saisie {
  if ((s.profil.cibleManuelleKcal as unknown) !== null) return s;
  const { cibleManuelleKcal: _nulle, ...profil } = s.profil;
  return { ...s, profil };
}

/**
 * `objectifPoids` vient toujours de l'état enregistré : il ne change que par les actions du suivi (objectif,
 * objectif_fin). L'ancienne appli envoie un profil sans lui (l'objectif est conservé) ; un autre est ignoré.
 */
function avecObjectifEnregistre(s: Saisie, etat: EtatUtilisateur | null): Saisie {
  const { objectifPoids: _saisi, ...profil } = s.profil;
  const o = etat?.profil.objectifPoids;
  return { ...s, profil: o ? { ...profil, objectifPoids: o } : profil };
}

/** Cible changée à la main pendant un objectif actif (§6.4) : ajustement `manuel`, qui relance le délai de 14 jours. */
function ajustementManuel(avant: Profil, apres: Profil, aujourdhui: string): AjustementCible[] {
  const o = apres.objectifPoids;
  if (!o || !suiviActif(apres) || avant.cibleManuelleKcal === apres.cibleManuelleKcal) return [];
  const ancienneKcal = besoinCalorique(avant).cible;
  const nouvelleKcal = besoinCalorique(apres).cible;
  if (ancienneKcal === nouvelleKcal) return [];
  return [{ date: aujourdhui, ancienneKcal, nouvelleKcal, raison: 'manuel', penteKgSemaine: null, rythmeKgSemaine: o.rythmeKgSemaine }];
}

/**
 * Réglages (§4.1, §4.4) : validation, premier lancement, recalcul de l'horizon selon ce qui a changé. Un changement
 * de budgetSemaineEur est un changement de budgets : les jours non approvisionnés sont replanifiés, les autres
 * inchangés. L'objectif de poids enregistré est gardé (avecObjectifEnregistre).
 * `fabriqueRng` : voir assurerHorizon.
 */
export function appliquerReglages(
  etat: EtatUtilisateur | null, ref: Reference, aujourdhui: string, saisie: Saisie, rng: () => number,
  fabriqueRng?: FabriqueRng,
): Resultat {
  const messages = validerSaisie(saisie, ref);
  if (messages.length > 0) throw new ErreurMetier('reglages_invalides', messages);
  const s = avecObjectifEnregistre(sansCibleNulle(saisie), etat);
  if (etat === null) {
    return assurerHorizon({
      version: 0, profil: s.profil, preferences: s.preferences, reglages: s.reglages, retours: [], prixUtilisateur: {},
      jours: [], preparations: [], ingredientsAchetes: [], listeOuverte: null,
      pesees: [], fringales: [], ecarts: [], ajustementsCible: [],
    }, ref, aujourdhui, rng, fabriqueRng);
  }
  const neuf: EtatUtilisateur = {
    ...etat, profil: s.profil, preferences: s.preferences, reglages: s.reglages,
    ajustementsCible: [...etat.ajustementsCible, ...ajustementManuel(etat.profil, s.profil, aujourdhui)],
  };
  return recalculerEtAssurer(neuf, ref, aujourdhui, changements(etat, s), rng, fabriqueRng);
}

/**
 * Recalcule l'horizon de `neuf` selon ce qui a changé (recalculerApresReglages), puis le complète (assurerHorizon) :
 * réglages, et aussi objectif de poids et cible adaptative (`cibles`, §6.4). `fabriqueRng` : voir assurerHorizon.
 */
export function recalculerEtAssurer(
  neuf: EtatUtilisateur, ref: Reference, aujourdhui: string, faits: readonly ChangementReglages[], rng: () => number,
  fabriqueRng?: FabriqueRng,
): Resultat {
  const { h, historique } = horizonEtHistorique(neuf, aujourdhui);
  const r = recalculerApresReglages(contexte(neuf, ref, rng), h, historique, faits, optionsEdition(neuf, aujourdhui));
  const suite = assurerHorizon(reporterHorizon(neuf, r.horizon), ref, aujourdhui, rng, fabriqueRng);
  return { etat: suite.etat, avertissements: unDepassement([...r.avertissements, ...suite.avertissements]), achatsEnPlus: r.achatsEnPlus };
}

/** Sans doublon, et un seul `budget_semaine_depasse:` : le dernier (celui du plan complété par assurerHorizon). */
function unDepassement(avertissements: readonly string[]): string[] {
  const depasse = (a: string): boolean => a.startsWith('budget_semaine_depasse:');
  const dernier = avertissements.filter(depasse).at(-1);
  return [...new Set(avertissements.filter((a) => !depasse(a) || a === dernier))];
}

/**
 * Retour de goût (§4.3) : ajouté à la date du jour ; une exclusion recalcule les jours à venir. Un retrait
 * d'exclusion ne recalcule rien : la recette redevient possible pour les prochains calculs.
 */
export function enregistrerRetour(
  etat: EtatUtilisateur, ref: Reference, aujourdhui: string, r: { recetteId: string; type: Retour['type'] }, rng: () => number,
): Resultat {
  const raisons = [
    ...(ref.recettes.some((x) => x.id === r.recetteId) ? [] : [`recette inconnue : ${r.recetteId}`]),
    ...(TYPES_RETOUR.includes(r.type) ? [] : [`type de retour inconnu : ${String(r.type)}`]),
  ];
  if (raisons.length > 0) throw new ErreurMetier('requete_invalide', raisons);
  const neuf: EtatUtilisateur = { ...etat, retours: [...etat.retours, { recetteId: r.recetteId, date: aujourdhui, type: r.type }] };
  if (r.type !== 'exclusion') return { etat: neuf, avertissements: [], achatsEnPlus: [] };
  const { h, historique } = horizonEtHistorique(neuf, aujourdhui);
  const res = recalculerApresReglages(contexte(neuf, ref, rng), h, historique, ['exclusions'], optionsEdition(neuf, aujourdhui));
  return { etat: reporterHorizon(neuf, res.horizon), avertissements: res.avertissements, achatsEnPlus: res.achatsEnPlus };
}
