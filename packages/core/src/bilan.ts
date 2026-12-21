import { besoinCalorique } from './calories.ts';
import { ajouterJours, ecartJours, jourSemaine } from './dates.ts';
import {
  arriveeEstimee, assezDePesees, cibleDepart, dernierChangement, objectifProteines, optionsRythme,
  penteKgSemaine, plancherKcal, serieTendance, suiviActif,
} from './suivi.ts';
import type {
  AjustementCible, Creneau, Ecart, Fringale, MomentFringale, ObjectifPoids, Pesee, PlanJour, Profil, TailleEcart,
} from './types.ts';

export interface EntreeSuivi {
  profil: Profil;
  jours: readonly { date: string; plan: PlanJour }[];
  pesees: readonly Pesee[];
  fringales: readonly Fringale[];
  ecarts: readonly Ecart[];
  ajustements: readonly AjustementCible[];
}

export type CodeConseil =
  | 'fringales_soir' | 'fringales_apres_midi' | 'fringales_matin' | 'ecarts' | 'proteines'
  | 'creneau_saute' | 'pesee_ancienne' | 'perte_rapide' | 'encouragement';

export interface Conseil {
  code: CodeConseil; creneau?: Creneau; motif?: 'poids' | 'repas' | 'proteines'; valeur?: number;
}

export interface BilanSemaine {
  du: string; au: string; partiel: boolean;
  poids: { debutKg: number; finKg: number; ecartKg: number } | null;
  repas: { commePrevu: number; mangesAilleurs: number; desactives: number };
  ecarts: Record<TailleEcart, number>;
  fringales: { jours: number } & Record<MomentFringale, number>;
  proteines: { moyenneG: number; joursAtteints: number; jours: number };
  fibresMoyenneG: number;
  cible: AjustementCible | null;
  conseils: Conseil[];
}

const SEUIL_FRINGALES_JOURS = 3;
const SEUIL_ECARTS = 3;
const SEUIL_PROTEINES_MANQUEES = 4;
const SEUIL_CRENEAU_SAUTE = 3;
const SEUIL_PESEE_ANCIENNE_JOURS = 10;
const arrondi1 = (x: number): number => Math.round(x * 10) / 10;
const arrondi2 = (x: number): number => Math.round(x * 100) / 100;

/** Le lundi de la semaine de `date`. */
export function debutSemaine(date: string): string {
  return ajouterJours(date, -((jourSemaine(date) + 6) % 7));
}

function conseilsDeSemaine(
  e: EntreeSuivi,
  b: Omit<BilanSemaine, 'conseils'>,
  creneauSaute: Creneau | null,
  joursManques: number,
  derniereBonne: boolean,
): Conseil[] {
  const regles: (Conseil | null)[] = [];
  const f = b.fringales;
  regles.push(f.soir >= SEUIL_FRINGALES_JOURS ? { code: 'fringales_soir', valeur: f.soir } : null);
  regles.push(f.apres_midi >= SEUIL_FRINGALES_JOURS ? { code: 'fringales_apres_midi', valeur: f.apres_midi } : null);
  regles.push(f.matin >= SEUIL_FRINGALES_JOURS ? { code: 'fringales_matin', valeur: f.matin } : null);
  const nbEcarts = b.ecarts.petit + b.ecarts.moyen + b.ecarts.gros;
  regles.push(nbEcarts >= SEUIL_ECARTS ? { code: 'ecarts', valeur: nbEcarts } : null);
  regles.push(joursManques >= SEUIL_PROTEINES_MANQUEES ? { code: 'proteines', valeur: joursManques } : null);
  regles.push(creneauSaute !== null ? { code: 'creneau_saute', creneau: creneauSaute } : null);
  regles.push(derniereBonne ? null : { code: 'pesee_ancienne' });
  regles.push(e.ajustements.some((a) => a.date >= b.du && a.date <= b.au && a.raison === 'rapide')
    ? { code: 'perte_rapide' } : null);
  const retenus = regles.filter((c): c is Conseil => c !== null).slice(0, 2);
  if (retenus.length > 0) return retenus;
  if (b.poids !== null && b.poids.ecartKg < 0) {
    return [{ code: 'encouragement', motif: 'poids', valeur: arrondi1(-b.poids.ecartKg) }];
  }
  return [{ code: 'encouragement', motif: 'repas', valeur: b.repas.commePrevu }];
}

export function bilanSemaine(e: EntreeSuivi, du: string, aujourdhui: string): BilanSemaine {
  const au = ajouterJours(du, 6);
  const partiel = aujourdhui <= au;
  const dansSemaine = (d: string): boolean => d >= du && d <= au;
  const objectifCible = objectifProteines(e.profil);

  const repas = { commePrevu: 0, mangesAilleurs: 0, desactives: 0 };
  const sautes: Record<string, number> = {};
  let sommeProt = 0;
  let sommeFibres = 0;
  let joursProt = 0;
  let joursAtteints = 0;
  for (const { date, plan } of e.jours) {
    if (!dansSemaine(date) || date >= aujourdhui) continue;
    let prot = 0;
    let fibres = 0;
    let mange = 0;
    for (const r of plan.repas) {
      if (r.statut === 'mange') {
        repas.commePrevu++; mange++; prot += r.nutriments.proteines; fibres += r.nutriments.fibres;
      } else if (r.statut === 'mange_ailleurs' || r.statut === 'desactive') {
        if (r.statut === 'desactive') repas.desactives++; else repas.mangesAilleurs++;
        sautes[r.creneau] = (sautes[r.creneau] ?? 0) + 1;
      }
    }
    if (mange > 0) {
      joursProt++; sommeProt += prot; sommeFibres += fibres;
      if (prot >= objectifCible) joursAtteints++;
    }
  }

  const ecarts: Record<TailleEcart, number> = { petit: 0, moyen: 0, gros: 0 };
  for (const x of e.ecarts) if (dansSemaine(x.date)) ecarts[x.taille]++;

  const fringales = { jours: 0, matin: 0, apres_midi: 0, soir: 0 };
  const joursFringale = new Set<string>();
  for (const f of e.fringales) {
    if (!dansSemaine(f.date)) continue;
    const moments = new Set(f.moments);
    if (moments.size > 0) joursFringale.add(f.date);
    for (const m of moments) fringales[m]++;
  }
  fringales.jours = joursFringale.size;

  const fin = partiel ? aujourdhui : au;
  const serie = serieTendance(e.pesees, fin);
  let poids: BilanSemaine['poids'] = null;
  if (serie.length > 0) {
    const debut = serie.find((t) => t.date >= du) ?? serie[serie.length - 1]!;
    const finT = serie[serie.length - 1]!;
    poids = { debutKg: debut.poidsKg, finKg: finT.poidsKg, ecartKg: arrondi2(finT.poidsKg - debut.poidsKg) };
  }

  const changements = e.ajustements
    .filter((a) => dansSemaine(a.date) && a.nouvelleKcal !== a.ancienneKcal)
    .sort((a, b) => a.date.localeCompare(b.date));
  const cible = changements[changements.length - 1] ?? null;

  let creneauSaute: Creneau | null = null;
  let max = SEUIL_CRENEAU_SAUTE - 1;
  for (const [c, n] of Object.entries(sautes)) if (n > max) { max = n; creneauSaute = c as Creneau; }

  // Pesée ancienne (objectif actif) : évaluée à aujourd'hui pour la semaine en cours, à la fin de la semaine sinon.
  let derniereBonne = true;
  if (suiviActif(e.profil)) {
    const ref = partiel ? aujourdhui : au;
    const derniere = e.pesees.filter((p) => p.date <= ref).map((p) => p.date).sort().pop();
    derniereBonne = derniere !== undefined && ecartJours(derniere, ref) < SEUIL_PESEE_ANCIENNE_JOURS;
  }

  const base: Omit<BilanSemaine, 'conseils'> = {
    du, au, partiel, poids, repas, ecarts, fringales,
    proteines: {
      moyenneG: joursProt > 0 ? Math.round(sommeProt / joursProt) : 0, joursAtteints, jours: joursProt,
    },
    fibresMoyenneG: joursProt > 0 ? Math.round(sommeFibres / joursProt) : 0,
    cible,
  };
  return {
    ...base,
    conseils: conseilsDeSemaine(e, base, creneauSaute, joursProt - joursAtteints, derniereBonne),
  };
}

export interface VueProgres {
  aujourdhui: string;
  objectif: (ObjectifPoids & {
    etat: 'actif' | 'pause' | 'atteint'; poidsActuelKg: number | null; perduKg: number; totalKg: number;
    pourcent: number; arriveeEstimee: string | null; rythmeEffectifKgSemaine: number;
  }) | null;
  pesees: Pesee[];
  tendance: Pesee[];
  penteKgSemaine: number | null;
  cibleKcal: number;
  plancherKcal: number;
  ajustements: AjustementCible[];
  prochainControle: string | null;
  objectifProteinesG: number;
  poidsActuelKg: number;
  optionsRythme: ReturnType<typeof optionsRythme>;
  bilanPrecedent: BilanSemaine | null;
  bilanEnCours: BilanSemaine;
}

export function vueProgres(e: EntreeSuivi, aujourdhui: string): VueProgres {
  const { profil } = e;
  const tendance = serieTendance(e.pesees, aujourdhui);
  const poidsActuelKg = tendance[tendance.length - 1]?.poidsKg ?? profil.poidsKg;
  const pente = penteKgSemaine(tendance, aujourdhui);
  const profilActuel: Profil = { ...profil, poidsKg: poidsActuelKg };
  const plancher = plancherKcal(profilActuel);
  const o = profil.objectifPoids;

  let objectif: VueProgres['objectif'] = null;
  let prochainControle: string | null = null;
  if (o !== undefined) {
    const atteint = poidsActuelKg <= o.poidsViseKg;
    const etat = atteint ? 'atteint' : profil.objectif === 'perte' ? 'actif' : 'pause';
    const totalKg = o.poidsDepartKg - o.poidsViseKg;
    const perduKg = o.poidsDepartKg - poidsActuelKg;
    const pourcent = totalKg > 0 ? Math.min(100, Math.max(0, Math.round((perduKg / totalKg) * 100))) : 0;
    const { rythmeEffectifKgSemaine } = cibleDepart(profilActuel, o.rythmeKgSemaine);
    const depuis = dernierChangement(e.ajustements, o);
    const arrivee = etat === 'actif'
      ? arriveeEstimee({
        aujourdhui, objectif: o, poidsTendanceKg: poidsActuelKg, penteKgSemaine: pente,
        assez: assezDePesees(e.pesees, depuis), rythmeEffectifKgSemaine,
      })
      : null;
    objectif = {
      ...o, etat, poidsActuelKg, perduKg, totalKg, pourcent, arriveeEstimee: arrivee, rythmeEffectifKgSemaine,
    };
    if (etat === 'actif') {
      const apres = ajouterJours(depuis, 14);
      let d = ajouterJours(aujourdhui, 1);
      if (apres > d) d = apres;
      while (jourSemaine(d) !== 1) d = ajouterJours(d, 1);
      prochainControle = d;
    }
  }

  const debut = debutSemaine(aujourdhui);
  const precedent = ajouterJours(debut, -7);
  const finPrecedent = ajouterJours(precedent, 6);
  const aDesDonnees = e.jours.some((j) => j.date >= precedent && j.date <= finPrecedent
    && j.plan.repas.some((r) => r.statut !== 'prevu'))
    || e.pesees.some((p) => p.date >= precedent && p.date <= finPrecedent);

  return {
    aujourdhui,
    objectif,
    pesees: [...e.pesees].sort((a, b) => a.date.localeCompare(b.date)),
    tendance,
    penteKgSemaine: pente,
    cibleKcal: besoinCalorique(profil).cible,
    plancherKcal: plancher,
    ajustements: [...e.ajustements].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10),
    prochainControle,
    objectifProteinesG: objectifProteines(profil),
    poidsActuelKg,
    optionsRythme: optionsRythme(profilActuel),
    bilanPrecedent: aDesDonnees ? bilanSemaine(e, precedent, aujourdhui) : null,
    bilanEnCours: bilanSemaine(e, debut, aujourdhui),
  };
}
