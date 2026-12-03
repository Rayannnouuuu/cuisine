import { CRENEAUX } from '@cuisine/core';
import type { Creneau } from '@cuisine/core';
import type { JourStocke, Reference } from './etat.ts';

const LIBELLES: Record<Creneau, string> = { petit_dejeuner: 'Petit-déj', dejeuner: 'Déjeuner', collation: 'Collation', diner: 'Dîner' };

/** Texte de la notification du matin (§3, §4.7) : le corps liste les repas que compte le titre (prévus et mangés). */
export function resumeDuJour(jour: JourStocke | undefined, ref: Reference): { titre: string; corps: string } {
  if (!jour) return { titre: 'Plan du jour indisponible', corps: 'Ouvre l\'appli pour le calculer.' };
  const comptes = jour.plan.repas.filter((m) => m.statut === 'prevu' || m.statut === 'mange');
  const kcal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(comptes.reduce((s, m) => s + m.nutriments.kcal, 0));
  const eur = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(comptes.reduce((s, m) => s + m.coutEur, 0));
  const lignes = [...comptes]
    .sort((a, b) => CRENEAUX.indexOf(a.creneau) - CRENEAUX.indexOf(b.creneau))
    .map((m) => {
      const nom = ref.recettes.find((r) => r.id === m.recetteId)?.nom ?? m.recetteId;
      const acc = m.accompagnement ? ref.accompagnements.find((a) => a.id === m.accompagnement?.id)?.nom ?? m.accompagnement.id : undefined;
      return `${LIBELLES[m.creneau]} · ${nom}${acc ? ` + ${acc}` : ''}`;
    });
  return { titre: `Aujourd'hui : ≈ ${kcal} kcal · ≈ ${eur} €`, corps: lignes.join('\n') };
}
