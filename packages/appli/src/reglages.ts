/**
 * Réglages : valeurs par défaut du premier lancement, passage du formulaire (texte saisi) à la saisie envoyée au
 * serveur, et classement des raisons d'un 400 `reglages_invalides` par étape et par champ. Tout est pur et testé
 * par les écrans.
 */
import { besoinCalorique, CRENEAUX, MATERIELS, REPARTITION_DEFAUT, TEMPS_MAX_DEFAUT } from '@cuisine/core';
import type { Activite, Creneau, Materiel, Objectif, Preferences, Profil, Regime, Sexe } from '@cuisine/core';
import { kcal } from './affichage.ts';
import type { Reglages } from './types.ts';

export interface SaisieReglages { profil: Profil; preferences: Preferences; reglages: Reglages }

export const SAISIE_DEFAUT: SaisieReglages = {
  profil: {
    sexe: 'homme', age: 30, tailleCm: 180, poidsKg: 80, activite: 'moderee', objectif: 'maintien',
    repartition: { ...REPARTITION_DEFAUT },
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
  budgets: Record<Creneau, string>;
  regime: Regime; famillesExclues: string[]; ingredientsExclus: string[]; ingredientsAimes: string[];
  cuisinesPreferees: string[];
  temps: { semaine: Record<Creneau, string>; weekend: Record<Creneau, string> };
  materiel: Materiel[]; joursDejeunerEmporte: number[];
  heureNotification: string; heuresRepas: Record<Creneau, string>; notificationsActives: boolean;
  /** Valeurs que l'écran ne montre pas : gardées telles quelles à l'enregistrement. */
  cache: {
    repartition: Record<Creneau, number>; deficitPct?: number;
    restes: Preferences['restes']; varieteJours: number; varieteJoursFavori: number;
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
    budgets: textes(p.budgets),
    regime: pr.regime, famillesExclues: [...pr.famillesExclues], ingredientsExclus: [...pr.ingredientsExclus],
    ingredientsAimes: [...pr.ingredientsAimes], cuisinesPreferees: [...pr.cuisinesPreferees],
    temps: { semaine: textes(pr.tempsMaxMin.semaine), weekend: textes(pr.tempsMaxMin.weekend) },
    materiel: [...pr.materiel], joursDejeunerEmporte: [...pr.joursDejeunerEmporte],
    heureNotification: rg.heureNotification, heuresRepas: { ...rg.heuresRepas }, notificationsActives: rg.notificationsActives,
    cache: {
      repartition: { ...p.repartition }, ...(p.deficitPct === undefined ? {} : { deficitPct: p.deficitPct }),
      restes: { ...pr.restes }, varieteJours: pr.varieteJours, varieteJoursFavori: pr.varieteJoursFavori,
      fuseau: rg.fuseau, horizonJours: rg.horizonJours,
    },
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

/**
 * Saisie envoyée au serveur. Une cible personnelle vide est omise : le serveur remplace le profil en entier, donc une
 * cible enregistrée auparavant disparaît.
 */
export function versSaisie(f: Formulaire): SaisieReglages {
  const profil = {
    sexe: f.sexe, age: lireNombre(f.age), tailleCm: lireNombre(f.tailleCm), poidsKg: lireNombre(f.poidsKg),
    activite: f.activite, objectif: f.objectif,
    ...(f.cible.trim() === '' ? {} : { cibleManuelleKcal: lireNombre(f.cible) }),
    ...(f.cache.deficitPct === undefined ? {} : { deficitPct: f.cache.deficitPct }),
    repartition: { ...f.cache.repartition }, budgets: nombres(f.budgets),
  } satisfies Profil;
  return {
    profil,
    preferences: {
      regime: f.regime, famillesExclues: [...f.famillesExclues], ingredientsExclus: [...f.ingredientsExclus],
      ingredientsAimes: [...f.ingredientsAimes], cuisinesPreferees: [...f.cuisinesPreferees],
      tempsMaxMin: { semaine: nombres(f.temps.semaine), weekend: nombres(f.temps.weekend) },
      materiel: [...f.materiel], joursDejeunerEmporte: [...f.joursDejeunerEmporte].sort((a, b) => a - b),
      restes: { ...f.cache.restes }, varieteJours: f.cache.varieteJours, varieteJoursFavori: f.cache.varieteJoursFavori,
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

export const budgetDuJour = (f: Formulaire): number =>
  CRENEAUX.reduce((somme, c) => somme + (Number.isNaN(lireNombre(f.budgets[c])) ? 0 : lireNombre(f.budgets[c])), 0);

// ---------------------------------------------------------------------------------------------------------------
// Erreurs du serveur

export type Etape = 'profil' | 'budgets' | 'gouts' | 'temps' | 'materiel' | 'heures';
export const ETAPES: readonly Etape[] = ['profil', 'budgets', 'gouts', 'temps', 'materiel', 'heures'];
/** Clé d'une erreur : un champ (`age`, `taille`, `poids`, `cible`) ou, à défaut, l'étape qui la porte. */
export type CleErreur = 'age' | 'taille' | 'poids' | 'cible' | Etape;
export type Erreurs = Partial<Record<CleErreur, string[]>>;

const ETAPE_DE: Record<CleErreur, Etape> = {
  age: 'profil', taille: 'profil', poids: 'profil', cible: 'profil',
  profil: 'profil', budgets: 'budgets', gouts: 'gouts', temps: 'temps', materiel: 'materiel', heures: 'heures',
};
export const etapeDeCle = (c: CleErreur): Etape => ETAPE_DE[c];

/** Mot-clé du message du serveur → clé. L'ordre compte : `cible` avant `profil`, champs précis avant l'étape. */
const REGLES: readonly [RegExp, CleErreur][] = [
  [/\bage\b|âge/i, 'age'],
  [/taille/i, 'taille'],
  [/poids/i, 'poids'],
  [/cible/i, 'cible'],
  [/\bsexe\b|activit|objectif|r[ée]partition/i, 'profil'],
  [/budget/i, 'budgets'],
  [/r[ée]gime|famille|ingr[ée]dient|cuisine/i, 'gouts'],
  [/temps/i, 'temps'],
  [/mat[ée]riel|joursdejeunerempor/i, 'materiel'],
  [/heure|fuseau|notification|horizon/i, 'heures'],
];

const MESSAGES_ETAPE: Record<Etape, string> = {
  profil: 'Vérifie ton profil : sexe, activité et objectif.',
  budgets: 'Indique un budget pour chaque repas.',
  gouts: "Un de tes choix de goûts n'est pas valide : retire-le puis réessaie.",
  temps: 'Indique un temps maximal valide pour chaque repas.',
  materiel: 'Vérifie ton matériel et tes jours de déjeuner à emporter.',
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
    case 'heures':
      if (/fuseau/i.test(d)) return 'Fuseau horaire inconnu.';
      return /heure/i.test(d) ? 'Choisis une heure valide.' : MESSAGES_ETAPE.heures;
    default: return MESSAGES_ETAPE[cle];
  }
}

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
  if ('budgets' in p) cles.push('budgets');
  if ('regime' in p || 'famillesExclues' in p || 'ingredientsExclus' in p || 'ingredientsAimes' in p || 'cuisinesPreferees' in p) cles.push('gouts');
  if ('temps' in p) cles.push('temps');
  if ('materiel' in p || 'joursDejeunerEmporte' in p) cles.push('materiel');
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
