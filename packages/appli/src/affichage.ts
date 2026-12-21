/**
 * Fonctions d'affichage pures : nombres, kcal, euros, quantités, satiété, avertissements.
 *
 * Typographie (voir DESIGN.md) : milliers séparés par l'espace fine insécable de fr-FR (U+202F, fournie par Intl),
 * espace insécable (U+00A0) après « ≈ » et entre un nombre et son unité, pour qu'ils ne soient jamais coupés en fin de
 * ligne. Testing Library ramène ces espaces à une espace simple : `getByText('415 g')` trouve « 415 g ».
 */
import { CRENEAUX, KCAL_ECART, niveauSatiete } from '@cuisine/core';
import type { AjustementCible, Conseil, Creneau, Ecart, Ingredient, LigneRecette, RepasPlanifie } from '@cuisine/core';
import { HEURES_REPAS, repasPasse } from './horloge.ts';
import type { JourStocke } from './types.ts';

/** Espace insécable. */
export const NB = ' ';

const formats = new Map<number, Intl.NumberFormat>();

/** Nombre au format fr-FR avec exactement `decimales` décimales : `nombre(2760)` → « 2 760 », `nombre(6.8, 2)` → « 6,80 ». */
export function nombre(n: number, decimales = 0): string {
  let f = formats.get(decimales);
  if (!f) {
    f = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
    formats.set(decimales, f);
  }
  return f.format(n);
}

/** Calories, toujours présentées comme une estimation : « ≈ 2 760 kcal ». */
export function kcal(n: number): string {
  return `≈${NB}${nombre(n)}${NB}kcal`;
}

/** Coût, toujours présenté comme une estimation : « ≈ 6,80 € ». */
export function euros(n: number): string {
  return `≈${NB}${nombre(n, 2)}${NB}€`;
}

export type LibelleSatiete = 'Cale peu' | 'Cale bien' | 'Cale très bien';
const LIBELLES_SATIETE: Record<1 | 2 | 3, LibelleSatiete> = { 1: 'Cale peu', 2: 'Cale bien', 3: 'Cale très bien' };

/** Niveau de satiété (1 à 3 pastilles) et son libellé, à partir du score de 0 à 100 du cœur. */
export function satiete(score: number): { niveau: 1 | 2 | 3; libelle: LibelleSatiete } {
  const niveau = niveauSatiete(score);
  return { niveau, libelle: LIBELLES_SATIETE[niveau] };
}

/** Nom d'un créneau en minuscules : « petit-déjeuner », « déjeuner », « collation », « dîner ». */
export const NOMS_CRENEAUX: Readonly<Record<Creneau, string>> = {
  petit_dejeuner: 'petit-déjeuner', dejeuner: 'déjeuner', collation: 'collation', diner: 'dîner',
};
/** Le créneau avec son article : « le dîner », « la collation ». */
const AVEC_ARTICLE: Readonly<Record<Creneau, string>> = {
  petit_dejeuner: 'le petit-déjeuner', dejeuner: 'le déjeuner', collation: 'la collation', diner: 'le dîner',
};

const FORMAT_DATE = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** « jeudi 10 décembre » pour '2026-12-10' (date de calendrier, sans décalage horaire). */
export function dateLongue(iso: string): string {
  return FORMAT_DATE.format(new Date(`${iso}T00:00:00Z`));
}

/** « 12 h 30 » pour '12:30', « 7 h 30 » pour '07:30', « 19 h » pour '19:00'. */
export function heure(hhmm: string): string {
  const [h = '0', m = '00'] = hhmm.split(':');
  const heures = String(Number(h));
  return m === '00' ? `${heures}${NB}h` : `${heures}${NB}h${NB}${m}`;
}

const deuxChiffres = (n: number): string => String(n).padStart(2, '0');

/**
 * Phrase sous le titre du jour quand le plan affiché vient du téléphone et n'a pas pu être remis à jour : « Plan
 * enregistré sur ton téléphone le mardi 8 décembre à 7 h 31. » (`le` : l'instant où il a été gardé, heure du téléphone).
 */
export function planGarde(le: Date, horsLigne: boolean): string {
  const jour = `${le.getFullYear()}-${deuxChiffres(le.getMonth() + 1)}-${deuxChiffres(le.getDate())}`;
  const quand = `le ${dateLongue(jour)} à ${heure(`${le.getHours()}:${deuxChiffres(le.getMinutes())}`)}`;
  return horsLigne ? `Plan enregistré sur ton téléphone ${quand}.` : `Le serveur ne répond pas : voici ton plan enregistré ${quand}.`;
}

// ---------------------------------------------------------------------------------------------------------------
// Quantités

/** Noms d'unité qui ne se déduisent pas du nom de l'ingrédient (singulier, pluriel). */
const NOMS_UNITE: Readonly<Record<string, readonly [string, string]>> = {
  oeufs: ['œuf', 'œufs'],
  ail: ["gousse d'ail", "gousses d'ail"],
  pain_complet: ['tranche de pain complet', 'tranches de pain complet'],
  pain_pita: ['pain pita', 'pains pita'],
  mozzarella: ['boule de mozzarella', 'boules de mozzarella'],
  ciboulette_fraiche: ['bouquet de ciboulette', 'bouquets de ciboulette'],
  basilic_frais: ['bouquet de basilic', 'bouquets de basilic'],
  abricots_secs: ['abricot sec', 'abricots secs'],
  dattes: ['datte', 'dattes'],
  galette_riz: ['galette de riz soufflé', 'galettes de riz soufflé'],
  biscottes_completes: ['biscotte complète', 'biscottes complètes'],
};
const LIAISONS = new Set(['de', 'du', 'des', 'à', 'au', 'aux', 'en']);

/** « oignon rouge » → « oignons rouges » ; les mots après « de », « à »… restent au singulier. */
function pluriel(nom: string): string {
  const mots = nom.split(' ');
  const fin = mots.findIndex((m) => LIAISONS.has(m) || m.startsWith("d'"));
  return mots.map((m, i) => ((fin === -1 || i < fin) && !/[sxz]$/.test(m) ? `${m}s` : m)).join(' ');
}

/** Nom de l'unité d'un ingrédient compté à la pièce, accordé : « 1 œuf », « 2 oignons ». */
function nomUnite(ing: Ingredient, n: number): string {
  const connu = NOMS_UNITE[ing.id];
  if (connu) return n > 1 ? connu[1] : connu[0];
  const nom = ing.nom.replace(/\s*\(.*\)\s*/g, ' ').trim();
  const minuscule = nom.charAt(0).toLocaleLowerCase('fr-FR') + nom.slice(1);
  return n > 1 ? pluriel(minuscule) : minuscule;
}

/** Masse ou volume arrondi : à 5 au-delà de 50, à 1 en dessous (au moins 1) ; en kg ou en L à partir de 1 000. */
function masse(q: number, unite: 'g' | 'ml'): string {
  const arrondi = Math.max(1, q > 50 ? Math.round(q / 5) * 5 : Math.round(q));
  if (arrondi < 1000) return `${nombre(arrondi)}${NB}${unite}`;
  const grand = Math.round(arrondi / 100) / 10;
  return `${nombre(grand, Number.isInteger(grand) ? 0 : 1)}${NB}${unite === 'g' ? 'kg' : 'L'}`;
}

/**
 * Quantité lisible d'une ligne de recette pour une portion au facteur donné. Seules les lignes ajustables suivent le
 * facteur. Pièces : nombre entier le plus proche, au moins 1, avec le nom accordé (« 3 œufs », jamais « 2,7 œufs »).
 */
export function quantite(ligne: LigneRecette, ing: Ingredient, facteur: number): string {
  const q = ligne.ajustable ? ligne.quantite * facteur : ligne.quantite;
  if (ligne.unite === 'unite') {
    const n = Math.max(1, Math.round(q));
    return `${nombre(n)}${NB}${nomUnite(ing, n)}`;
  }
  return masse(q, ligne.unite);
}

/** Les protéines de soja texturées sont pesées réhydratées : on les achète et on les dose sèches (÷ 2,5). */
const REHYDRATATION_PST = 2.5;

/** « ≈ 40 g sec » pour 100 g de protéines de soja texturées réhydratées ; null pour tout autre ingrédient. */
export function poidsSec(ing: Ingredient, grammes: number): string | null {
  if (!ing.id.includes('pst')) return null;
  return `≈${NB}${masse(grammes / REHYDRATATION_PST, 'g')} sec`;
}

// ---------------------------------------------------------------------------------------------------------------
// Avertissements du serveur (§5 de la spec de l'appli)

/** Première lettre en majuscule : « Mardi 1 décembre ». */
export const majuscule = (s: string): string => s.charAt(0).toLocaleUpperCase('fr-FR') + s.slice(1);
const entier = (x: string | undefined): number | undefined =>
  x !== undefined && /^-?\d+$/.test(x) ? Number(x) : undefined;
const creneau = (x: string | undefined): Creneau | undefined =>
  CRENEAUX.includes(x as Creneau) ? (x as Creneau) : undefined;
const date = (x: string | undefined): string | undefined =>
  x !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(`${x}T00:00:00Z`)) ? x : undefined;
const POUR_TROUVER = 'Pour trouver des repas qui conviennent';

/** Une phrase par code ; undefined si les paramètres du code sont illisibles. */
const PHRASES: Readonly<Record<string, (p: string[]) => string | undefined>> = {
  journee_allegee: ([k]) => {
    const n = entier(k);
    return n !== undefined && n > 0 ? `Journée allégée de ${kcal(n)} par rapport à ta cible.` : undefined;
  },
  journee_depassee: ([k]) => {
    const n = entier(k);
    return n !== undefined && n > 0
      ? `Journée plus copieuse que prévu : ${kcal(n)} au-dessus de ta cible, rien à compenser demain.`
      : undefined;
  },
  journee_hors_tolerance: ([k]) => {
    const n = entier(k);
    if (n === undefined || n === 0) return undefined;
    const sens = n > 0 ? 'au-dessus de' : 'en dessous de';
    return `La journée est ${kcal(Math.abs(n))} ${sens} ta cible : aucune combinaison ne tombait plus près.`;
  },
  aucune_recette: ([c]) => {
    const x = creneau(c);
    return x && `Aucune recette ne convient pour ${AVEC_ARTICLE[x]} avec tes réglages actuels.`;
  },
  repas_non_modifiable: ([c]) => {
    const x = creneau(c);
    return x && `Impossible de changer ${AVEC_ARTICLE[x]} : son heure est passée, ou ce repas n'est plus prévu.`;
  },
  reste_perdu: ([d, c]) => {
    const j = date(d);
    const x = creneau(c);
    return j && x && `Le reste prévu pour ${AVEC_ARTICLE[x]} du ${dateLongue(j)} n'a pas trouvé d'autre place dans le plan.`;
  },
  restes_replanifies: ([k]) => {
    const n = entier(k);
    if (n === undefined || n < 1) return undefined;
    return n === 1 ? '1 repas prévu en reste a été replanifié.' : `${n} repas prévus en restes ont été replanifiés.`;
  },
  portions_achetees_perdues: (p) => {
    const n = entier(p.at(-1));
    if (p.length < 2 || n === undefined || n < 1) return undefined;
    return n === 1
      ? "1 portion déjà achetée n'a plus de place dans le plan."
      : `${n} portions déjà achetées n'ont plus de place dans le plan.`;
  },
  aucun_repas_a_planifier: () => 'Aucun repas à planifier ce jour-là.',
  budget_semaine_depasse: ([t]) => {
    const total = t !== undefined && /^\d+(\.\d+)?$/.test(t) ? Number(t) : undefined;
    return total === undefined ? undefined
      : `La liste de la semaine dépasse ton budget (${euros(total)}) : aucun plan complet ne coûtait moins.`;
  },
  // Relâchements (§4.4), dans l'ordre où le planificateur les applique.
  variete: () => `${POUR_TROUVER}, des plats récents reviennent plus tôt que d'habitude.`,
  budget: () => `${POUR_TROUVER}, le budget d'un repas est un peu dépassé (jusqu'à +25${NB}%).`,
  calories: () => `${POUR_TROUVER}, les calories d'un repas s'écartent un peu plus de sa cible (jusqu'à ±20${NB}%).`,
};

/**
 * Phrase française pour un avertissement du serveur (`journee_allegee:120`, `reste_perdu:<date>:<créneau>`…) ou un
 * relâchement (`variete`, `budget`, `calories`). Un code inconnu ou illisible donne « Remarque : <code> ».
 */
export function avertissement(code: string): string {
  const [nom = '', ...parametres] = code.split(':');
  const phrase = Object.hasOwn(PHRASES, nom) ? PHRASES[nom]?.(parametres) : undefined;
  return phrase ? majuscule(phrase) : `Remarque : ${code}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Journée : totaux et prochain repas (Aujourd'hui et résumé de Progrès)

export interface Totaux { kcal: number; cout: number; proteines: number; fibres: number; incomplet: boolean }

/** Totaux d'un jour : les repas désactivés ne comptent pas ; un repas mangé ailleurs compte pour ses kcal déclarées. */
export function totauxDuJour(j: JourStocke, repartition?: Readonly<Record<Creneau, number>>): Totaux {
  const t: Totaux = { kcal: 0, cout: 0, proteines: 0, fibres: 0, incomplet: false };
  for (const r of j.plan.repas) {
    if (r.statut === 'desactive') continue;
    if (r.statut === 'mange_ailleurs') {
      // Sans kcal précisées, le serveur compte la part du créneau dans la cible du jour (répartition en %) ; à défaut,
      // la cible du créneau portée par le plan ; sinon le total est incomplet.
      const declarees = j.ajustements.mangeAilleurs[r.creneau];
      const cible = j.plan.cibles.cibles[r.creneau];
      const part = repartition?.[r.creneau];
      if (typeof declarees === 'number') t.kcal += declarees;
      else if (typeof part === 'number') t.kcal += (j.plan.cibles.cibleJourKcal * part) / 100;
      else if (typeof cible === 'number') t.kcal += cible;
      else t.incomplet = true;
      continue;
    }
    t.kcal += r.nutriments.kcal;
    t.cout += r.coutEur;
    t.proteines += r.nutriments.proteines;
    t.fibres += r.nutriments.fibres;
  }
  return t;
}

/** Le prochain repas d'aujourd'hui : le premier repas prévu dont l'heure plus 60 minutes n'est pas passée. */
export function prochainRepas(
  jour: JourStocke, maintenant: Date, heures: Readonly<Record<Creneau, string>> = HEURES_REPAS,
): RepasPlanifie | undefined {
  return jour.plan.repas.find((r) => r.statut === 'prevu' && !repasPasse(r.date, r.creneau, maintenant, heures));
}

// ---------------------------------------------------------------------------------------------------------------
// Progrès : poids, dates, ajustements de cible et conseils

/** « 82,4 kg ». */
export function poidsTexte(kg: number): string {
  return `${nombre(kg, 1)}${NB}kg`;
}

const FORMAT_MOIS = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' });

/** Date estimée, à dix jours près : « ≈ début mai » (jours 1–10), « ≈ mi-mai » (11–20), « ≈ fin mai » (21 et plus). */
export function arriveeTexte(date: string): string {
  const mois = FORMAT_MOIS.format(new Date(`${date}T00:00:00Z`));
  const jour = Number(date.slice(8, 10));
  if (jour <= 10) return `≈${NB}début ${mois}`;
  if (jour <= 20) return `≈${NB}mi-${mois}`;
  return `≈${NB}fin ${mois}`;
}

const kgSemaine = (x: number): string => `${nombre(Math.round(Math.abs(x) * 10) / 10, 1).replace(/,0$/, '')}${NB}kg`;

/** Une phrase pour le dernier ajustement de la cible (§6.4) : ce qui a été constaté, puis ce qui a été décidé. */
export function phraseAjustement(a: AjustementCible): string {
  const nouvelle = `≈${NB}${nombre(a.nouvelleKcal)}${NB}kcal`;
  if (a.raison === 'depart') return `Cible de départ : ${nouvelle}.`;
  if (a.raison === 'manuel') return `Cible réglée par toi : ${nouvelle}.`;
  const prevu = nombre(a.rythmeKgSemaine, a.rythmeKgSemaine * 100 % 10 === 0 ? 1 : 2);
  const pente = a.penteKgSemaine;
  const constat = pente === null ? `Ton rythme prévu est de ${prevu} kg par semaine`
    : pente <= 0 ? `Tu perds ≈${NB}${kgSemaine(pente)} par semaine pour ${prevu} prévu`
      : `Ton poids de tendance monte de ≈${NB}${kgSemaine(pente)} par semaine pour ${prevu} kg de perte prévu`;
  const ecart = Math.abs(a.nouvelleKcal - a.ancienneKcal);
  switch (a.raison) {
    case 'lente': return `${constat} : cible baissée de ${ecart}${NB}kcal.`;
    case 'rapide': return `${constat} : cible relevée de ${ecart}${NB}kcal.`;
    case 'plancher': return `${constat}, mais tu es déjà à ton plancher : cible inchangée.`;
    case 'dans_le_rythme': return `${constat} : tu es dans le rythme, cible inchangée.`;
  }
}

/** Une phrase par conseil du bilan : une piste, jamais un reproche ni une consigne. */
export function phraseConseil(c: Conseil): string {
  const n = c.valeur ?? 0;
  switch (c.code) {
    case 'fringales_soir':
      return `Fringales le soir ${n} jours cette semaine : une collation riche en protéines en fin d'après-midi peut aider.`;
    case 'fringales_apres_midi':
      return `Fringales l'après-midi ${n} jours cette semaine : une collation avec des protéines et des fibres cale plus longtemps.`;
    case 'fringales_matin':
      return `Fringales le matin ${n} jours cette semaine : un petit-déjeuner plus riche en protéines peut aider.`;
    case 'ecarts':
      return `${n} écarts cette semaine : rien à compenser, reprends simplement ton plan au prochain repas.`;
    case 'proteines':
      return `Objectif de protéines manqué ${n} jours : ajouter une source de protéines à un repas suffit souvent.`;
    case 'creneau_saute':
      return `${majuscule(c.creneau ? AVEC_ARTICLE[c.creneau] : 'un repas')} est souvent passé : s'il ne te convient pas, tu peux le désactiver.`;
    case 'pesee_ancienne':
      return 'Ta dernière pesée date un peu : une pesée le matin, à jeun, aide à garder ta cible juste.';
    case 'perte_rapide':
      return 'Tu perds plus vite que prévu : ta cible a été relevée un peu pour garder de l\'énergie.';
    case 'encouragement':
      if (c.motif === 'poids') return `Bravo : ≈${NB}${nombre(n, 1)}${NB}kg de moins cette semaine.`;
      if (c.motif === 'proteines') return 'Objectif de protéines tenu : continue comme ça.';
      return `${n} repas comme prévu cette semaine : belle régularité.`;
  }
}

/** Poids saisi en kg : virgule ou point, une décimale au plus, de 30 à 300 ; null sinon. */
export function lirePoidsKg(saisie: string): number | null {
  const t = saisie.trim().replace(/\s*kg$/i, '').trim();
  if (!/^\d{2,3}([.,]\d)?$/.test(t)) return null;
  const kg = Number(t.replace(',', '.'));
  return kg >= 30 && kg <= 300 ? kg : null;
}

/** Kcal des écarts « J'ai craqué » d'un jour (petit 200, moyen 500, gros 1 000). */
export function kcalEcarts(ecarts: readonly Ecart[]): number {
  return ecarts.reduce((s, e) => s + KCAL_ECART[e.taille], 0);
}
