import type { Creneau } from '@cuisine/core';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { lireAffichageDuProfil, lireAffichageEnCache } from './affichageProfil.ts';
import type { AffichageProfil } from './affichageProfil.ts';
import { planGarde } from './affichage.ts';
import { appelerCuisine, ErreurApi } from './api.ts';
import { ecrireDernierEtat, envoyerCoche, lireDernierEtat, oublierDernierEtat, useVidageFile, viderFileCoches } from './cache.ts';
import type { ReponsePlan } from './api.ts';
import { BandeauHorsLigne } from './composants/BandeauHorsLigne.tsx';
import { Navigation } from './composants/Navigation.tsx';
import type { Onglet } from './composants/Navigation.tsx';
import { Aujourdhui } from './ecrans/Aujourdhui.tsx';
import { Progres } from './ecrans/Progres.tsx';
import { Connexion } from './ecrans/Connexion.tsx';
import { Courses } from './ecrans/Courses.tsx';
import { FicheRecette } from './ecrans/FicheRecette.tsx';
import { PremierLancement } from './ecrans/PremierLancement.tsx';
import { Recettes } from './ecrans/Recettes.tsx';
import { Reglages } from './ecrans/Reglages.tsx';
import { HEURES_REPAS } from './horloge.ts';
import { lotDe } from './lots.ts';
import { sessionGardee } from './session.ts';
import { supabase } from './supabase.ts';

type EtatSession = 'chargement' | 'connecte' | 'deconnecte';

/**
 * Racine de l'appli : la bannière hors ligne, puis la connexion ou l'espace connecté selon la session.
 * Une session gardée sur le téléphone ouvre l'espace connecté tout de suite, sans attendre `getSession()` : avec un
 * jeton expiré et sans réseau, celui-ci attend ~25 s les réessais de rafraîchissement de supabase-js. Le dernier plan
 * s'affiche donc aussitôt. `getSession()` confirme ensuite : aucune session (sans erreur réseau) ramène à la connexion.
 * Une session expirée qu'on ne peut pas rafraîchir faute de réseau compte comme connectée : l'appli s'ouvre.
 * SIGNED_OUT (déconnexion, ou session refusée par la fonction après rejeu) ramène toujours à la connexion.
 */
export function App() {
  const [session, setSession] = useState<EtatSession>(() => (sessionGardee() ? 'connecte' : 'chargement'));

  useEffect(() => {
    let actif = true;
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!actif) return;
      const gardee = data.session !== null || (error !== null && isAuthRetryableFetchError(error));
      setSession((s) => (gardee ? (s === 'chargement' ? 'connecte' : s) : 'deconnecte'));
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
  /** `garde` : le plan vient du téléphone et n'a pas pu être remis à jour (quand il a été gardé, et pourquoi). */
  | { nom: 'pret'; plan: ReponsePlan; garde?: { le: number; horsLigne: boolean } }
  | { nom: 'erreur'; erreur: ErreurApi };

/** Au retour au premier plan, l'appli redemande le plan s'il date de plus longtemps (iOS la rouvre sans la relancer). */
export const RAFRAICHIR_APRES_MS = 15 * 60_000;

/**
 * Après connexion : `assurer`, puis le premier lancement (409 profil_absent) ou l'écran du jour (200).
 * Le dernier plan reçu est gardé sur le téléphone (`dernierEtat`) : à l'ouverture il s'affiche aussitôt, puis `assurer`
 * le remplace. Sans réseau ou sans serveur, il reste affiché (jamais d'écran vide s'il existe) avec la date où il a été
 * gardé, et il est redemandé au retour du réseau, puis dès que la session est rafraîchie.
 */
function EspaceConnecte() {
  const [etape, setEtape] = useState<Etape>({ nom: 'chargement' });
  const [onglet, setOnglet] = useState<Onglet>(() => (new URLSearchParams(window.location.search).has('jour') ? 'aujourdhui' : 'progres'));
  const [recette, setRecette] = useState<{ date: string; creneau: Creneau } | null>(null);
  const [affichage, setAffichage] = useState<AffichageProfil>({});
  const monte = useRef(true);
  /** Avance à chaque plan reçu et à chaque `charger` : une réponse plus ancienne qu'un plan reçu depuis est ignorée. */
  const generation = useRef(0);
  /**
   * Dernier plan reçu du serveur (ms) ; 0 tant qu'aucun ne l'a été depuis l'ouverture (un plan gardé ne compte pas).
   * Sert au rafraîchissement au retour au premier plan. Un essai raté ne le change pas.
   */
  const derniereMaj = useRef(0);
  /** Génération du `charger` en cours ; 0 si aucun. */
  const enVol = useRef(0);
  /** Un événement (réseau, session) est arrivé pendant un `charger` : il sera relancé une fois s'il échoue hors ligne. */
  const aRelancer = useRef(false);

  /** Un plan reçu du serveur (`assurer` ou une action) : affiché, puis gardé pour la prochaine ouverture. */
  const recevoir = useCallback((plan: ReponsePlan) => {
    generation.current += 1;
    derniereMaj.current = Date.now();
    setEtape({ nom: 'pret', plan });
    void ecrireDernierEtat(plan);
  }, []);

  const charger = useCallback(async (): Promise<void> => {
    const moi = ++generation.current;
    enVol.current = moi;
    aRelancer.current = false;
    const courant = () => monte.current && generation.current === moi;
    let echecHorsLigne = false;
    setEtape((e) => (e.nom === 'pret' ? e : { nom: 'chargement' }));
    // Le plan gardé s'affiche aussitôt (ouverture rapide, sans réseau comprise) ; la réponse du serveur le remplace.
    const garde = lireDernierEtat();
    void garde.then((d) => {
      if (d && courant()) setEtape((e) => (e.nom === 'chargement' ? { nom: 'pret', plan: d.plan } : e));
    });
    try {
      const plan = await appelerCuisine<ReponsePlan>({ action: 'assurer' });
      if (courant()) recevoir(plan);
    } catch (e) {
      if (!courant()) return;
      if (e instanceof ErreurApi && e.code === 'profil_absent') {
        void oublierDernierEtat(); // plus de profil sur le serveur : ce plan n'a plus de sens
        setEtape({ nom: 'premier_lancement' });
        return;
      }
      if (e instanceof ErreurApi && e.statut === 401) return; // SIGNED_OUT : App affiche la connexion
      const erreur = e instanceof ErreurApi ? e : new ErreurApi(0, 'inconnue');
      echecHorsLigne = erreur.code === 'hors_ligne';
      const d = await garde;
      if (!courant()) return;
      // Un plan gardé reste affiché (celui déjà à l'écran s'il y en a un), avec une phrase qui dit d'où il vient.
      setEtape((avant) => (d
        ? { nom: 'pret', plan: avant.nom === 'pret' ? avant.plan : d.plan, garde: { le: d.le, horsLigne: echecHorsLigne } }
        : { nom: 'erreur', erreur }));
    } finally {
      if (enVol.current === moi) {
        enVol.current = 0;
        // Réseau ou session revenus pendant cet essai, qui a échoué hors ligne : un seul nouvel essai.
        if (echecHorsLigne && aRelancer.current && courant()) void charger();
        aRelancer.current = false;
      }
    }
  }, [recevoir]);

  /** Redemande le plan ; pendant un `charger` en cours, attend son issue (jamais deux appels à la fois). */
  const relancer = useCallback(() => {
    if (enVol.current !== 0) aRelancer.current = true;
    else void charger();
  }, [charger]);

  useEffect(() => {
    monte.current = true;
    void charger();
    return () => {
      monte.current = false;
    };
  }, [charger]);

  // Retour du réseau après un échec hors ligne (écran d'erreur ou plan gardé) : on recharge sans attendre un tapotement.
  // À l'événement `online` seulement : un réseau annoncé mais injoignable ne relance pas `assurer` en boucle.
  const aRecharger = (etape.nom === 'erreur' && etape.erreur.code === 'hors_ligne') || (etape.nom === 'pret' && etape.garde?.horsLigne === true);
  useEffect(() => {
    if (!aRecharger) return;
    window.addEventListener('online', relancer);
    return () => window.removeEventListener('online', relancer);
  }, [aRecharger, relancer]);

  // Session rafraîchie (TOKEN_REFRESHED) ou confirmée au retour au premier plan (SIGNED_IN) : le réseau et la session
  // sont revenus. Au retour du réseau, `charger` a pu échouer aussitôt : supabase-js garde 60 s l'échec d'un
  // rafraîchissement, sans requête. Le plan gardé hors ligne est donc redemandé à cet événement, et la file des coches
  // vidée. Une relance par événement, jamais de boucle ; le rappel reste synchrone et sans appel à Supabase
  // (recommandation de la bibliothèque) : la suite part juste après.
  const enAttente = useRef(aRecharger);
  useEffect(() => { enAttente.current = aRecharger; }, [aRecharger]);
  useEffect(() => {
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    const { data } = supabase.auth.onAuthStateChange((evenement) => {
      if (evenement !== 'TOKEN_REFRESHED' && evenement !== 'SIGNED_IN') return;
      clearTimeout(minuterie);
      minuterie = setTimeout(() => {
        void viderFileCoches(envoyerCoche);
        if (enAttente.current) relancer();
      }, 0);
    });
    return () => {
      clearTimeout(minuterie);
      data.subscription.unsubscribe();
    };
  }, [relancer]);

  // Retour au premier plan : un plan de plus de RAFRAICHIR_APRES_MS est redemandé (le plan affiché reste en attendant).
  const pret = etape.nom === 'pret';
  useEffect(() => {
    if (!pret) return;
    const surVisibilite = () => {
      if (document.visibilityState !== 'hidden' && Date.now() - derniereMaj.current >= RAFRAICHIR_APRES_MS) relancer();
    };
    document.addEventListener('visibilitychange', surVisibilite);
    return () => document.removeEventListener('visibilitychange', surVisibilite);
  }, [pret, relancer]);

  // Heures des repas, déjeuners emportés et répartition : relus à chaque nouveau plan (les réglages ont pu changer),
  // jamais avant le plan et sans le bloquer. Le cache sert tout de suite (hors ligne compris) ; la lecture du profil
  // le remplace si elle aboutit, et un cache arrivé après elle est ignoré.
  const planCourant = etape.nom === 'pret' ? etape.plan : null;
  useEffect(() => {
    if (!planCourant) return;
    let actif = true;
    let frais = false;
    void lireAffichageEnCache().then((c) => { if (actif && !frais && c) setAffichage(c); });
    void lireAffichageDuProfil().then((v) => { if (actif && v) { frais = true; setAffichage(v); } });
    return () => { actif = false; };
  }, [planCourant]);

  // Une fiche s'ouvre en haut de page (à la fermeture, l'écran du jour garde sa position).
  useEffect(() => { if (recette) document.documentElement.scrollTop = 0; }, [recette]);

  // Le repas ouvert a disparu du plan : la fiche est oubliée (elle ne se rouvrira pas seule sur ce créneau).
  const repasOuvert = planCourant && recette
    ? planCourant.jours.find((j) => j.date === recette.date)?.plan.repas.find((r) => r.creneau === recette.creneau)
    : undefined;
  const ficheOrpheline = recette !== null && planCourant !== null && repasOuvert === undefined;
  useEffect(() => { if (ficheOrpheline) setRecette(null); }, [ficheOrpheline]);

  const choisirOnglet = useCallback((o: Onglet) => { setRecette(null); setOnglet(o); }, []);
  const ouvrirRecette = useCallback((date: string, creneau: Creneau) => setRecette({ date, creneau }), []);
  const fermerRecette = useCallback(() => setRecette(null), []);

  const majPlan = recevoir;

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
      return (
        <>
          {onglet === 'progres' && (
            <Progres
              plan={etape.plan} surPlan={majPlan} ouvrirAujourdhui={() => choisirOnglet('aujourdhui')}
              heuresRepas={heuresRepas} repartition={affichage.repartition}
              note={etape.garde && planGarde(new Date(etape.garde.le), etape.garde.horsLigne)}
            />
          )}
          {onglet === 'aujourdhui' && (
            // Masquée (et non démontée) pendant la fiche : le jour choisi est retrouvé au retour.
            <div hidden={repasOuvert !== undefined}>
              <Aujourdhui
                plan={etape.plan} surPlan={majPlan} ouvrirRecette={ouvrirRecette}
                joursDejeunerEmporte={affichage.joursDejeunerEmporte} heuresRepas={heuresRepas}
                repartition={affichage.repartition}
                note={etape.garde && planGarde(new Date(etape.garde.le), etape.garde.horsLigne)}
              />
            </div>
          )}
          {onglet === 'aujourdhui' && repasOuvert && (
            <FicheRecette
              key={`${repasOuvert.date}-${repasOuvert.creneau}`} repas={repasOuvert} lot={lotDe(etape.plan.jours, repasOuvert)}
              heureRepas={heuresRepas[repasOuvert.creneau]} surRetour={fermerRecette}
            />
          )}
          {onglet === 'recettes' && <Recettes surPlan={majPlan} />}
          {onglet === 'courses' && <Courses surPlan={majPlan} />}
          {onglet === 'reglages' && <Reglages surPlan={majPlan} progres={etape.plan.progres} />}
          <Navigation actif={onglet} surChoix={choisirOnglet} />
        </>
      );
    }
  }
}
