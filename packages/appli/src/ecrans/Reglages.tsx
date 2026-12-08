import { useState } from 'react';
import type { ReponsePlan } from '../api.ts';
import { EnTete } from '../composants/EnTete.tsx';
import { supabase } from '../supabase.ts';

/**
 * Réglages — emplacement (Task 4 : formulaires du premier lancement préremplis, « Enregistrer »).
 * `surPlan` : à appeler avec la réponse de l'action `reglages`. La déconnexion est déjà là.
 */
export function Reglages(_p: { surPlan: (r: ReponsePlan) => void }) {
  const [enCours, setEnCours] = useState(false);

  async function deconnecter() {
    setEnCours(true);
    // Retire la session de cet appareil (SIGNED_OUT : App affiche la connexion), même sans réseau.
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    setEnCours(false);
  }

  return (
    <main className="ecran">
      <EnTete titre="Réglages" />
      <section className="module">
        <p className="secondaire">Ton profil, tes goûts, tes budgets et tes heures se régleront ici.</p>
      </section>
      <button type="button" className="pilule pilule--large" disabled={enCours} onClick={() => void deconnecter()}>
        Se déconnecter
      </button>
    </main>
  );
}
