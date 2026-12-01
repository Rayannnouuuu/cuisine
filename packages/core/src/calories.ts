import type { Activite, Profil } from './types.ts';

export const FACTEURS_ACTIVITE: Record<Activite, number> = {
  sedentaire: 1.2,
  legere: 1.375,
  moderee: 1.55,
  intense: 1.725,
  tres_intense: 1.9,
};

const DEFICIT_DEFAUT_PCT = 15;
const DEFICIT_MIN_PCT = 5;
const DEFICIT_MAX_PCT = 20;
const EXCEDENT_PRISE_PCT = 10;

const arrondi10 = (x: number): number => Math.round(x / 10) * 10;

const dans = (v: number, min: number, max: number): boolean =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** Mifflin-St Jeor, non arrondi. */
export function metabolismeBase(p: Pick<Profil, 'sexe' | 'age' | 'tailleCm' | 'poidsKg'>): number {
  return 10 * p.poidsKg + 6.25 * p.tailleCm - 5 * p.age + (p.sexe === 'homme' ? 5 : -161);
}

/** Noms des champs invalides (liste vide si le profil est valide). */
export function validerProfil(p: Profil): string[] {
  const invalides: string[] = [];
  if (p.sexe !== 'homme' && p.sexe !== 'femme') invalides.push('sexe');
  if (!dans(p.age, 14, 100)) invalides.push('age');
  if (!dans(p.tailleCm, 120, 230)) invalides.push('tailleCm');
  if (!dans(p.poidsKg, 30, 300)) invalides.push('poidsKg');
  if (!Object.hasOwn(FACTEURS_ACTIVITE, p.activite)) invalides.push('activite');
  if (!['perte', 'maintien', 'prise'].includes(p.objectif)) invalides.push('objectif');
  return invalides;
}

export function validerCibleManuelle(kcal: number, mb: number): { ok: true } | { ok: false; raison: string } {
  if (typeof kcal !== 'number' || !Number.isFinite(kcal)) return { ok: false, raison: 'cible non numérique' };
  if (kcal < mb) return { ok: false, raison: `cible inférieure au métabolisme de base (${Math.round(mb)} kcal)` };
  return { ok: true };
}

export function besoinCalorique(p: Profil): { mb: number; depense: number; cible: number; source: 'calcul' | 'manuel' } {
  const invalides = validerProfil(p);
  if (invalides.length > 0) throw new RangeError(`Profil invalide : ${invalides.join(', ')}`);

  const mb = metabolismeBase(p);
  const depense = mb * FACTEURS_ACTIVITE[p.activite];
  // Plancher : plus petit multiple de 10 >= mb, pour que l'arrondi ne passe jamais sous le MB.
  const plancher = Math.ceil(mb / 10) * 10;

  if (p.cibleManuelleKcal !== undefined && validerCibleManuelle(p.cibleManuelleKcal, mb).ok) {
    return { mb, depense, cible: Math.max(arrondi10(p.cibleManuelleKcal), plancher), source: 'manuel' };
  }

  let facteurObjectif = 1;
  if (p.objectif === 'perte') {
    const brut = p.deficitPct;
    const pct = brut !== undefined && Number.isFinite(brut)
      ? Math.min(DEFICIT_MAX_PCT, Math.max(DEFICIT_MIN_PCT, brut))
      : DEFICIT_DEFAUT_PCT;
    facteurObjectif = 1 - pct / 100;
  } else if (p.objectif === 'prise') {
    facteurObjectif = 1 + EXCEDENT_PRISE_PCT / 100;
  }
  return { mb, depense, cible: Math.max(arrondi10(depense * facteurObjectif), plancher), source: 'calcul' };
}
