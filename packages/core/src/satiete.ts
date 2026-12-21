import type { Creneau, Nutriments, RepasPlanifie } from './types.ts';

export interface ObjectifSatiete { proteinesMin: number; fibresMin: number; legumesMinG: number; ou: boolean }

export const OBJECTIFS_SATIETE: Record<Creneau, ObjectifSatiete> = {
  petit_dejeuner: { proteinesMin: 15, fibresMin: 5, legumesMinG: 0, ou: false },
  dejeuner: { proteinesMin: 25, fibresMin: 7, legumesMinG: 150, ou: false },
  collation: { proteinesMin: 8, fibresMin: 4, legumesMinG: 0, ou: true },
  diner: { proteinesMin: 25, fibresMin: 7, legumesMinG: 150, ou: false },
};

const borne = (x: number): number => Math.min(1, Math.max(0, x));

/** Score de satiété entier de 0 à 100 ; 0 si kcal ≤ 0 ou poidsG ≤ 0. */
export function scoreSatiete(n: Nutriments, poidsG: number): number {
  if (!(n.kcal > 0) || !(poidsG > 0)) return 0;
  const k = n.kcal / 100;
  const d = n.kcal / poidsG;
  const score =
    40 * borne(n.proteines / k / 6) +
    25 * borne(n.fibres / k / 2) +
    25 * borne((2.5 - d) / 1.7) +
    10 * (1 - borne((n.sucres / k - 2) / 6));
  return Math.min(100, Math.max(0, Math.round(score)));
}

export function niveauSatiete(score: number): 1 | 2 | 3 {
  return score >= 70 ? 3 : score >= 45 ? 2 : 1;
}

export function objectifsAtteints(c: Creneau, n: Nutriments, legumesG: number): boolean {
  const o = OBJECTIFS_SATIETE[c];
  const p = n.proteines >= o.proteinesMin;
  const f = n.fibres >= o.fibresMin;
  return (o.ou ? p || f : p && f) && legumesG >= o.legumesMinG;
}

/**
 * Objectifs du jour sur la somme des repas fournis (l'appelant filtre selon le statut) : au moins `proteinesMinG` g de
 * protéines (objectif protéines du profil, §6.6 ; sans objectif de poids, 1,2 g × poids) et 30 g de fibres.
 */
export function objectifsJour(repas: readonly RepasPlanifie[], proteinesMinG: number): { proteines: boolean; fibres: boolean } {
  let proteines = 0;
  let fibres = 0;
  for (const r of repas) { proteines += r.nutriments.proteines; fibres += r.nutriments.fibres; }
  return { proteines: proteines >= proteinesMinG, fibres: fibres >= 30 };
}
