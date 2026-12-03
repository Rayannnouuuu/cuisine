import { listeCourses } from '@cuisine/core';
import type { ListeCourses } from '@cuisine/core';
import { ErreurMetier } from './etat.ts';
import type { EtatUtilisateur, Reference, Resultat } from './etat.ts';

function calculer(etat: EtatUtilisateur, ref: Reference, du: string, au: string): ListeCourses {
  return listeCourses(
    etat.jours.flatMap((j) => j.plan.repas), etat.preparations,
    new Map(ref.recettes.map((r) => [r.id, r])), new Map(ref.ingredients.map((i) => [i.id, i])),
    etat.prixUtilisateur, new Set(etat.jours.filter((j) => j.approvisionne).map((j) => j.date)), du, au,
  );
}

/** Liste de courses (§4.6) ; la plage par défaut va du premier jour non approvisionné au dernier jour stocké. */
export function listeDeCourses(
  etat: EtatUtilisateur, ref: Reference, aujourdhui: string, du?: string, au?: string,
): { etat: EtatUtilisateur; liste: ListeCourses } {
  const futurs = etat.jours.filter((j) => j.date >= aujourdhui).map((j) => j.date).sort();
  const debut = du ?? etat.jours.filter((j) => j.date >= aujourdhui && !j.approvisionne).map((j) => j.date).sort()[0] ?? aujourdhui;
  const fin = au ?? futurs.at(-1) ?? aujourdhui;
  if (debut > fin) throw new ErreurMetier('requete_invalide', ['du doit précéder au']);
  const { listeFaite: _faite, ...reste } = etat;
  return { etat: { ...reste, listeOuverte: { id: etat.listeOuverte?.id ?? null, du: debut, au: fin } }, liste: calculer(etat, ref, debut, fin) };
}

/** « Courses faites » : les jours de la liste deviennent approvisionnés, ses ingrédients (hors placard) achetés. */
export function marquerCoursesFaites(etat: EtatUtilisateur, ref: Reference, _aujourdhui: string): Resultat {
  const ouverte = etat.listeOuverte;
  if (!ouverte) throw new ErreurMetier('liste_absente');
  const achetes = calculer(etat, ref, ouverte.du, ouverte.au).lignes.filter((l) => !l.placard).map((l) => l.ingredientId);
  return {
    etat: {
      ...etat,
      jours: etat.jours.map((j) => (j.date >= ouverte.du && j.date <= ouverte.au && !j.approvisionne ? { ...j, approvisionne: true } : j)),
      ingredientsAchetes: [...etat.ingredientsAchetes, ...achetes.filter((i) => !etat.ingredientsAchetes.includes(i))],
      listeOuverte: null,
      listeFaite: { id: ouverte.id, du: ouverte.du, au: ouverte.au, ingredientsAchetes: achetes },
    },
    avertissements: [], achatsEnPlus: [],
  };
}
