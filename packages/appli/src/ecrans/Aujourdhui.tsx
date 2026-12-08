import { dateLongue, majuscule } from '../affichage.ts';
import type { ReponsePlan } from '../api.ts';
import { EnTete } from '../composants/EnTete.tsx';

/**
 * Écran du jour — emplacement (Task 5 : modules de repas, résumé, jours suivants, actions).
 * `plan` : la dernière réponse du serveur ; `surPlan` : à appeler avec la réponse de chaque action.
 */
export function Aujourdhui({ plan }: { plan: ReponsePlan; surPlan: (r: ReponsePlan) => void }) {
  const jour = plan.jours[0];
  return (
    <main className="ecran">
      <EnTete titre="Aujourd'hui" dessus={jour ? majuscule(dateLongue(jour.date)) : undefined} />
      <section className="module">
        <p className="secondaire">Ton plan du jour s'affichera ici.</p>
      </section>
    </main>
  );
}
