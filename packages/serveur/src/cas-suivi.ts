import {
  ajouterJours, besoinCalorique, decisionCible, jourSemaine, objectifProteines, optionsRythme, plancherKcal, RYTHMES,
  suiviActif, vueProgres,
} from '@cuisine/core';
import type {
  AjustementCible, Ecart, Fringale, MomentFringale, ObjectifPoids, Profil, RaisonAjustement, RythmePerte, TailleEcart,
  VueProgres,
} from '@cuisine/core';
import type { FabriqueRng } from './cas-plan.ts';
import { recalculerEtAssurer } from './cas-reglages.ts';
import { ErreurMetier } from './etat.ts';
import type { EtatUtilisateur, Reference, Resultat } from './etat.ts';

export const MOMENTS_FRINGALE: readonly MomentFringale[] = ['matin', 'apres_midi', 'soir'];
export const TAILLES_ECART: readonly TailleEcart[] = ['petit', 'moyen', 'gros'];
/** Une pesée se saisit, se corrige ou se supprime pendant 7 jours : aujourd'hui et les 6 jours précédents (§6.2). */
const JOURS_PESEE = 7;
/** La question de la fringale se modifie jusqu'au lendemain (§6.7). */
const JOURS_FRINGALE = 2;
const POIDS_MIN_KG = 30;
const POIDS_MAX_KG = 300;
/** Raisons d'un contrôle du lundi : au plus un par lundi. */
const RAISONS_HEBDOMADAIRES: readonly RaisonAjustement[] = ['lente', 'plancher', 'dans_le_rythme', 'rapide'];

const arrondi1 = (x: number): number => Math.round(x * 10) / 10;
const parDate = (a: { date: string }, b: { date: string }): number => a.date.localeCompare(b.date);
/** Résultat d'une action du suivi qui ne replanifie rien. */
const sansReplanifier = (etat: EtatUtilisateur): Resultat => ({ etat, avertissements: [], achatsEnPlus: [] });

/** Ce que l'écran Aujourd'hui montre du suivi : fringales d'aujourd'hui et d'hier, écarts d'aujourd'hui. */
export interface SuiviJour { aujourdhui: string; fringales: Fringale[]; ecarts: Ecart[]; objectifProteinesG: number }

/** `suivi` et `progres` de chaque réponse de plan. */
export function vueSuivi(etat: EtatUtilisateur, aujourdhui: string): { suivi: SuiviJour; progres: VueProgres } {
  const hier = ajouterJours(aujourdhui, -1);
  return {
    suivi: {
      aujourdhui,
      fringales: etat.fringales.filter((f) => f.date === hier || f.date === aujourdhui).sort(parDate),
      ecarts: etat.ecarts.filter((e) => e.date === aujourdhui),
      objectifProteinesG: objectifProteines(etat.profil),
    },
    progres: vueProgres({
      profil: etat.profil, jours: etat.jours, pesees: etat.pesees, fringales: etat.fringales, ecarts: etat.ecarts,
      ajustements: etat.ajustementsCible,
    }, aujourdhui),
  };
}

/** Date ni future (`requete_invalide`), ni plus ancienne que les `jours` derniers jours (`jour_passe`). */
function controlerDate(date: string, aujourdhui: string, jours: number): void {
  if (date > aujourdhui) throw new ErreurMetier('requete_invalide', ['date future']);
  if (date < ajouterJours(aujourdhui, 1 - jours)) throw new ErreurMetier('jour_passe');
}

/** Poids en kg, arrondi à une décimale, de 30 à 300 (`requete_invalide` sinon). */
function poidsValide(kg: number, champ: string): number {
  const p = arrondi1(kg);
  if (!(p >= POIDS_MIN_KG && p <= POIDS_MAX_KG)) throw new ErreurMetier('requete_invalide', [`${champ} : de 30 à 300 kg`]);
  return p;
}

/** Poids du moment : la pesée la plus récente des 7 derniers jours, sinon le poids du profil (§6.1). */
function poidsDuMoment(etat: EtatUtilisateur, aujourdhui: string): number {
  const debut = ajouterJours(aujourdhui, 1 - JOURS_PESEE);
  return etat.pesees.filter((p) => p.date >= debut && p.date <= aujourdhui).sort(parDate).at(-1)?.poidsKg ?? etat.profil.poidsKg;
}

/** Pesée du jour `date` (§6.2) : la dernière remplace ; `null` la supprime. Le profil ne change pas. */
export function enregistrerPesee(etat: EtatUtilisateur, aujourdhui: string, date: string, poidsKg: number | null): Resultat {
  controlerDate(date, aujourdhui, JOURS_PESEE);
  const autres = etat.pesees.filter((p) => p.date !== date);
  const pesees = poidsKg === null ? autres : [...autres, { date, poidsKg: poidsValide(poidsKg, 'poidsKg') }].sort(parDate);
  return sansReplanifier({ ...etat, pesees });
}

/** Réponse à « Fringale aujourd'hui ? » (§6.7) pour aujourd'hui ou hier ; `[]` : « Non ». */
export function repondreFringale(
  etat: EtatUtilisateur, aujourdhui: string, date: string, moments: readonly MomentFringale[],
): Resultat {
  const inconnus = moments.filter((m) => !MOMENTS_FRINGALE.includes(m));
  if (inconnus.length > 0) throw new ErreurMetier('requete_invalide', inconnus.map((m) => `moment inconnu : ${String(m)}`));
  controlerDate(date, aujourdhui, JOURS_FRINGALE);
  const fringale: Fringale = { date, moments: MOMENTS_FRINGALE.filter((m) => moments.includes(m)) };
  return sansReplanifier({ ...etat, fringales: [...etat.fringales.filter((f) => f.date !== date), fringale].sort(parDate) });
}

/**
 * « J'ai craqué » (§6.7) : écart du jour, sans compensation (aucune replanification). Id `AAAA-MM-JJ:n`, n après le plus
 * grand déjà pris ce jour-là : jamais celui d'un écart encore enregistré.
 */
export function ajouterEcart(etat: EtatUtilisateur, aujourdhui: string, taille: TailleEcart): Resultat {
  if (!TAILLES_ECART.includes(taille)) throw new ErreurMetier('requete_invalide', [`taille inconnue : ${String(taille)}`]);
  const prefixe = `${aujourdhui}:`;
  const pris = etat.ecarts.filter((e) => e.id.startsWith(prefixe)).map((e) => Number(e.id.slice(prefixe.length)))
    .filter(Number.isInteger);
  const ecart: Ecart = { id: `${prefixe}${Math.max(0, ...pris) + 1}`, date: aujourdhui, taille };
  return sansReplanifier({ ...etat, ecarts: [...etat.ecarts, ecart] });
}

/** Annule un écart du jour même (§6.7). Inconnu : `repas_absent` ; d'un autre jour : `jour_passe`. */
export function annulerEcart(etat: EtatUtilisateur, aujourdhui: string, id: string): Resultat {
  const ecart = etat.ecarts.find((e) => e.id === id);
  if (!ecart) throw new ErreurMetier('repas_absent', ['écart inconnu']);
  if (ecart.date !== aujourdhui) throw new ErreurMetier('jour_passe');
  return sansReplanifier({ ...etat, ecarts: etat.ecarts.filter((e) => e.id !== id) });
}

/**
 * Objectif de poids (§6.1). Création (aucun objectif actif) : objectif de profil `perte`, départ = poids du moment
 * (pesée des 7 derniers jours, sinon profil) à aujourd'hui, cible manuelle = cible de départ du rythme (comme
 * `progres.optionsRythme`), ajustement `depart`, replanification. Objectif actif : le seul poids visé ne change ni le
 * départ ni la cible ; un autre rythme recalcule la cible au poids du moment (ajustement `depart`, départ gardé).
 * Poids visé ≥ départ, rythme inconnu ou au-delà de 1 % du poids par semaine : `requete_invalide`.
 */
export function fixerObjectif(
  etat: EtatUtilisateur, ref: Reference, aujourdhui: string, o: { poidsViseKg: number; rythmeKgSemaine: RythmePerte },
  rng: () => number, fabriqueRng?: FabriqueRng,
): Resultat {
  const { profil } = etat;
  const poidsViseKg = poidsValide(o.poidsViseKg, 'poidsViseKg');
  const rythmeKgSemaine = o.rythmeKgSemaine;
  if (!RYTHMES.includes(rythmeKgSemaine)) {
    throw new ErreurMetier('requete_invalide', [`rythmeKgSemaine : ${RYTHMES.join(', ')} kg par semaine`]);
  }
  const actif = suiviActif(profil) ? profil.objectifPoids : undefined;
  const poidsMoment = poidsDuMoment(etat, aujourdhui);
  const poidsDepartKg = actif?.poidsDepartKg ?? poidsMoment;
  if (poidsViseKg >= poidsDepartKg) {
    throw new ErreurMetier('requete_invalide', [`poidsViseKg : sous le poids de départ (${poidsDepartKg} kg)`]);
  }
  if (actif && actif.rythmeKgSemaine === rythmeKgSemaine) {
    return sansReplanifier(actif.poidsViseKg === poidsViseKg ? etat : { ...etat, profil: { ...profil, objectifPoids: { ...actif, poidsViseKg } } });
  }
  const option = optionsRythme({ ...profil, poidsKg: poidsMoment }).find((x) => x.rythme === rythmeKgSemaine);
  if (!option?.autorise) {
    throw new ErreurMetier('requete_invalide', [`rythmeKgSemaine : au plus 1 % du poids (${poidsMoment} kg) par semaine`]);
  }
  const objectifPoids: ObjectifPoids = actif
    ? { ...actif, poidsViseKg, rythmeKgSemaine }
    : { poidsViseKg, rythmeKgSemaine, poidsDepartKg, dateDepart: aujourdhui };
  const neuf: Profil = { ...profil, objectif: 'perte', objectifPoids, cibleManuelleKcal: option.kcal };
  const ajustement: AjustementCible = {
    date: aujourdhui, ancienneKcal: besoinCalorique(profil).cible, nouvelleKcal: option.kcal, raison: 'depart',
    penteKgSemaine: null, rythmeKgSemaine,
  };
  const suite: EtatUtilisateur = { ...etat, profil: neuf, ajustementsCible: [...etat.ajustementsCible, ajustement] };
  // Création : priorité aux protéines et objectif protéines changent aussi le plan.
  if (actif && besoinCalorique(neuf).cible === besoinCalorique(profil).cible) return sansReplanifier(suite);
  return recalculerEtAssurer(suite, ref, aujourdhui, ['cibles'], rng, fabriqueRng);
}

/** Fin de l'objectif (§6.1, objectif atteint) : maintien, cible calculée, replanification. Sans objectif : rien. */
export function terminerObjectif(
  etat: EtatUtilisateur, ref: Reference, aujourdhui: string, rng: () => number, fabriqueRng?: FabriqueRng,
): Resultat {
  if (etat.profil.objectifPoids === undefined) return sansReplanifier(etat);
  const { objectifPoids: _objectif, cibleManuelleKcal: _cible, ...profil } = etat.profil;
  return recalculerEtAssurer({ ...etat, profil: { ...profil, objectif: 'maintien' } }, ref, aujourdhui, ['cibles'], rng, fabriqueRng);
}

/**
 * Contrôle du lundi (§6.4) : une fois par lundi, la décision du cœur (decisionCible) est enregistrée, quelle qu'elle
 * soit ; le poids du profil suit la tendance (arrondie à 0,1 kg) et la cible manuelle devient la nouvelle cible. Les
 * jours non approvisionnés ne sont replanifiés que si la cible change.
 */
export function controlerCible(
  etat: EtatUtilisateur, ref: Reference, aujourdhui: string, rng: () => number, fabriqueRng?: FabriqueRng,
): Resultat {
  if (jourSemaine(aujourdhui) !== 1) return sansReplanifier(etat);
  if (etat.ajustementsCible.some((a) => a.date === aujourdhui && RAISONS_HEBDOMADAIRES.includes(a.raison))) return sansReplanifier(etat);
  const d = decisionCible({ aujourdhui, profil: etat.profil, pesees: etat.pesees, ajustements: etat.ajustementsCible });
  if (!d) return sansReplanifier(etat);
  const poidsKg = arrondi1(d.poidsTendanceKg);
  // Jamais sous le plancher au poids enregistré (arrondi) : la cible manuelle reste valide pour besoinCalorique.
  const nouvelleKcal = Math.max(d.ajustement.nouvelleKcal, plancherKcal({ ...etat.profil, poidsKg }));
  const profil: Profil = { ...etat.profil, poidsKg, cibleManuelleKcal: nouvelleKcal };
  const suite: EtatUtilisateur = { ...etat, profil, ajustementsCible: [...etat.ajustementsCible, { ...d.ajustement, nouvelleKcal }] };
  if (besoinCalorique(profil).cible === besoinCalorique(etat.profil).cible) return sansReplanifier(suite);
  return recalculerEtAssurer(suite, ref, aujourdhui, ['cibles'], rng, fabriqueRng);
}
