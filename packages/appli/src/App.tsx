import type { Creneau } from '@cuisine/core';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { lireAffichageDuProfil, lireAffichageEnCache } from './affichageProfil.ts';
import type { AffichageProfil } from './affichageProfil.ts';
import { appelerCuisine, ErreurApi } from './api.ts';
import { useVidageFile } from './cache.ts';
import type { ReponsePlan } from './api.ts';
import { BandeauHorsLigne, useEnLigne } from './composants/BandeauHorsLigne.tsx';
import { Navigation } from './composants/Navigation.tsx';
import type { Onglet } from './composants/Navigation.tsx';
import { Aujourdhui } from './ecrans/Aujourdhui.tsx';
import { Connexion } from './ecrans/Connexion.tsx';
import { Courses } from './ecrans/Courses.tsx';
import { FicheRecette } from './ecrans/FicheRecette.tsx';
import { PremierLancement } from './ecrans/PremierLancement.tsx';
import { Reglages } from './ecrans/Reglages.tsx';
import { HEURES_REPAS } from './horloge.ts';
import { lotDe } from './lots.ts';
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
  const [recette, setRecette] = useState<{ date: string; creneau: Creneau } | null>(null);
  const [affichage, setAffichage] = useState<AffichageProfil>({});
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

  // Heures des repas et déjeuners emportés : lus une fois le plan chargé (le plan d'abord, jamais bloqué par eux).
  // Le cache sert tout de suite (hors ligne compris), la lecture du profil le remplace si elle aboutit.
  const planPret = etape.nom === 'pret';
  useEffect(() => {
    if (!planPret) return;
    let actif = true;
    void lireAffichageEnCache().then((c) => { if (actif && c) setAffichage(c); });
    void lireAffichageDuProfil().then((v) => { if (actif && v) setAffichage(v); });
    return () => { actif = false; };
  }, [planPret]);

  // Une fiche s'ouvre en haut de page.
  useEffect(() => { document.documentElement.scrollTop = 0; }, [recette]);

  const choisirOnglet = useCallback((o: Onglet) => { setRecette(null); setOnglet(o); }, []);
  const ouvrirRecette = useCallback((date: string, creneau: Creneau) => setRecette({ date, creneau }), []);
  const fermerRecette = useCallback(() => setRecette(null), []);

  const majPlan = useCallback((plan: ReponsePlan) => setEtape({ nom: 'pret', plan }), []);

  // Coches de courses faites hors ligne : envoyées dès l'ouverture et au retour du réseau, même sans ouvrir Courses.
  useVidageFile();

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
    case 'pret': {
      const heuresRepas = affichage.heuresRepas ?? HEURES_REPAS;
      const repasOuvert = recette
        ? etape.plan.jours.find((j) => j.date === recette.date)?.plan.repas.find((r) => r.creneau === recette.creneau)
        : undefined;
      return (
        <>
          {onglet === 'aujourdhui' && (
            // Masquée (et non démontée) pendant la fiche : le jour choisi est retrouvé au retour.
            <div hidden={repasOuvert !== undefined}>
              <Aujourdhui
                plan={etape.plan} surPlan={majPlan} ouvrirRecette={ouvrirRecette}
                joursDejeunerEmporte={affichage.joursDejeunerEmporte} heuresRepas={heuresRepas}
                repartition={affichage.repartition}
              />
            </div>
          )}
          {onglet === 'aujourdhui' && repasOuvert && (
            <FicheRecette
              key={`${repasOuvert.date}-${repasOuvert.creneau}`} repas={repasOuvert} lot={lotDe(etape.plan.jours, repasOuvert)}
              heureRepas={heuresRepas[repasOuvert.creneau]} surRetour={fermerRecette}
            />
          )}
          {onglet === 'courses' && <Courses surPlan={majPlan} />}
          {onglet === 'reglages' && <Reglages surPlan={majPlan} />}
          <Navigation actif={onglet} surChoix={choisirOnglet} />
        </>
      );
    }
  }
}
