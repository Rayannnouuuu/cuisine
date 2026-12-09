/**
 * En-tête de la liste de courses : total estimé de la semaine comparé au budget courses de la semaine (§7 de la
 * conception du plan 4). Le total est celui de la liste (paquets entiers, placard exclu), ce qu'on paie en caisse.
 */
import { NB, nombre } from '../affichage.ts';
import type { ListeCourses } from '../types.ts';
import '../styles/reglages-complets.css';

/** Au-delà de ce dépassement du budget (10 %), une phrase explique pourquoi et propose quoi faire. */
export const SEUIL_DEPASSEMENT = 0.1;
const JOURS_SEMAINE = 7;

/** Nombre de jours de la plage, bornes comprises (dates de calendrier). */
function joursDeLaPlage(du: string, au: string): number {
  return Math.round((Date.parse(`${au}T00:00:00Z`) - Date.parse(`${du}T00:00:00Z`)) / 86_400_000) + 1;
}

/** « ≈ 58 € » : le total arrondi à l'euro, toujours présenté comme une estimation. */
const eurosArrondis = (n: number): string => `≈${NB}${nombre(Math.round(n))}${NB}€`;
/** « 60 € », ou « 62,50 € » si le budget a des centimes. */
const montant = (n: number): string => `${nombre(n, Number.isInteger(n) ? 0 : 2)}${NB}€`;

/**
 * « ≈ 58 € · budget 60 € », et la phrase de dépassement au-delà de 10 %. Rien sans budget de la semaine (`null`, ou
 * réponse d'un serveur d'avant ce réglage), ni pour une plage choisie qui ne fait pas 7 jours : le budget vaut pour une
 * semaine de courses.
 */
export function BudgetSemaine({ liste, budgetSemaineEur }: { liste: ListeCourses; budgetSemaineEur: number | null | undefined }) {
  if (typeof budgetSemaineEur !== 'number' || !(budgetSemaineEur > 0)) return null;
  if (joursDeLaPlage(liste.du, liste.au) !== JOURS_SEMAINE) return null;
  const depasse = liste.totalEur > budgetSemaineEur * (1 + SEUIL_DEPASSEMENT);
  return (
    <section className="module budget-semaine" aria-label="Budget de la semaine">
      <p className="budget-semaine__ligne">
        <strong className="budget-semaine__total">{eurosArrondis(liste.totalEur)}</strong> · budget {montant(budgetSemaineEur)}
      </p>
      {depasse && (
        <p className="message message--info" role="status">
          Cette semaine dépasse ton budget : les paquets entiers coûtent plus que les portions. Tu peux augmenter le budget
          ou cuisiner 3 portions d'un coup (Réglages › Restes).
        </p>
      )}
    </section>
  );
}
