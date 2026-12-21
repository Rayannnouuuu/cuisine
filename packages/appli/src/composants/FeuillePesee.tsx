import { useEffect, useId, useRef, useState } from 'react';
import { lirePoidsKg, nombre } from '../affichage.ts';
import { appelerCuisine, messageErreurSuivi } from '../api.ts';
import type { ReponsePlan } from '../api.ts';
import { useEnLigne } from './BandeauHorsLigne.tsx';
import { Feuille } from './FeuilleActions.tsx';
import '../styles/progres.css';

interface Proprietes {
  titre: string;
  /** Jour de la pesée ('AAAA-MM-JJ') : aujourd'hui, ou un jour des 7 derniers pour une correction. */
  date: string;
  /** Poids déjà enregistré ce jour-là (correction). */
  poidsInitialKg?: number;
  surPlan: (r: ReponsePlan) => void;
  surFermer: () => void;
}

const INVALIDE = 'Entre un poids entre 30 et 300 kg, avec une décimale au plus (par exemple 72,4).';

/**
 * « Me peser » : un champ en kg, « Enregistrer ». Une pesée le même jour remplace la précédente (le serveur garde la
 * dernière). Exige le réseau ; la réponse du serveur remplace le plan.
 */
export function FeuillePesee({ titre, date, poidsInitialKg, surPlan, surFermer }: Proprietes) {
  const enLigne = useEnLigne();
  const idChamp = useId();
  const [saisie, setSaisie] = useState(poidsInitialKg === undefined ? '' : nombre(poidsInitialKg, 1));
  const [invalide, setInvalide] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const occupe = useRef(false);
  const monte = useRef(true);
  useEffect(() => {
    monte.current = true;
    return () => { monte.current = false; };
  }, []);

  async function enregistrer() {
    if (occupe.current || !enLigne) return;
    const poidsKg = lirePoidsKg(saisie);
    if (poidsKg === null) {
      setInvalide(true);
      return;
    }
    occupe.current = true;
    setEnCours(true);
    setErreur(null);
    try {
      surPlan(await appelerCuisine<ReponsePlan>({ action: 'pesee', date, poidsKg }));
      if (monte.current) surFermer();
    } catch (e) {
      if (monte.current) setErreur(messageErreurSuivi(e) ?? null);
    } finally {
      occupe.current = false;
      if (monte.current) setEnCours(false);
    }
  }

  const idErreur = `${idChamp}-erreur`;
  return (
    <Feuille titre={titre} surFermer={() => { if (!occupe.current) surFermer(); }}>
      <form className="progres__formulaire" aria-busy={enCours} onSubmit={(e) => { e.preventDefault(); void enregistrer(); }}>
        <div className="champ">
          <label className="champ__libelle" htmlFor={idChamp}>Poids (kg)</label>
          <input
            id={idChamp} className="champ__saisie" inputMode="decimal" autoComplete="off" enterKeyHint="done" value={saisie}
            aria-invalid={invalide ? 'true' : undefined} aria-describedby={invalide ? idErreur : undefined}
            onChange={(e) => { setSaisie(e.target.value); setInvalide(false); setErreur(null); }}
          />
          {invalide && <p className="message message--erreur" id={idErreur} role="alert">{INVALIDE}</p>}
        </div>
        <p className="secondaire">Le matin, à jeun, une fois par semaine suffit.</p>
        {erreur && <p className="message message--erreur" role="alert">{erreur}</p>}
        {!enLigne && <p className="message message--info" role="status">Il faut du réseau pour ça</p>}
        <div className="actions">
          <button type="submit" className="pilule pilule--action pilule--large" disabled={enCours || !enLigne}>Enregistrer</button>
          <button type="button" className="pilule pilule--large" disabled={enCours} onClick={surFermer}>Annuler</button>
        </div>
      </form>
    </Feuille>
  );
}
