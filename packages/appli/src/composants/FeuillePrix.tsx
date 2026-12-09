import type { Ingredient } from '@cuisine/core';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { nombre } from '../affichage.ts';
import { ErreurApi } from '../api.ts';
import { chargerPrixUtilisateur, enregistrerPrix, libelleUnite, lirePrix, prixUnitaire, retablirPrix } from '../prix.ts';
import { useEnLigne } from './BandeauHorsLigne.tsx';
import { Feuille } from './FeuilleActions.tsx';
import '../styles/prix.css';

const HORS_LIGNE = 'Pas de réseau : réessaie dès que la connexion revient.';

/**
 * Les prix corrigés de l'utilisateur, lus à l'ouverture de l'écran et au retour du réseau ; `recharger` les relit
 * après un changement. Sans réseau ou en cas d'échec : aucun, et les prix par défaut s'affichent.
 */
export function usePrixCorriges(): { prix: Readonly<Record<string, number>>; recharger: () => void } {
  const enLigne = useEnLigne();
  const [prix, setPrix] = useState<Readonly<Record<string, number>>>({});
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!enLigne) return undefined;
    let actif = true;
    void (async () => {
      try {
        const lus = await chargerPrixUtilisateur();
        if (actif) setPrix(lus);
      } catch {
        // les prix par défaut s'affichent : la feuille le dira si le réseau manque
      }
    })();
    return () => { actif = false; };
  }, [enLigne, version]);
  const recharger = useCallback(() => setVersion((v) => v + 1), []);
  return { prix, recharger };
}

interface ProprietesFeuillePrix {
  ingredient: Ingredient;
  /** Le prix qui sert aujourd'hui, dans l'unité de l'ingrédient : le prix corrigé s'il y en a un, sinon celui par défaut. */
  prixActuel: number;
  /** Feuille fermée ; `change` : un prix a été enregistré ou rétabli. */
  surFini: (change: boolean) => void;
}

/**
 * « Je le paie plutôt… » (§4.2) : le prix d'un ingrédient dans son unité (€/kg, €/L ou €/unité), le prix par défaut
 * rappelé, et « Revenir au prix par défaut » quand il est corrigé. Il vaut pour les listes de courses et les prochains
 * plans, pas pour les repas déjà planifiés. Exige le réseau.
 */
export function FeuillePrix({ ingredient, prixActuel, surFini }: ProprietesFeuillePrix) {
  const enLigne = useEnLigne();
  const idChamp = useId();
  const [saisie, setSaisie] = useState(() => nombre(prixActuel, 2));
  const [invalide, setInvalide] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const occupe = useRef(false); // drapeau synchrone : un double tapotement n'envoie qu'une fois
  const modifie = useRef(false);
  const monte = useRef(true);
  useEffect(() => {
    monte.current = true;
    return () => { monte.current = false; };
  }, []);
  // Prix corrigé arrivé après l'ouverture : il remplace la saisie tant qu'elle n'a pas été touchée.
  useEffect(() => {
    if (!modifie.current) setSaisie(nombre(prixActuel, 2));
  }, [prixActuel]);

  const corrige = prixActuel !== ingredient.prix;
  const inactif = enCours || !enLigne;
  const idAide = `${idChamp}-aide`;
  const idErreur = `${idChamp}-erreur`;

  async function envoyer(action: () => Promise<void>, echec: string) {
    occupe.current = true;
    setEnCours(true);
    setErreur(null);
    try {
      await action();
      surFini(true);
    } catch (e) {
      if (monte.current) setErreur(e instanceof ErreurApi && e.code === 'hors_ligne' ? HORS_LIGNE : echec);
    } finally {
      occupe.current = false;
      if (monte.current) setEnCours(false);
    }
  }

  function enregistrer() {
    if (occupe.current || !enLigne) return;
    const prix = lirePrix(saisie);
    if (prix === null) {
      setInvalide(true);
      return;
    }
    void envoyer(() => enregistrerPrix(ingredient.id, prix), "Le prix n'a pas pu être enregistré. Réessaie dans un instant.");
  }

  function retablir() {
    if (occupe.current || !enLigne) return;
    setInvalide(false);
    void envoyer(() => retablirPrix(ingredient.id), "Le prix par défaut n'a pas pu être rétabli. Réessaie dans un instant.");
  }

  return (
    <Feuille titre="Je le paie plutôt…" surFermer={() => { if (!occupe.current) surFini(false); }}>
      <p className="secondaire feuille__sous-titre">{ingredient.nom}</p>
      <form className="prix__formulaire" aria-busy={enCours} onSubmit={(e) => { e.preventDefault(); enregistrer(); }}>
        <div className="champ">
          <label className="champ__libelle" htmlFor={idChamp}>Prix en {libelleUnite(ingredient.unitePrix)}</label>
          <input
            id={idChamp} className="champ__saisie" inputMode="decimal" autoComplete="off" enterKeyHint="done" value={saisie}
            aria-invalid={invalide ? 'true' : undefined} aria-describedby={invalide ? `${idErreur} ${idAide}` : idAide}
            onChange={(e) => {
              modifie.current = true;
              setSaisie(e.target.value);
              setInvalide(false);
              setErreur(null);
            }}
          />
          {invalide && <p className="message message--erreur" id={idErreur} role="alert">Entre un prix entre 0,01 € et 999,99 €.</p>}
          <p className="champ__aide" id={idAide}>Prix par défaut : {prixUnitaire(ingredient.prix, ingredient.unitePrix)}</p>
        </div>
        <p className="secondaire">Vaut pour tes listes de courses et tes prochains repas.</p>
        {erreur && <p className="message message--erreur" role="alert">{erreur}</p>}
        {!enLigne && <p className="message message--info" role="status">Il faut du réseau pour ça.</p>}
        <div className="actions">
          <button type="submit" className="pilule pilule--action pilule--large" disabled={inactif}>Enregistrer</button>
          {corrige && (
            <button type="button" className="pilule pilule--fond pilule--large" disabled={inactif} onClick={retablir}>
              Revenir au prix par défaut
            </button>
          )}
          <button type="button" className="pilule pilule--large" disabled={enCours} onClick={() => surFini(false)}>Annuler</button>
        </div>
      </form>
    </Feuille>
  );
}
