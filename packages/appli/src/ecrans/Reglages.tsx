import type { VueProgres } from '@cuisine/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appelerCuisine, ErreurApi } from '../api.ts';
import type { ReponsePlan } from '../api.ts';
import { useEnLigne } from '../composants/BandeauHorsLigne.tsx';
import { EnTete } from '../composants/EnTete.tsx';
import { FeuilleObjectif } from '../composants/FeuilleObjectif.tsx';
import { arriveeTexte, poidsTexte } from '../affichage.ts';
import {
  SectionBudgets, SectionGouts, SectionHeures, SectionMateriel, SectionProfil, SectionRepartition, SectionRestes,
  SectionRythme, SectionTemps, SectionVariete,
} from '../composants/SectionsReglages.tsx';
import {
  aDesErreurs, classerErreurs, SAISIE_DEFAUT, sansErreurs, verifierFormulaire, versFormulaire, versSaisie,
} from '../reglages.ts';
import type { Erreurs, Formulaire, SaisieReglages } from '../reglages.ts';
import { supabase } from '../supabase.ts';
import { Installation } from './Installation.tsx';
import { SectionDonnees } from '../composants/SectionDonnees.tsx';
import { SectionPrix } from '../composants/SectionPrix.tsx';
import { APropos } from './APropos.tsx';

type Chargement = { etat: 'chargement' } | { etat: 'erreur' } | { etat: 'pret' };

const MESSAGE_A_CORRIGER = 'Certaines valeurs ne sont pas valides : corrige-les puis enregistre à nouveau.';

/** Lecture du profil enregistré (RLS : seulement le sien) ; `null` tant que le premier lancement n'est pas fait. */
async function lireReglages(): Promise<SaisieReglages | null> {
  const { data, error } = await supabase.from('profil').select('profil, preferences, reglages').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.profil || !data.preferences || !data.reglages) return null;
  return { profil: data.profil, preferences: data.preferences, reglages: data.reglages } as SaisieReglages;
}

/**
 * Réglages : les formulaires du premier lancement, préremplis depuis la table `profil`. « Enregistrer » envoie l'action
 * `reglages` (le serveur recalcule selon ce qui a changé) et `surPlan` reçoit le plan à jour. Plus la déconnexion.
 */
export function Reglages({ surPlan, progres }: { surPlan: (r: ReponsePlan) => void; progres?: VueProgres }) {
  const [objectifOuvert, setObjectifOuvert] = useState(false);
  const [chargement, setChargement] = useState<Chargement>({ etat: 'chargement' });
  const [f, setF] = useState<Formulaire>(() => versFormulaire(SAISIE_DEFAUT));
  const [erreurs, setErreurs] = useState<Erreurs>({});
  const [autres, setAutres] = useState<string[]>([]);
  const [message, setMessage] = useState<{ type: 'ok' | 'erreur'; texte: string } | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [deconnexion, setDeconnexion] = useState(false);
  const occupe = useRef(false);
  const monte = useRef(true);
  const enLigne = useEnLigne();
  const [aPropos, setAPropos] = useState(false);
  const boutonAPropos = useRef<HTMLButtonElement>(null);
  const retourAPropos = useRef(false);

  const charger = useCallback(async () => {
    setChargement({ etat: 'chargement' });
    try {
      const saisie = await lireReglages();
      if (!monte.current) return;
      if (saisie) setF(versFormulaire(saisie));
      setChargement({ etat: 'pret' });
    } catch {
      if (monte.current) setChargement({ etat: 'erreur' });
    }
  }, []);

  useEffect(() => {
    monte.current = true;
    void charger();
    return () => { monte.current = false; };
  }, [charger]);

  const maj = (partiel: Partial<Formulaire>): void => {
    setF((avant) => ({ ...avant, ...partiel }));
    setErreurs((avant) => sansErreurs(avant, partiel));
    setMessage(null);
  };

  async function enregistrer() {
    if (occupe.current) return;
    // Contrôles de l'écran d'abord : rien ne part tant qu'un réglage est hors de ses bornes.
    const locales = verifierFormulaire(f);
    if (aDesErreurs(locales)) {
      setErreurs(locales);
      setAutres([]);
      setMessage({ type: 'erreur', texte: MESSAGE_A_CORRIGER });
      return;
    }
    occupe.current = true;
    setEnCours(true);
    setMessage(null);
    setErreurs({});
    setAutres([]);
    try {
      const plan = await appelerCuisine<ReponsePlan>({ action: 'reglages', ...versSaisie(f) });
      if (!monte.current) return;
      surPlan(plan);
      setMessage({ type: 'ok', texte: 'Réglages enregistrés. Ton plan est à jour.' });
    } catch (e) {
      if (!monte.current) return;
      if (e instanceof ErreurApi && e.code === 'reglages_invalides') {
        const { parCle, autres: reste } = classerErreurs(e.details);
        setErreurs(parCle);
        setAutres(reste);
        setMessage({ type: 'erreur', texte: MESSAGE_A_CORRIGER });
      } else if (e instanceof ErreurApi && e.code === 'hors_ligne') {
        setMessage({ type: 'erreur', texte: 'Pas de réseau : réessaie dès que la connexion revient.' });
      } else if (!(e instanceof ErreurApi && e.statut === 401)) {
        setMessage({ type: 'erreur', texte: "Le serveur n'a pas pu enregistrer tes réglages. Réessaie dans un instant." });
      }
    } finally {
      occupe.current = false;
      if (monte.current) setEnCours(false);
    }
  }

  async function deconnecter() {
    setDeconnexion(true);
    // Retire la session de cet appareil (SIGNED_OUT : App affiche la connexion), même sans réseau.
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    if (monte.current) setDeconnexion(false);
  }

  // ---------------------------------------------------------------- Mes données et À propos (bas de page)
  const ouvrirAPropos = useCallback(() => {
    document.documentElement.scrollTop = 0; // la page s'ouvre en haut
    setAPropos(true);
  }, []);
  const fermerAPropos = useCallback(() => {
    retourAPropos.current = true;
    setAPropos(false);
  }, []);
  useEffect(() => {
    if (aPropos || !retourAPropos.current) return;
    retourAPropos.current = false;
    boutonAPropos.current?.focus(); // et le fait défiler jusqu'au bouton
  }, [aPropos]);

  // Page « À propos » : elle remplace l'écran ; au retour, les saisies sont gardées (état de Reglages) et le focus
  // revient sur le bouton qui l'a ouverte.
  if (aPropos) return <APropos surRetour={fermerAPropos} />;

  const proprietes = { f, maj, erreurs };
  const o = progres?.objectif ?? null;
  return (
    <main className="ecran">
      <EnTete titre="Réglages" />

      {/* Objectif de poids : hors du formulaire, il s'enregistre par sa propre feuille (jamais par « Enregistrer »). */}
      {progres && (
        <section className="module formulaire" aria-labelledby="reglages-objectif">
          <h2 className="module__titre" id="reglages-objectif">Objectif</h2>
          {o ? (
            <>
              <p>Poids visé : {poidsTexte(o.poidsViseKg)} · rythme : {o.rythmeKgSemaine.toLocaleString('fr-FR')} kg par semaine</p>
              <p className="secondaire">Départ : {poidsTexte(o.poidsDepartKg)}, le {o.dateDepart.split('-').reverse().join('/')}</p>
              {o.arriveeEstimee && <p className="secondaire">Arrivée estimée {arriveeTexte(o.arriveeEstimee)}</p>}
            </>
          ) : <p className="secondaire">Aucun objectif de poids pour le moment.</p>}
          <button type="button" className="pilule pilule--fond pilule--large" onClick={() => setObjectifOuvert(true)}>
            {o ? 'Modifier' : 'Fixer un objectif'}
          </button>
        </section>
      )}
      {progres && objectifOuvert && (
        <FeuilleObjectif progres={progres} surPlan={surPlan} surFermer={() => setObjectifOuvert(false)} />
      )}

      {chargement.etat === 'chargement' && <p className="attente" role="status">Chargement de tes réglages…</p>}
      {chargement.etat === 'erreur' && (
        <section className="module formulaire">
          <p role="alert">Impossible de lire tes réglages pour le moment.</p>
          <button type="button" className="pilule pilule--action" onClick={() => void charger()}>Réessayer</button>
        </section>
      )}

      {chargement.etat === 'pret' && (
        <form
          className="ecran" aria-busy={enCours}
          // Seul « Enregistrer » envoie : Entrée dans un champ (recherche d'aliments, « Rechercher » du clavier iPhone) ne soumet pas.
          onKeyDown={(ev) => { if (ev.key === 'Enter' && ev.target instanceof HTMLInputElement) ev.preventDefault(); }}
          onSubmit={(ev) => { ev.preventDefault(); void enregistrer(); }}>
          {autres.length > 0 && (
            <div className="message message--erreur" role="alert">
              <ul>{autres.map((a) => <li key={a}>{a}</li>)}</ul>
            </div>
          )}
          <section className="module formulaire">
            <h2 className="module__titre">Profil</h2><SectionProfil {...proprietes} /><SectionRythme {...proprietes} />
          </section>
          <section className="module formulaire"><h2 className="module__titre">Répartition entre les repas</h2><SectionRepartition {...proprietes} /></section>
          <section className="module formulaire"><h2 className="module__titre">Budget</h2><SectionBudgets {...proprietes} /></section>
          <section className="module formulaire"><h2 className="module__titre">Goûts</h2><SectionGouts {...proprietes} /></section>
          <section className="module formulaire"><h2 className="module__titre">Temps</h2><SectionTemps {...proprietes} /></section>
          <section className="module formulaire"><h2 className="module__titre">Matériel</h2><SectionMateriel {...proprietes} /></section>
          <section className="module formulaire"><h2 className="module__titre">Restes</h2><SectionRestes {...proprietes} /></section>
          <section className="module formulaire"><h2 className="module__titre">Variété</h2><SectionVariete {...proprietes} /></section>
          <section className="module formulaire"><h2 className="module__titre">Heures</h2><SectionHeures {...proprietes} /></section>
          <section className="module formulaire"><h2 className="module__titre">Notifications</h2><Installation /></section>

          {message && (
            <p className={message.type === 'ok' ? 'message message--info' : 'message message--erreur'} role={message.type === 'ok' ? 'status' : 'alert'}>
              {message.texte}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="pilule pilule--action pilule--large" disabled={enCours || !enLigne}>Enregistrer</button>
            {!enLigne && <p className="champ__aide">Il faut du réseau pour ça.</p>}
          </div>
        </form>
      )}

      {/* Prix corrigés (§4.2) : hors du formulaire, juste au-dessus de Mes données. */}
      <SectionPrix />

      {/* Bas de page, après toutes les sections de réglages : Mes données, À propos, puis la déconnexion. */}
      <SectionDonnees />
      <button ref={boutonAPropos} type="button" className="pilule pilule--large" onClick={ouvrirAPropos}>À propos</button>

      <button type="button" className="pilule pilule--large" disabled={deconnexion} onClick={() => void deconnecter()}>
        Se déconnecter
      </button>
    </main>
  );
}
