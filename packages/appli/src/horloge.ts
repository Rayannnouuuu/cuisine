/**
 * Heure du téléphone : « aujourd'hui », « l'heure du repas est-elle passée ». Fonctions pures (la date est passée en
 * argument), pour les tester sans horloge truquée.
 *
 * La réponse du serveur ne porte pas les heures de repas : on prend celles par défaut du cahier des charges.
 * Dès qu'elles seront disponibles côté appli (Réglages), elles se passent en argument.
 */
import type { Creneau } from '@cuisine/core';

export const HEURES_REPAS: Readonly<Record<Creneau, string>> = {
  petit_dejeuner: '07:30', dejeuner: '12:30', collation: '16:30', diner: '19:30',
};
/** Un repas reste modifiable (et réactivable) jusqu'à son heure plus ce délai (§9.2). */
export const DELAI_REPAS_MIN = 60;

const deux = (n: number): string => String(n).padStart(2, '0');

/** Date locale du téléphone, 'YYYY-MM-DD'. */
export function dateLocale(d: Date): string {
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

/** Minutes depuis minuit de 'HH:MM'. */
export function minutes(hhmm: string): number {
  const [h = '0', m = '0'] = hhmm.split(':');
  return Number(h) * 60 + Number(m);
}

/** Vrai si l'heure du repas plus 60 minutes est passée (un jour passé l'est toujours, un jour à venir jamais). */
export function repasPasse(
  date: string, creneau: Creneau, maintenant: Date, heures: Readonly<Record<Creneau, string>> = HEURES_REPAS,
): boolean {
  const aujourdhui = dateLocale(maintenant);
  if (date !== aujourdhui) return date < aujourdhui;
  return minutes(heures[creneau]) + DELAI_REPAS_MIN <= maintenant.getHours() * 60 + maintenant.getMinutes();
}
