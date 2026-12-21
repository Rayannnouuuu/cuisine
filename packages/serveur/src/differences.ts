import { egalProfond } from './canonique.ts';
import type { Ecritures, EtatUtilisateur } from './etat.ts';

/** Éléments de `apres` absents de `avant` ou modifiés, appariés par `cle`. */
function modifies<T>(avant: readonly T[] | undefined, apres: readonly T[], cle: (x: T) => string): T[] {
  const anciens = new Map((avant ?? []).map((x) => [cle(x), x]));
  return apres.filter((x) => {
    const a = anciens.get(cle(x));
    return a === undefined || !egalProfond(a, x);
  });
}

/** Clés de `avant` qui ne sont plus dans `apres`. */
function retires<T>(avant: readonly T[] | undefined, apres: readonly T[], cle: (x: T) => string): string[] {
  const restants = new Set(apres.map(cle));
  return (avant ?? []).map(cle).filter((k) => !restants.has(k));
}

/** Écritures à envoyer à enregistrer_etat pour passer de `avant` (null : création) à `apres`. */
export function differences(avant: EtatUtilisateur | null, apres: EtatUtilisateur): Ecritures {
  const parDate = (x: { date: string }): string => x.date;
  const parId = (x: { id: string }): string => x.id;
  const e: Ecritures = {
    versionAttendue: avant?.version ?? 0,
    retours: apres.retours.slice(avant?.retours.length ?? 0),
    jours: modifies(avant?.jours, apres.jours, parDate),
    preparations: modifies(avant?.preparations, apres.preparations, parId),
    preparationsSupprimees: retires(avant?.preparations, apres.preparations, parId),
    pesees: modifies(avant?.pesees, apres.pesees, parDate),
    peseesSupprimees: retires(avant?.pesees, apres.pesees, parDate),
    fringales: modifies(avant?.fringales, apres.fringales, parDate),
    ecarts: modifies(avant?.ecarts, apres.ecarts, parId),
    ecartsSupprimes: retires(avant?.ecarts, apres.ecarts, parId),
    // Historique en ajout seul : les ajustements déjà enregistrés ne changent jamais.
    ajustementsCible: apres.ajustementsCible.slice(avant?.ajustementsCible.length ?? 0),
  };
  if (!avant || !egalProfond(avant.profil, apres.profil) || !egalProfond(avant.preferences, apres.preferences)
    || !egalProfond(avant.reglages, apres.reglages)) {
    e.profil = { profil: apres.profil, preferences: apres.preferences, reglages: apres.reglages };
  }
  if (apres.listeFaite) e.liste = { ...apres.listeFaite, faite: true };
  else if (!egalProfond(avant?.listeOuverte ?? null, apres.listeOuverte) && apres.listeOuverte) {
    e.liste = { ...apres.listeOuverte, faite: false, ingredientsAchetes: [] };
  }
  return e;
}

/** Vrai s'il y a quelque chose à écrire (une action sans effet ne fait pas monter la version). */
export const aEcrire = (e: Ecritures): boolean =>
  e.profil !== undefined || e.liste !== undefined || e.retours.length > 0 || e.jours.length > 0
  || e.preparations.length > 0 || e.preparationsSupprimees.length > 0
  || e.pesees.length > 0 || e.peseesSupprimees.length > 0 || e.fringales.length > 0
  || e.ecarts.length > 0 || e.ecartsSupprimes.length > 0 || e.ajustementsCible.length > 0;
