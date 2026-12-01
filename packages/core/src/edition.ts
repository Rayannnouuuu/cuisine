import { CRENEAUX } from './types.ts';
import type { Creneau, Preparation, RepasPlanifie } from './types.ts';
import type { PlanHorizon } from './horizon.ts';

const rang = (c: Creneau): number => CRENEAUX.indexOf(c);
const chrono = (a: RepasPlanifie, b: RepasPlanifie): number => a.date.localeCompare(b.date) || rang(a.creneau) - rang(b.creneau);

/** Repas de l'horizon et de l'historique (hors dates de l'horizon), par ordre chronologique. */
function tousLesRepas(h: PlanHorizon, historique: readonly RepasPlanifie[]): RepasPlanifie[] {
  const dates = new Set(h.jours.map((j) => j.date));
  return [...historique.filter((m) => !dates.has(m.date)), ...h.jours.flatMap((j) => j.repas)].sort(chrono);
}

/**
 * Invariants des restes d'un horizon (liste vide = cohérent). `historique` : repas antérieurs, où peuvent se
 * trouver une cuisson ou des portions. Codes : `preparation_en_double:<id>`, `reste_orphelin:<date>:<creneau>`,
 * `cuisson_sans_preparation:<date>:<creneau>`, `preparation_orpheline:<id>` (aucune cuisson ne la porte),
 * `cuissons_multiples:<id>`, `cuisson_incoherente:<id>` (date ou recette), `meme_jour:<id>:<date>`,
 * `portion_incoherente:<id>:<date>` (recette), `portion_hors_fenetre:<id>:<date>` (hors ]dateCuisson, dateLimite]),
 * `facteurs_incoherents:<id>` (facteurs ≠ [cuisson, …portions par ordre chronologique]).
 */
export function verifierHorizon(h: PlanHorizon, historique: readonly RepasPlanifie[] = []): string[] {
  const erreurs: string[] = [];
  const preps = new Map<string, Preparation>();
  for (const p of h.preparations) {
    if (preps.has(p.id)) erreurs.push(`preparation_en_double:${p.id}`);
    else preps.set(p.id, p);
  }
  const tous = tousLesRepas(h, historique);
  for (const m of tous) {
    const connue = m.preparationId !== undefined && preps.has(m.preparationId);
    if (m.origine === 'reste' && !connue) erreurs.push(`reste_orphelin:${m.date}:${m.creneau}`);
    if (m.origine === 'cuisine' && m.preparationId !== undefined && !connue) {
      erreurs.push(`cuisson_sans_preparation:${m.date}:${m.creneau}`);
    }
  }
  for (const p of preps.values()) {
    const liees = tous.filter((m) => m.preparationId === p.id);
    const cuissons = liees.filter((m) => m.origine === 'cuisine');
    const [cuisson] = cuissons;
    if (!cuisson) erreurs.push(`preparation_orpheline:${p.id}`);
    else if (cuissons.length > 1) erreurs.push(`cuissons_multiples:${p.id}`);
    else if (cuisson.date !== p.dateCuisson || cuisson.recetteId !== p.recetteId) erreurs.push(`cuisson_incoherente:${p.id}`);
    for (const d of new Set(liees.map((m) => m.date))) {
      if (liees.filter((m) => m.date === d).length > 1) erreurs.push(`meme_jour:${p.id}:${d}`);
    }
    const portions = liees.filter((m) => m.origine === 'reste');
    for (const m of portions) {
      if (m.recetteId !== p.recetteId) erreurs.push(`portion_incoherente:${p.id}:${m.date}`);
      if (m.date <= p.dateCuisson || m.date > p.dateLimite) erreurs.push(`portion_hors_fenetre:${p.id}:${m.date}`);
    }
    const attendus = [cuisson?.facteur ?? p.facteurs[0], ...portions.map((m) => m.facteur)];
    if (attendus.length !== p.facteurs.length || attendus.some((f, i) => f !== p.facteurs[i])) {
      erreurs.push(`facteurs_incoherents:${p.id}`);
    }
  }
  return erreurs;
}
