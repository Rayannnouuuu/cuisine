import { besoinCalorique, metabolismeBase } from './calories.ts';
import { ajouterJours, ecartJours } from './dates.ts';
import type { AjustementCible, ObjectifPoids, Pesee, Profil, RaisonAjustement, RythmePerte, TailleEcart } from './types.ts';

export const RYTHMES: readonly RythmePerte[] = [0.25, 0.5, 0.75];
export const RYTHME_DEFAUT: RythmePerte = 0.5;
export const KCAL_PAR_KG = 7700;
export const LISSAGE_TENDANCE = 0.1;
export const JOURS_PENTE = 21;
export const DELAI_AJUSTEMENT_JOURS = 14;
export const PAS_AJUSTEMENT_KCAL = 100;
export const PESEES_MIN = 3;
export const KCAL_ECART: Record<TailleEcart, number> = { petit: 200, moyen: 500, gros: 1000 };

const arrondi10 = (x: number): number => Math.round(x / 10) * 10;
const arrondi2 = (x: number): number => Math.round(x * 100) / 100;

export function suiviActif(p: Profil): boolean {
  return p.objectif === 'perte' && p.objectifPoids !== undefined;
}

/** Plus petit multiple de 10 ≥ métabolisme de base. */
export function plancherKcal(p: Pick<Profil, 'sexe' | 'age' | 'tailleCm' | 'poidsKg'>): number {
  return Math.ceil(metabolismeBase(p) / 10) * 10;
}

export function cibleDepart(
  p: Profil, rythme: RythmePerte,
): { kcal: number; limiteeParMb: boolean; rythmeEffectifKgSemaine: number } {
  const { depense } = besoinCalorique(p);
  const brut = arrondi10(depense - (rythme * KCAL_PAR_KG) / 7);
  const plancher = plancherKcal(p);
  if (brut >= plancher) return { kcal: brut, limiteeParMb: false, rythmeEffectifKgSemaine: rythme };
  return {
    kcal: plancher, limiteeParMb: true,
    rythmeEffectifKgSemaine: ((depense - plancher) * 7) / KCAL_PAR_KG,
  };
}

export function optionsRythme(
  p: Profil,
): { rythme: RythmePerte; kcal: number; limiteeParMb: boolean; autorise: boolean }[] {
  return RYTHMES.map((rythme) => {
    const { kcal, limiteeParMb } = cibleDepart(p, rythme);
    return { rythme, kcal, limiteeParMb, autorise: rythme <= 0.01 * p.poidsKg };
  });
}

/** Une valeur par jour, de la première pesée à `jusquAu` ; la dernière pesée d'un même jour l'emporte. */
export function serieTendance(pesees: readonly Pesee[], jusquAu: string): Pesee[] {
  const parJour = new Map<string, number>();
  for (const x of pesees) if (x.date <= jusquAu) parJour.set(x.date, x.poidsKg);
  const dates = [...parJour.keys()].sort();
  const premiere = dates[0];
  if (premiere === undefined) return [];
  const serie: Pesee[] = [];
  let tendance = parJour.get(premiere)!;
  let i = 0; // index de la dernière pesée à la date ≤ jour courant
  const nb = ecartJours(premiere, jusquAu);
  for (let k = 0; k <= nb; k++) {
    const jour = ajouterJours(premiere, k);
    while (i + 1 < dates.length && dates[i + 1]! <= jour) i++;
    const avant = dates[i]!;
    const apres = dates[i + 1];
    const pAvant = parJour.get(avant)!;
    let entree = pAvant;
    if (avant !== jour && apres !== undefined) {
      const f = ecartJours(avant, jour) / ecartJours(avant, apres);
      entree = pAvant + f * (parJour.get(apres)! - pAvant);
    }
    if (k > 0) tendance += LISSAGE_TENDANCE * (entree - tendance);
    serie.push({ date: jour, poidsKg: arrondi2(tendance) });
  }
  return serie;
}

/** Pente (kg/semaine) des moindres carrés sur les 21 derniers jours, `null` sous 2 points. */
export function penteKgSemaine(tendance: readonly Pesee[], jusquAu: string): number | null {
  const debut = ajouterJours(jusquAu, -JOURS_PENTE);
  const pts = tendance.filter((t) => t.date > debut && t.date <= jusquAu);
  if (pts.length < 2) return null;
  const xs = pts.map((t) => ecartJours(debut, t.date));
  const mx = xs.reduce((a, b) => a + b, 0) / pts.length;
  const my = pts.reduce((a, t) => a + t.poidsKg, 0) / pts.length;
  let num = 0;
  let den = 0;
  pts.forEach((t, i) => {
    num += (xs[i]! - mx) * (t.poidsKg - my);
    den += (xs[i]! - mx) ** 2;
  });
  return (num / den) * 7;
}

/** Au moins 3 pesées (jours distincts) étalées sur au moins 14 jours, depuis `depuis`. */
export function assezDePesees(pesees: readonly Pesee[], depuis: string): boolean {
  const jours = [...new Set(pesees.filter((x) => x.date >= depuis).map((x) => x.date))].sort();
  if (jours.length < PESEES_MIN) return false;
  return ecartJours(jours[0]!, jours[jours.length - 1]!) >= DELAI_AJUSTEMENT_JOURS;
}

export function dernierChangement(ajustements: readonly AjustementCible[], o: ObjectifPoids): string {
  let max = o.dateDepart;
  for (const a of ajustements) {
    const change = a.nouvelleKcal !== a.ancienneKcal || a.raison === 'depart' || a.raison === 'manuel';
    if (change && a.date > max) max = a.date;
  }
  return max;
}

export function decisionCible(e: {
  aujourdhui: string; profil: Profil; pesees: readonly Pesee[]; ajustements: readonly AjustementCible[];
}): { ajustement: AjustementCible; poidsTendanceKg: number } | null {
  const { aujourdhui, profil, pesees, ajustements } = e;
  const objectif = profil.objectifPoids;
  if (!suiviActif(profil) || objectif === undefined) return null;
  const serie = serieTendance(pesees, aujourdhui);
  const dernier = serie[serie.length - 1];
  if (dernier === undefined) return null;
  const poidsTendanceKg = dernier.poidsKg;
  if (poidsTendanceKg <= objectif.poidsViseKg) return null;
  const depuis = dernierChangement(ajustements, objectif);
  if (ecartJours(depuis, aujourdhui) < DELAI_AJUSTEMENT_JOURS) return null;
  if (!assezDePesees(pesees, depuis)) return null;
  const pente = penteKgSemaine(serie, aujourdhui);
  if (pente === null) return null;

  const ancienne = besoinCalorique(profil).cible;
  const plancher = plancherKcal({ ...profil, poidsKg: poidsTendanceKg });
  const p = -pente;
  const r = objectif.rythmeKgSemaine;
  let nouvelle: number;
  let raison: RaisonAjustement;
  if (p > 1.5 * r || p > 0.01 * poidsTendanceKg) {
    nouvelle = ancienne + PAS_AJUSTEMENT_KCAL;
    raison = 'rapide';
  } else if (p < 0.5 * r) {
    if (ancienne - PAS_AJUSTEMENT_KCAL >= plancher) {
      nouvelle = ancienne - PAS_AJUSTEMENT_KCAL;
      raison = 'lente';
    } else {
      nouvelle = Math.max(ancienne, plancher);
      raison = 'plancher';
    }
  } else {
    nouvelle = Math.max(ancienne, plancher);
    raison = 'dans_le_rythme';
  }
  return {
    ajustement: {
      date: aujourdhui, ancienneKcal: ancienne, nouvelleKcal: nouvelle, raison,
      penteKgSemaine: arrondi2(pente), rythmeKgSemaine: r,
    },
    poidsTendanceKg,
  };
}

/** Protéines du jour (g) : 1,6 g × poids visé borné à 90–180 g ; sans objectif, 1,2 g × poids. */
export function objectifProteines(p: Profil): number {
  if (p.objectifPoids === undefined) return Math.round(1.2 * p.poidsKg);
  return Math.round(Math.min(180, Math.max(90, 1.6 * p.objectifPoids.poidsViseKg)));
}

export function arriveeEstimee(e: {
  aujourdhui: string; objectif: ObjectifPoids; poidsTendanceKg: number; penteKgSemaine: number | null;
  assez: boolean; rythmeEffectifKgSemaine: number;
}): string | null {
  const reste = e.poidsTendanceKg - e.objectif.poidsViseKg;
  if (reste <= 0) return null;
  let rythme: number = e.objectif.rythmeKgSemaine;
  if (e.assez && e.penteKgSemaine !== null && e.penteKgSemaine < 0) rythme = -e.penteKgSemaine;
  rythme = Math.min(rythme, e.rythmeEffectifKgSemaine);
  if (!(rythme > 0)) return null;
  return ajouterJours(e.aujourdhui, Math.round((reste / rythme) * 7));
}
