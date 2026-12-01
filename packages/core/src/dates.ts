const MS_PAR_JOUR = 86_400_000;

function enMs(date: string): number {
  const [a, m, j] = date.split('-').map(Number);
  return Date.UTC(a ?? NaN, (m ?? NaN) - 1, j ?? NaN);
}

function enTexte(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function ajouterJours(date: string, n: number): string {
  return enTexte(enMs(date) + n * MS_PAR_JOUR);
}

/** 0 = dimanche … 6 = samedi. */
export function jourSemaine(date: string): number {
  return new Date(enMs(date)).getUTCDay();
}

export function estWeekend(date: string): boolean {
  const j = jourSemaine(date);
  return j === 0 || j === 6;
}

/** Nombre de jours de `de` à `a` (a − de). */
export function ecartJours(de: string, a: string): number {
  return Math.round((enMs(a) - enMs(de)) / MS_PAR_JOUR);
}
