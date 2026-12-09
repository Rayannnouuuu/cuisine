import { CRENEAUX } from './types.ts';
import type { AjustementsJour, CiblesJour, Creneau } from './types.ts';

export const REPARTITION_DEFAUT: Record<Creneau, number> = { petit_dejeuner: 25, dejeuner: 35, collation: 10, diner: 30 };

const PART_MAX = 45;
const COLLATION_MIN_KCAL = 120; // §5.4
const COLLATION_MAX_FOIS = 1.5; // la collation ne dépasse pas 1,5 fois sa part normale

export function validerRepartition(r: Record<Creneau, number>): { ok: true } | { ok: false; raison: string } {
  let somme = 0;
  for (const c of CRENEAUX) {
    const p = r[c];
    if (!Number.isFinite(p) || p < 0) return { ok: false, raison: `part invalide pour ${c}` };
    if (p > PART_MAX) return { ok: false, raison: `${c} dépasse ${PART_MAX} %` };
    somme += p;
  }
  if (Math.abs(somme - 100) > 1e-9) return { ok: false, raison: `la somme des parts vaut ${somme}, attendu 100` };
  return { ok: true };
}

export function ciblesRepas(cibleJourKcal: number, repartition: Record<Creneau, number>, aj: AjustementsJour): CiblesJour {
  const actifs = CRENEAUX.filter((c) => repartition[c] > 0);
  const base = {} as Record<Creneau, number>;
  for (const c of actifs) base[c] = (cibleJourKcal * repartition[c]) / 100;

  let consomme = 0;
  for (const c of CRENEAUX) {
    const p = aj.passes[c];
    if (p !== undefined) consomme += p;
    const m = aj.mangeAilleurs[c];
    if (typeof m === 'number') consomme += m;
    else if (m === null && base[c] !== undefined) consomme += base[c];
  }

  const S = actifs.filter((c) => !aj.desactives.includes(c) && aj.passes[c] === undefined && aj.mangeAilleurs[c] === undefined);

  const E = cibleJourKcal - consomme;
  const valeurs: Partial<Record<Creneau, number>> = {};
  const plafond = 0.45 * cibleJourKcal;
  let libres = [...S];
  let reste = E;
  while (libres.length > 0) {
    const somme = libres.reduce((s, c) => s + base[c], 0);
    const hors: Creneau[] = [];
    for (const c of libres) {
      const v = (reste * base[c]) / somme;
      const min = c === 'collation' ? Math.max(0.7 * base[c], COLLATION_MIN_KCAL) : 0.7 * base[c];
      // collation : le plafond (1,5 fois sa part) ne passe jamais sous le plancher de 120 kcal
      const max = c === 'collation' ? Math.max(Math.min(plafond, COLLATION_MAX_FOIS * base[c]), min) : plafond;
      if (v < min) { valeurs[c] = min; hors.push(c); }
      else if (v > max) { valeurs[c] = max; hors.push(c); }
    }
    if (hors.length === 0) {
      for (const c of libres) valeurs[c] = (reste * base[c]) / somme;
      break;
    }
    for (const c of hors) reste -= valeurs[c] as number;
    libres = libres.filter((c) => !hors.includes(c));
  }

  const cibles: Partial<Record<Creneau, number>> = {};
  let totalCibles = 0;
  for (const c of S) {
    totalCibles += valeurs[c] as number;
    cibles[c] = Math.round(valeurs[c] as number);
  }
  const ecartKcal = Math.round((totalCibles + consomme - cibleJourKcal) * 10) / 10 || 0;
  const modifie = aj.desactives.length > 0 || Object.keys(aj.mangeAilleurs).length > 0;
  return { cibleJourKcal, cibles, ecartKcal, modifie };
}
