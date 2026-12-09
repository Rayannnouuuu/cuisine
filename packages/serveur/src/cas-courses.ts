import { ajouterJours, listeCourses } from '@cuisine/core';
import type { FenetreCourses, ListeCourses } from '@cuisine/core';
import { AVANCE_MAX_COURSES_JOURS, ErreurMetier } from './etat.ts';
import type { EtatUtilisateur, Reference, Resultat } from './etat.ts';

function calculer(etat: EtatUtilisateur, ref: Reference, du: string, au: string): ListeCourses {
  return listeCourses(
    etat.jours.flatMap((j) => j.plan.repas), etat.preparations,
    new Map(ref.recettes.map((r) => [r.id, r])), new Map(ref.ingredients.map((i) => [i.id, i])),
    etat.prixUtilisateur, new Set(etat.jours.filter((j) => j.approvisionne).map((j) => j.date)), du, au,
  );
}

/**
 * Semaine de courses ouverte (§7) : du premier jour, à partir d'aujourd'hui, qui n'est pas approvisionné (aujourd'hui
 * si aucun jour n'est stocké) à 6 jours plus tard. Elle commence au plus tard AVANCE_MAX_COURSES_JOURS après
 * aujourd'hui : des courses faites deux semaines d'avance ne repoussent pas l'horizon stocké hors de la fenêtre chargée.
 */
export function fenetreCourses(etat: EtatUtilisateur, aujourdhui: string): FenetreCourses {
  const appro = new Set(etat.jours.filter((j) => j.approvisionne).map((j) => j.date));
  let du = aujourdhui;
  for (let n = 0; n < AVANCE_MAX_COURSES_JOURS && appro.has(du); n++) du = ajouterJours(du, 1);
  return { du, au: ajouterJours(du, 6) };
}

/** Liste de courses (§4.6) ; une borne absente est prise dans la semaine de courses ouverte (fenetreCourses). */
export function listeDeCourses(
  etat: EtatUtilisateur, ref: Reference, aujourdhui: string, du?: string, au?: string,
): { etat: EtatUtilisateur; liste: ListeCourses } {
  const semaine = fenetreCourses(etat, aujourdhui);
  const debut = du ?? semaine.du;
  const fin = au ?? semaine.au;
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
