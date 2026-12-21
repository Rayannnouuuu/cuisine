import type { RythmePerte, VueProgres } from '@cuisine/core';
import { useEffect, useId, useRef, useState } from 'react';
import { kcal, lirePoidsKg, nombre, poidsTexte } from '../affichage.ts';
import { appelerCuisine, ErreurApi, messageErreurSuivi } from '../api.ts';
import type { ReponsePlan } from '../api.ts';
import { useEnLigne } from './BandeauHorsLigne.tsx';
import { Feuille } from './FeuilleActions.tsx';
import '../styles/progres.css';

export const MENTION_MEDICALE = 'Repères généraux, pas un avis médical.';
const RYTHME_PAR_DEFAUT: RythmePerte = 0.5;

/** Poids visé : un nombre à une décimale entre 30 et 300 kg, sous le poids actuel ; sinon la phrase qui dit quoi corriger. */
function verifier(saisie: string, poidsActuelKg: number): string | null {
  const kg = lirePoidsKg(saisie);
  if (kg === null) return 'Entre un poids visé entre 30 et 300 kg, avec une décimale au plus (par exemple 75,5).';
  if (kg >= poidsActuelKg) return `Ton poids visé doit être sous ton poids actuel (≈ ${poidsTexte(poidsActuelKg)}).`;
  return null;
}

/**
 * « Mon objectif » : poids visé et rythme (0,25 / 0,5 / 0,75 kg par semaine, lus dans `progres.optionsRythme`), avec la
 * cible actuelle et la cible proposée avant d'enregistrer. Exige le réseau. Réutilisée par Réglages.
 */
export function FeuilleObjectif({ progres, surPlan, surFermer }: {
  progres: VueProgres; surPlan: (r: ReponsePlan) => void; surFermer: () => void;
}) {
  const enLigne = useEnLigne();
  const idChamp = useId();
  const actuel = progres.objectif;
  const [saisie, setSaisie] = useState(actuel ? nombre(actuel.poidsViseKg, actuel.poidsViseKg % 1 === 0 ? 0 : 1) : '');
  const [rythme, setRythme] = useState<RythmePerte>(() => {
    const voulu = actuel?.rythmeKgSemaine ?? RYTHME_PAR_DEFAUT;
    const choix = progres.optionsRythme.find((o) => o.rythme === voulu && o.autorise) ?? progres.optionsRythme.find((o) => o.autorise);
    return choix?.rythme ?? RYTHME_PAR_DEFAUT;
  });
  const [probleme, setProbleme] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const occupe = useRef(false);
  const monte = useRef(true);
  useEffect(() => {
    monte.current = true;
    return () => { monte.current = false; };
  }, []);

  const propose = progres.optionsRythme.find((o) => o.rythme === rythme);

  async function enregistrer() {
    if (occupe.current || !enLigne) return;
    const refus = verifier(saisie, progres.poidsActuelKg);
    if (refus) {
      setProbleme(refus);
      return;
    }
    occupe.current = true;
    setEnCours(true);
    setErreur(null);
    try {
      surPlan(await appelerCuisine<ReponsePlan>({ action: 'objectif', poidsViseKg: lirePoidsKg(saisie)!, rythmeKgSemaine: rythme }));
      if (monte.current) surFermer();
    } catch (e) {
      const m = messageErreurSuivi(e);
      if (monte.current) {
        setErreur(m === undefined ? null
          : e instanceof ErreurApi && e.code === 'requete_invalide'
            ? "Le serveur n'a pas accepté cet objectif. Vérifie le poids visé et le rythme choisi."
            : m);
      }
    } finally {
      occupe.current = false;
      if (monte.current) setEnCours(false);
    }
  }

  const idErreur = `${idChamp}-erreur`;
  return (
    <Feuille titre="Mon objectif" surFermer={() => { if (!occupe.current) surFermer(); }}>
      <form className="progres__formulaire" aria-busy={enCours} onSubmit={(e) => { e.preventDefault(); void enregistrer(); }}>
        <div className="champ">
          <label className="champ__libelle" htmlFor={idChamp}>Poids visé (kg)</label>
          <input
            id={idChamp} className="champ__saisie" inputMode="decimal" autoComplete="off" enterKeyHint="done" value={saisie}
            aria-invalid={probleme ? 'true' : undefined} aria-describedby={probleme ? idErreur : undefined}
            onChange={(e) => { setSaisie(e.target.value); setProbleme(null); setErreur(null); }}
          />
          {probleme && <p className="message message--erreur" id={idErreur} role="alert">{probleme}</p>}
          <p className="champ__aide">Poids de tendance actuel : ≈ {poidsTexte(progres.poidsActuelKg)}</p>
        </div>
        <fieldset className="progres__rythmes">
          <legend className="champ__libelle">Rythme</legend>
          {progres.optionsRythme.map((o) => (
            <label key={o.rythme} className="progres__rythme">
              <input
                type="radio" name="rythme" checked={rythme === o.rythme} disabled={!o.autorise}
                onChange={() => { setRythme(o.rythme); setErreur(null); }}
              />
              <span>
                {nombre(o.rythme, o.rythme === 0.5 ? 1 : 2)} kg par semaine
                <span className="secondaire"> · {kcal(o.kcal)} par jour</span>
                {o.limiteeParMb && <span className="secondaire"> · limité par ton métabolisme de base</span>}
                {!o.autorise && <span className="secondaire"> · trop rapide pour ton poids</span>}
              </span>
            </label>
          ))}
        </fieldset>
        <p className="progres__cibles">
          <span>Cible actuelle {kcal(progres.cibleKcal)}</span>
          {propose && <span>Cible proposée {kcal(propose.kcal)}</span>}
        </p>
        <p className="secondaire">{MENTION_MEDICALE}</p>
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
