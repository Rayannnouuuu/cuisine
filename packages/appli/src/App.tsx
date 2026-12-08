import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appelerCuisine, ErreurApi } from './api.ts';
import type { ReponsePlan } from './api.ts';
import { BandeauHorsLigne, useEnLigne } from './composants/BandeauHorsLigne.tsx';
import { Navigation } from './composants/Navigation.tsx';
import type { Onglet } from './composants/Navigation.tsx';
import { Aujourdhui } from './ecrans/Aujourdhui.tsx';
import { Connexion } from './ecrans/Connexion.tsx';
import { Courses } from './ecrans/Courses.tsx';
import { PremierLancement } from './ecrans/PremierLancement.tsx';
import { Reglages } from './ecrans/Reglages.tsx';
import { supabase } from './supabase.ts';

type EtatSession = 'chargement' | 'connecte' | 'deconnecte';

/**
 * Racine de l'appli : la bannière hors ligne, puis la connexion ou l'espace connecté selon la session.
 * Une session expirée qu'on ne peut pas rafraîchir faute de réseau compte comme connectée : l'appli s'ouvre.
 * SIGNED_OUT (déconnexion, ou session refusée par la fonction après rejeu) ramène à la connexion.
 */
export function App() {
  const [session, setSession] = useState<EtatSession>('chargement');

  useEffect(() => {
    let actif = true;
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!actif) return;
      const gardee = data.session !== null || (error !== null && isAuthRetryableFetchError(error));
      setSession((s) => (s === 'chargement' ? (gardee ? 'connecte' : 'deconnecte') : s));
    });
    // Rappel synchrone et sans appel à Supabase : la bibliothèque le recommande pour éviter les blocages.
    const { data } = supabase.auth.onAuthStateChange((evenement, s) => {
      if (evenement === 'SIGNED_OUT') setSession('deconnecte');
      else if (evenement === 'SIGNED_IN' && s) setSession('connecte');
    });
    return () => {
      actif = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const avecBarre = session === 'connecte';
  return (
    <div className={avecBarre ? 'appli appli--avec-barre' : 'appli'}>
      <BandeauHorsLigne />
      {session === 'chargement' && <div className="attente" aria-hidden="true" />}
      {session === 'deconnecte' && <Connexion />}
      {session === 'connecte' && <EspaceConnecte />}
    </div>
  );
}

type Etape =
  | { nom: 'chargement' }
  | { nom: 'premier_lancement' }
  | { nom: 'pret'; plan: ReponsePlan }
  | { nom: 'erreur'; erreur: ErreurApi };

/** Après connexion : `assurer`, puis le premier lancement (409 profil_absent) ou l'écran du jour (200). */
function EspaceConnecte() {
  const [etape, setEtape] = useState<Etape>({ nom: 'chargement' });
  const [onglet, setOnglet] = useState<Onglet>('aujourdhui');
  const enLigne = useEnLigne();
  const monte = useRef(true);

  const charger = useCallback(async () => {
    setEtape({ nom: 'chargement' });
    try {
      const plan = await appelerCuisine<ReponsePlan>({ action: 'assurer' });
      if (monte.current) setEtape({ nom: 'pret', plan });
    } catch (e) {
      if (!monte.current) return;
      if (e instanceof ErreurApi && e.code === 'profil_absent') setEtape({ nom: 'premier_lancement' });
      else if (e instanceof ErreurApi && e.statut === 401) return; // SIGNED_OUT : App affiche la connexion
      else setEtape({ nom: 'erreur', erreur: e instanceof ErreurApi ? e : new ErreurApi(0, 'inconnue') });
    }
  }, []);

  useEffect(() => {
    monte.current = true;
    void charger();
    return () => {
      monte.current = false;
    };
  }, [charger]);

  // Retour du réseau après un échec hors ligne : on recharge sans attendre un tapotement.
  const horsLigneEnEchec = etape.nom === 'erreur' && etape.erreur.code === 'hors_ligne';
  useEffect(() => {
    if (enLigne && horsLigneEnEchec) void charger();
  }, [enLigne, horsLigneEnEchec, charger]);

  const majPlan = useCallback((plan: ReponsePlan) => setEtape({ nom: 'pret', plan }), []);

  switch (etape.nom) {
    case 'chargement':
      return <p className="attente" role="status">Préparation de ta journée…</p>;
    case 'premier_lancement':
      return <PremierLancement surTermine={majPlan} />;
    case 'erreur':
      return (
        <main className="ecran attente">
          <div className="actions">
            <p role="alert">
              {etape.erreur.code === 'hors_ligne'
                ? 'Pas de réseau pour le moment. Ton plan s\'affichera dès que la connexion reviendra.'
                : 'Le serveur ne répond pas comme prévu. Réessaie dans un instant.'}
            </p>
            <button type="button" className="pilule pilule--action" onClick={() => void charger()}>Réessayer</button>
          </div>
        </main>
      );
    case 'pret':
      return (
        <>
          {onglet === 'aujourdhui' && <Aujourdhui plan={etape.plan} surPlan={majPlan} />}
          {onglet === 'courses' && <Courses />}
          {onglet === 'reglages' && <Reglages surPlan={majPlan} />}
          <Navigation actif={onglet} surChoix={setOnglet} />
        </>
      );
  }
}
