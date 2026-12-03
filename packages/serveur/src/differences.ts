import { egalProfond } from './canonique.ts';
import type { Ecritures, EtatUtilisateur } from './etat.ts';

/** Écritures à envoyer à enregistrer_etat pour passer de `avant` (null : création) à `apres`. */
export function differences(avant: EtatUtilisateur | null, apres: EtatUtilisateur): Ecritures {
  const e: Ecritures = {
    versionAttendue: avant?.version ?? 0,
    retours: apres.retours.slice(avant?.retours.length ?? 0),
    jours: apres.jours.filter((j) => {
      const a = avant?.jours.find((x) => x.date === j.date);
      return !a || !egalProfond(a, j);
    }),
    preparations: apres.preparations.filter((p) => {
      const a = avant?.preparations.find((x) => x.id === p.id);
      return !a || !egalProfond(a, p);
    }),
    preparationsSupprimees: (avant?.preparations ?? []).map((p) => p.id).filter((id) => !apres.preparations.some((p) => p.id === id)),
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
