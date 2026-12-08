import type { ReponsePlan } from '../api.ts';
import { EnTete } from '../composants/EnTete.tsx';

/**
 * Premier lancement guidé — emplacement (Task 4 : avertissement, profil, budgets, goûts, heures, installation).
 * `surTermine` : à appeler avec la réponse de l'action `reglages` ; App affiche alors l'écran du jour.
 */
export function PremierLancement(_p: { surTermine: (r: ReponsePlan) => void }) {
  return (
    <main className="ecran">
      <EnTete titre="Bienvenue" dessus="Premier lancement" />
      <section className="module">
        <p className="secondaire">Le premier lancement guidé s'affichera ici.</p>
      </section>
    </main>
  );
}
