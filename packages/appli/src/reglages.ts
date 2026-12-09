/**
 * Réglages : valeurs par défaut du premier lancement, passage du formulaire (texte saisi) à la saisie envoyée au
 * serveur, contrôles faits avant l'envoi et classement des raisons d'un 400 `reglages_invalides` par étape et par
 * champ. Tout est pur et testé par les écrans.
 */
import { besoinCalorique, CRENEAUX, MATERIELS, REPARTITION_DEFAUT, TEMPS_MAX_DEFAUT } from '@cuisine/core';
import type { Activite, Creneau, Materiel, Objectif, Preferences, Profil, Regime, Sexe } from '@cuisine/core';
import { kcal, NB, nombre } from './affichage.ts';
import type { Reglages } from './types.ts';

export interface SaisieReglages { profil: Profil; preferences: Preferences; reglages: Reglages }

/** Bornes des réglages, les mêmes que celles du serveur (`validerSaisie`) et du cœur. */
export const BUDGET_SEMAINE = { min: 10, max: 1000 } as const;
export const PART_MAX_PCT = 45;
export const DEFICIT = { min: 5, max: 20, defaut: 15 } as const;
export const PORTIONS = { min: 2, max: 4 } as const;
export const CONSERVATION = { min: 1, max: 3 } as const;

export const SAISIE_DEFAUT: SaisieReglages = {
  profil: {
    sexe: 'homme', age: 30, tailleCm: 180, poidsKg: 80, activite: 'moderee', objectif: 'maintien',
    repartition: { ...REPARTITION_DEFAUT },
    budgetSemaineEur: 70,
    // Exigés par le serveur ; tant que le budget de la semaine est là, ce sont lui et la répartition qui comptent.
    budgets: { petit_dejeuner: 5, dejeuner: 5, collation: 5, diner: 5 },
  },
  preferences: {
    regime: 'aucun', famillesExclues: [], ingredientsExclus: [], ingredientsAimes: [], cuisinesPreferees: [],
    tempsMaxMin: { semaine: { ...TEMPS_MAX_DEFAUT.semaine }, weekend: { ...TEMPS_MAX_DEFAUT.weekend } },
    materiel: [...MATERIELS], joursDejeunerEmporte: [1, 2, 3, 4, 5],
    restes: { actif: true, portionsParCuisson: 2, conservationMaxJours: 3 },
    varieteJours: 7, varieteJoursFavori: 4,
  },
  reglages: {
    fuseau: 'Europe/Paris', horizonJours: 4, heureNotification: '07:30',
    heuresRepas: { petit_dejeuner: '07:30', dejeuner: '12:30', collation: '16:30', diner: '19:30' },
    notificationsActives: true,
  },
};

// ---------------------------------------------------------------------------------------------------------------
// Libellés

export const LIBELLES_SEXE: Record<Sexe, string> = { homme: 'Homme', femme: 'Femme' };
export const LIBELLES_ACTIVITE: Record<Activite, string> = {
  sedentaire: 'Sédentaire (peu de mouvement)', legere: 'Légère (1 à 3 séances par semaine)',
  moderee: 'Modérée (3 à 5 séances par semaine)', intense: 'Intense (6 à 7 séances par semaine)',
  tres_intense: 'Très intense (travail physique ou double séance)',
};
export const LIBELLES_OBJECTIF: Record<Objectif, string> = {
  perte: 'Perdre du poids', maintien: 'Garder mon poids', prise: 'Prendre du poids',
};
export const LIBELLES_REGIME: Record<Regime, string> = {
  aucun: 'Aucun', vegetarien: 'Végétarien', vegan: 'Végétalien', pescetarien: 'Pescétarien', sans_porc: 'Sans porc',
};
export const LIBELLES_FAMILLES: Record<string, string> = {
  viande: 'Viande', poulet: 'Poulet', boeuf: 'Bœuf', porc: 'Porc', agneau: 'Agneau', poisson: 'Poisson',
  fruits_de_mer: 'Fruits de mer', oeuf: 'Œufs', laitier: 'Produits laitiers', gluten: 'Gluten',
  fruits_a_coque: 'Fruits à coque', arachide: 'Arachide', soja: 'Soja', sesame: 'Sésame', legume: 'Légumes',
  fruit: 'Fruits', feculent: 'Féculents', legumineuse: 'Légumineuses', miel: 'Miel',
};
export const LIBELLES_CUISINES: Record<string, string> = {
  americaine: 'Américaine', asiatique: 'Asiatique', chinoise: 'Chinoise', egyptienne: 'Égyptienne',
  espagnole: 'Espagnole', francaise: 'Française', grecque: 'Grecque', indienne: 'Indienne',
  indonesienne: 'Indonésienne', italienne: 'Italienne', japonaise: 'Japonaise', libanaise: 'Libanaise',
  marocaine: 'Marocaine', mediterraneenne: 'Méditerranéenne', mexicaine: 'Mexicaine', scandinave: 'Scandinave',
  thailandaise: 'Thaïlandaise', tunisienne: 'Tunisienne', turque: 'Turque', vietnamienne: 'Vietnamienne',
};
export const LIBELLES_MATERIEL: Record<Materiel, string> = {
  four: 'Four', micro_ondes: 'Micro-ondes', airfryer: 'Airfryer', mixeur: 'Mixeur', plaques: 'Plaques de cuisson',
  cuiseur_riz: 'Cuiseur de riz',
};
/** Lundi d'abord ; 0 = dimanche, comme dans le cœur. */
export const JOURS_SEMAINE: readonly { jour: number; nom: string }[] = [
  { jour: 1, nom: 'Lundi' }, { jour: 2, nom: 'Mardi' }, { jour: 3, nom: 'Mercredi' }, { jour: 4, nom: 'Jeudi' },
  { jour: 5, nom: 'Vendredi' }, { jour: 6, nom: 'Samedi' }, { jour: 0, nom: 'Dimanche' },
];
export const CUISINES: readonly string[] = Object.keys(LIBELLES_CUISINES);

// ---------------------------------------------------------------------------------------------------------------
// Formulaire : les nombres restent du texte pendant la saisie (un champ peut être vide ou à moitié écrit)

export interface Formulaire {
  sexe: Sexe; age: string; tailleCm: string; poidsKg: string; activite: Activite; objectif: Objectif; cible: string;
  /** Rythme de perte en % (montré seulement si l'objectif est de perdre). */
  deficitPct: string;
  repartition: Record<Creneau, string>;
  /** Budget courses de la semaine en € ; vide pour un profil d'avant ce réglage. */
  budgetSemaine: string;
  regime: Regime; famillesExclues: string[]; ingredientsExclus: string[]; ingredientsAimes: string[];
  cuisinesPreferees: string[];
  temps: { semaine: Record<Creneau, string>; weekend: Record<Creneau, string> };
  materiel: Materiel[]; joursDejeunerEmporte: number[];
  restesActif: boolean; portionsParCuisson: string; conservationMaxJours: string;
  varieteJours: string; varieteJoursFavori: string;
  heureNotification: string; heuresRepas: Record<Creneau, string>; notificationsActives: boolean;
  /** Valeurs que l'écran ne montre pas : gardées telles quelles à l'enregistrement. */
  cache: {
    /** Budgets par repas enregistrés : le serveur les exige, le budget de la semaine les remplace dans le calcul. */
    budgets: Record<Creneau, number>;
    fuseau: string; horizonJours: number;
  };
}

const textes = (r: Record<Creneau, number>): Record<Creneau, string> => ({
  petit_dejeuner: String(r.petit_dejeuner), dejeuner: String(r.dejeuner), collation: String(r.collation), diner: String(r.diner),
});

export function versFormulaire(s: SaisieReglages): Formulaire {
  const { profil: p, preferences: pr, reglages: rg } = s;
  return {
    sexe: p.sexe, age: String(p.age), tailleCm: String(p.tailleCm), poidsKg: String(p.poidsKg),
    activite: p.activite, objectif: p.objectif, cible: p.cibleManuelleKcal === undefined ? '' : String(p.cibleManuelleKcal),
    deficitPct: String(p.deficitPct ?? DEFICIT.defaut),
    repartition: textes(p.repartition),
    budgetSemaine: p.budgetSemaineEur === undefined ? '' : String(p.budgetSemaineEur),
    regime: pr.regime, famillesExclues: [...pr.famillesExclues], ingredientsExclus: [...pr.ingredientsExclus],
    ingredientsAimes: [...pr.ingredientsAimes], cuisinesPreferees: [...pr.cuisinesPreferees],
    temps: { semaine: textes(pr.tempsMaxMin.semaine), weekend: textes(pr.tempsMaxMin.weekend) },
    materiel: [...pr.materiel], joursDejeunerEmporte: [...pr.joursDejeunerEmporte],
    restesActif: pr.restes.actif, portionsParCuisson: String(pr.restes.portionsParCuisson),
    conservationMaxJours: String(pr.restes.conservationMaxJours),
    varieteJours: String(pr.varieteJours), varieteJoursFavori: String(pr.varieteJoursFavori),
    heureNotification: rg.heureNotification, heuresRepas: { ...rg.heuresRepas }, notificationsActives: rg.notificationsActives,
    cache: { budgets: { ...p.budgets }, fuseau: rg.fuseau, horizonJours: rg.horizonJours },
  };
}

/** Nombre saisi (virgule ou point) ; NaN si vide ou illisible, ce qui le fait refuser par le serveur. */
export function lireNombre(texte: string): number {
  const t = texte.trim().replace(',', '.');
  return t === '' ? Number.NaN : Number(t);
}

const nombres = (r: Record<Creneau, string>): Record<Creneau, number> => ({
  petit_dejeuner: lireNombre(r.petit_dejeuner), dejeuner: lireNombre(r.dejeuner),
  collation: lireNombre(r.collation), diner: lireNombre(r.diner),
});

const dans = (n: number, min: number, max: number): boolean => Number.isFinite(n) && n >= min && n <= max;
const entierDans = (n: number, min: number, max: number): boolean => Number.isInteger(n) && n >= min && n <= max;

/**
 * Rythme de perte envoyé : celui saisi si l'objectif est de perdre (contrôlé avant l'envoi) ; sinon le champ est
 * caché, et sa valeur n'est gardée que si elle est valable (un texte à moitié saisi ne bloque pas l'enregistrement).
 */
function deficitEnvoye(f: Formulaire): number | undefined {
  const n = lireNombre(f.deficitPct);
  if (f.objectif === 'perte') return f.deficitPct.trim() === '' ? undefined : n;
  return dans(n, DEFICIT.min, DEFICIT.max) ? n : undefined;
}

/**
 * Saisie envoyée au serveur. Une cible personnelle vide est omise : le serveur remplace le profil en entier, donc une
 * cible enregistrée auparavant disparaît. Les budgets par repas enregistrés repartent tels quels (le serveur les
 * exige) ; le budget de la semaine, quand il est là, les remplace dans le calcul.
 */
export function versSaisie(f: Formulaire): SaisieReglages {
  const deficitPct = deficitEnvoye(f);
  const profil = {
    sexe: f.sexe, age: lireNombre(f.age), tailleCm: lireNombre(f.tailleCm), poidsKg: lireNombre(f.poidsKg),
    activite: f.activite, objectif: f.objectif,
    ...(f.cible.trim() === '' ? {} : { cibleManuelleKcal: lireNombre(f.cible) }),
    ...(deficitPct === undefined ? {} : { deficitPct }),
    ...(f.budgetSemaine.trim() === '' ? {} : { budgetSemaineEur: lireNombre(f.budgetSemaine) }),
    repartition: nombres(f.repartition), budgets: { ...f.cache.budgets },
  } satisfies Profil;
  return {
    profil,
    preferences: {
      regime: f.regime, famillesExclues: [...f.famillesExclues], ingredientsExclus: [...f.ingredientsExclus],
      ingredientsAimes: [...f.ingredientsAimes], cuisinesPreferees: [...f.cuisinesPreferees],
      tempsMaxMin: { semaine: nombres(f.temps.semaine), weekend: nombres(f.temps.weekend) },
      materiel: [...f.materiel], joursDejeunerEmporte: [...f.joursDejeunerEmporte].sort((a, b) => a - b),
      restes: {
        actif: f.restesActif, portionsParCuisson: lireNombre(f.portionsParCuisson), conservationMaxJours: lireNombre(f.conservationMaxJours),
      },
      varieteJours: lireNombre(f.varieteJours), varieteJoursFavori: lireNombre(f.varieteJoursFavori),
    },
    reglages: {
      fuseau: f.cache.fuseau, horizonJours: f.cache.horizonJours, heureNotification: f.heureNotification,
      heuresRepas: { ...f.heuresRepas }, notificationsActives: f.notificationsActives,
    },
  };
}

/** Le formulaire sans ses goûts : « Passer » sur cette étape. */
export function sansGouts(f: Formulaire): Formulaire {
  return { ...f, regime: 'aucun', famillesExclues: [], ingredientsExclus: [], ingredientsAimes: [], cuisinesPreferees: [] };
}

/** Besoin calorique du profil saisi, ou null tant que les chiffres ne sont pas valides. */
export function besoinDuFormulaire(f: Formulaire): { calcule: number; cible: number; manuel: boolean } | null {
  try {
    const { profil } = versSaisie({ ...f, cible: '' });
    const calcule = besoinCalorique(profil).cible;
    const manuelle = lireNombre(f.cible);
    if (f.cible.trim() === '' || Number.isNaN(manuelle)) return { calcule, cible: calcule, manuel: false };
    const avecCible = besoinCalorique({ ...profil, cibleManuelleKcal: manuelle });
    return { calcule, cible: avecCible.cible, manuel: avecCible.source === 'manuel' };
  } catch {
    return null;
  }
}

/** Somme des parts saisies (une part illisible compte pour 0), arrondie pour l'affichage en direct. */
export function totalRepartition(f: Pick<Formulaire, 'repartition'>): number {
  const somme = CRENEAUX.reduce((s, c) => {
    const n = lireNombre(f.repartition[c]);
    return s + (Number.isFinite(n) ? n : 0);
  }, 0);
  return Math.round(somme * 1e6) / 1e6;
}

// ---------------------------------------------------------------------------------------------------------------
// Erreurs : contrôles de l'écran et raisons du serveur

/** Sections du formulaire, dans l'ordre de l'écran Réglages (le premier lancement n'en montre qu'une partie). */
export type Etape = 'profil' | 'rythme' | 'repartition' | 'budgets' | 'gouts' | 'temps' | 'materiel' | 'restes' | 'variete' | 'heures';
export const ETAPES: readonly Etape[] = ['profil', 'rythme', 'repartition', 'budgets', 'gouts', 'temps', 'materiel', 'restes', 'variete', 'heures'];
/**
 * Clé d'une erreur : un champ (`age`, `taille`, `poids`, `cible`, `portions`, `conservation`, `varieteJours`,
 * `varieteFavori`) ou, à défaut, l'étape qui la porte (`budgets` et `rythme` n'ont qu'un champ chacune).
 */
export type CleErreur = 'age' | 'taille' | 'poids' | 'cible' | 'portions' | 'conservation' | 'varieteJours' | 'varieteFavori' | Etape;
export type Erreurs = Partial<Record<CleErreur, string[]>>;

const ETAPE_DE: Record<CleErreur, Etape> = {
  age: 'profil', taille: 'profil', poids: 'profil', cible: 'profil',
  portions: 'restes', conservation: 'restes', varieteJours: 'variete', varieteFavori: 'variete',
  profil: 'profil', rythme: 'rythme', repartition: 'repartition', budgets: 'budgets', gouts: 'gouts', temps: 'temps',
  materiel: 'materiel', restes: 'restes', variete: 'variete', heures: 'heures',
};
export const etapeDeCle = (c: CleErreur): Etape => ETAPE_DE[c];

/**
 * Mot-clé du message du serveur → clé. L'ordre compte : `cible` avant `profil`, champs précis avant l'étape. Les
 * réglages complets sont reconnus au début du message (le serveur commence par le nom du champ), pour qu'un
 * identifiant d'aliment cité dans un autre message ne les détourne pas. Un budget par repas (caché) n'a pas de règle :
 * il donne le message général.
 */
const REGLES: readonly [RegExp, CleErreur][] = [
  [/^budgetSemaine/i, 'budgets'],
  [/^r[ée]partition/i, 'repartition'],
  [/^deficit/i, 'rythme'],
  [/^portionsParCuisson/i, 'portions'],
  [/^conservation/i, 'conservation'],
  [/^restes/i, 'restes'],
  [/^varieteJoursFavori/i, 'varieteFavori'],
  [/^varieteJours/i, 'varieteJours'],
  [/\bage\b|âge/i, 'age'],
  [/taille/i, 'taille'],
  [/poids/i, 'poids'],
  [/cible/i, 'cible'],
  [/\bsexe\b|activit|objectif/i, 'profil'],
  [/r[ée]gime|famille|ingr[ée]dient|cuisine/i, 'gouts'],
  [/temps/i, 'temps'],
  [/mat[ée]riel|joursdejeunerempor/i, 'materiel'],
  [/heure|fuseau|notification|horizon/i, 'heures'],
];

/** Messages des contrôles, communs à l'écran et aux raisons du serveur. */
export const MESSAGES = {
  budget: `Le budget courses par semaine doit être compris entre ${BUDGET_SEMAINE.min} et ${nombre(BUDGET_SEMAINE.max)}${NB}€.`,
  somme: `La somme doit faire 100${NB}%.`,
  partMax: `${PART_MAX_PCT}${NB}% au plus par repas.`,
  part: `Indique une part en${NB}% pour chaque repas (0 pour le désactiver).`,
  rythme: `Le rythme de perte doit être compris entre ${DEFICIT.min} et ${DEFICIT.max}${NB}%.`,
  portions: `Indique entre ${PORTIONS.min} et ${PORTIONS.max} portions par cuisson.`,
  conservation: `Les restes se gardent de ${CONSERVATION.min} à ${CONSERVATION.max} jours.`,
  varieteJours: 'Indique au moins 1 jour avant de revoir un plat.',
  varieteFavori: 'Indique au moins 1 jour avant de revoir un favori.',
} as const;

const MESSAGES_ETAPE: Record<Etape, string> = {
  profil: 'Vérifie ton profil : sexe, activité et objectif.',
  rythme: MESSAGES.rythme,
  repartition: MESSAGES.part,
  budgets: MESSAGES.budget,
  gouts: "Un de tes choix de goûts n'est pas valide : retire-le puis réessaie.",
  temps: 'Indique un temps maximal valide pour chaque repas.',
  materiel: 'Vérifie ton matériel et tes jours de déjeuner à emporter.',
  restes: 'Vérifie tes réglages de restes.',
  variete: MESSAGES.varieteJours,
  heures: 'Vérifie tes heures.',
};
export const MESSAGE_GENERIQUE = "Une valeur n'est pas valide. Vérifie tes réglages.";

/** Raison du serveur reformulée en français, sans nom de champ ni identifiant technique. */
function messageFrancais(d: string, cle: CleErreur): string {
  switch (cle) {
    case 'age': return "L'âge doit être compris entre 14 et 100 ans.";
    case 'taille': return 'La taille doit être comprise entre 120 et 230 cm.';
    case 'poids': return 'Le poids doit être compris entre 30 et 300 kg.';
    case 'cible': {
      const mb = /\((\d+)\s*kcal\)/.exec(d);
      return mb?.[1] ? `Ta cible doit être au moins égale à ton métabolisme de base (${kcal(Number(mb[1]))}).` : 'Indique une cible en kcal, ou laisse le champ vide.';
    }
    case 'repartition':
      if (/somme/i.test(d)) return MESSAGES.somme;
      return /d[ée]passe/i.test(d) ? MESSAGES.partMax : MESSAGES.part;
    case 'portions': return MESSAGES.portions;
    case 'conservation': return MESSAGES.conservation;
    case 'varieteJours': return MESSAGES.varieteJours;
    case 'varieteFavori': return MESSAGES.varieteFavori;
    case 'heures':
      if (/fuseau/i.test(d)) return 'Fuseau horaire inconnu.';
      return /heure/i.test(d) ? 'Choisis une heure valide.' : MESSAGES_ETAPE.heures;
    default: return MESSAGES_ETAPE[cle];
  }
}

/**
 * Contrôles faits par l'écran avant tout envoi, sur les réglages que le plan 4 ajoute (budget de la semaine,
 * répartition, rythme, restes, variété) : mêmes bornes que le serveur, message sous le champ concerné. Le profil,
 * les goûts, les temps et les heures restent contrôlés par le serveur. `{}` : rien à redire.
 */
export function verifierFormulaire(f: Formulaire): Erreurs {
  const e: Erreurs = {};
  if (!dans(lireNombre(f.budgetSemaine), BUDGET_SEMAINE.min, BUDGET_SEMAINE.max)) e.budgets = [MESSAGES.budget];

  const parts = CRENEAUX.map((c) => lireNombre(f.repartition[c]));
  const repartition: string[] = [];
  if (parts.some((p) => !Number.isFinite(p) || p < 0)) repartition.push(MESSAGES.part);
  else {
    if (parts.some((p) => p > PART_MAX_PCT)) repartition.push(MESSAGES.partMax);
    if (Math.abs(parts.reduce((s, p) => s + p, 0) - 100) > 1e-9) repartition.push(MESSAGES.somme);
  }
  if (repartition.length > 0) e.repartition = repartition;

  if (f.objectif === 'perte' && !dans(lireNombre(f.deficitPct), DEFICIT.min, DEFICIT.max)) e.rythme = [MESSAGES.rythme];
  if (!entierDans(lireNombre(f.portionsParCuisson), PORTIONS.min, PORTIONS.max)) e.portions = [MESSAGES.portions];
  if (!entierDans(lireNombre(f.conservationMaxJours), CONSERVATION.min, CONSERVATION.max)) e.conservation = [MESSAGES.conservation];
  if (!entierDans(lireNombre(f.varieteJours), 1, Infinity)) e.varieteJours = [MESSAGES.varieteJours];
  if (!entierDans(lireNombre(f.varieteJoursFavori), 1, Infinity)) e.varieteFavori = [MESSAGES.varieteFavori];
  return e;
}

/** Les erreurs qui portent sur ces étapes seulement. */
export function erreursDesEtapes(e: Erreurs, etapes: readonly Etape[]): Erreurs {
  return Object.fromEntries((Object.entries(e) as [CleErreur, string[]][]).filter(([c]) => etapes.includes(etapeDeCle(c))));
}

export const aDesErreurs = (e: Erreurs): boolean => Object.values(e).some((l) => l !== undefined && l.length > 0);

/**
 * Classe les raisons d'un 400 `reglages_invalides`. Un champ ou une étape reconnus reçoivent la raison reformulée en
 * français ; le reste, y compris les valeurs que l'écran ne montre pas, donne un message général dans `autres`.
 */
export function classerErreurs(details: readonly string[]): { parCle: Erreurs; autres: string[] } {
  const parCle: Erreurs = {};
  const autres: string[] = [];
  for (const d of details) {
    const regle = REGLES.find(([motif]) => motif.test(d));
    if (!regle) {
      if (!autres.includes(MESSAGE_GENERIQUE)) autres.push(MESSAGE_GENERIQUE);
      continue;
    }
    const cle = regle[1];
    const message = messageFrancais(d, cle);
    const liste = parCle[cle] ?? [];
    if (!liste.includes(message)) liste.push(message);
    parCle[cle] = liste;
  }
  return { parCle, autres };
}

/** Clés d'erreur à effacer quand ces champs du formulaire changent. */
export function clesModifiees(p: Partial<Formulaire>): CleErreur[] {
  const cles: CleErreur[] = [];
  if ('age' in p) cles.push('age');
  if ('tailleCm' in p) cles.push('taille');
  if ('poidsKg' in p) cles.push('poids');
  if ('cible' in p) cles.push('cible');
  if ('sexe' in p || 'activite' in p || 'objectif' in p) cles.push('profil');
  if ('objectif' in p || 'deficitPct' in p) cles.push('rythme'); // le rythme se cache ou change
  if ('repartition' in p) cles.push('repartition');
  if ('budgetSemaine' in p) cles.push('budgets');
  if ('regime' in p || 'famillesExclues' in p || 'ingredientsExclus' in p || 'ingredientsAimes' in p || 'cuisinesPreferees' in p) cles.push('gouts');
  if ('temps' in p) cles.push('temps');
  if ('materiel' in p || 'joursDejeunerEmporte' in p) cles.push('materiel');
  if ('restesActif' in p) cles.push('restes');
  if ('portionsParCuisson' in p) cles.push('portions');
  if ('conservationMaxJours' in p) cles.push('conservation');
  if ('varieteJours' in p) cles.push('varieteJours');
  if ('varieteJoursFavori' in p) cles.push('varieteFavori');
  if ('heureNotification' in p || 'heuresRepas' in p || 'notificationsActives' in p) cles.push('heures');
  return cles;
}

/** Les erreurs sans celles des champs modifiés. */
export function sansErreurs(e: Erreurs, p: Partial<Formulaire>): Erreurs {
  const reste = { ...e };
  for (const c of clesModifiees(p)) delete reste[c];
  return reste;
}

/** Première étape (dans l'ordre de l'écran) qui porte une erreur, ou undefined. */
export function premiereEtapeEnErreur(parCle: Erreurs): Etape | undefined {
  return ETAPES.find((e) => (Object.entries(parCle) as [CleErreur, string[]][]).some(([c, l]) => l.length > 0 && etapeDeCle(c) === e));
}
