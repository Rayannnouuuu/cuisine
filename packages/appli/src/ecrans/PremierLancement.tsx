import { optionsRythme } from '@cuisine/core';
import type { RythmePerte } from '@cuisine/core';
import { useEffect, useRef, useState } from 'react';
import { appelerCuisine, ErreurApi } from '../api.ts';
import type { ReponsePlan } from '../api.ts';
import { kcal, lirePoidsKg, nombre } from '../affichage.ts';
import { EnTete } from '../composants/EnTete.tsx';
import { MENTION_MEDICALE } from '../composants/FeuilleObjectif.tsx';
import {
  SectionBudgets, SectionGouts, SectionHeures, SectionMateriel, SectionProfil, SectionTemps,
} from '../composants/SectionsReglages.tsx';
import {
  aDesErreurs, classerErreurs, erreursDesEtapes, MESSAGE_GENERIQUE, premiereEtapeEnErreur, SAISIE_DEFAUT, sansErreurs,
  sansGouts, verifierFormulaire, versFormulaire, versSaisie,
} from '../reglages.ts';
import type { Erreurs, Etape, Formulaire } from '../reglages.ts';
import { Installation } from './Installation.tsx';

type Pas = 'avertissement' | 'profil' | 'objectif' | 'budgets' | 'gouts' | 'temps' | 'materiel' | 'heures' | 'installation';
const PAS_BASE: readonly Pas[] = ['avertissement', 'profil', 'budgets', 'gouts', 'temps', 'materiel', 'heures', 'installation'];
/** Sections du formulaire que le premier lancement montre ; les autres (répartition, restes…) gardent leurs défauts. */
const ETAPES_MONTREES: readonly Etape[] = ['profil', 'budgets', 'gouts', 'temps', 'materiel', 'heures'];
const estEtapeMontree = (p: Pas): p is Pas & Etape => (ETAPES_MONTREES as readonly string[]).includes(p);

/** « Ton objectif » ne vient qu'avec l'objectif de perdre du poids, juste après le profil. */
const pasDe = (perte: boolean): readonly Pas[] => (perte ? [PAS_BASE[0]!, PAS_BASE[1]!, 'objectif', ...PAS_BASE.slice(2)] : PAS_BASE);

const TITRES: Record<Pas, { titre: string; chapeau?: string }> = {
  objectif: { titre: 'Ton objectif', chapeau: 'Facultatif : un poids visé et un rythme, pour que l\'appli suive ta progression.' },
  avertissement: { titre: 'Bienvenue' },
  profil: { titre: 'Ton profil', chapeau: 'Ces chiffres servent à calculer tes calories. Tu pourras tout modifier dans Réglages.' },
  budgets: { titre: 'Ton budget', chapeau: 'Ce que tu comptes dépenser en courses chaque semaine. Les repas sont choisis pour tenir dedans.' },
  gouts: { titre: 'Tes goûts', chapeau: 'Facultatif : tu peux passer cette étape et y revenir plus tard.' },
  temps: { titre: 'Ton temps', chapeau: 'Le temps de préparation et de cuisson maximal pour un repas.' },
  materiel: { titre: 'Ta cuisine', chapeau: 'Coche ce que tu as sous la main, et les jours où tu emportes ton déjeuner.' },
  heures: { titre: 'Tes heures', chapeau: 'Pour la notification du matin et pour savoir à quelle heure tu manges.' },
  installation: { titre: "Sur l'écran d'accueil", chapeau: 'Pour recevoir ton plan chaque matin.' },
};

/**
 * Premier lancement guidé : avertissement, puis une étape par sujet, toutes préremplies avec les valeurs par défaut
 * (une étape se valide en un tapotement), et le pas à pas d'installation. « C'est parti » envoie une seule action
 * `reglages`. Un 400 `reglages_invalides` ramène à la première étape concernée, avec les raisons sous les champs.
 * `surTermine` reçoit la réponse de l'action ; App affiche alors l'écran du jour.
 */
export function PremierLancement({ surTermine }: { surTermine: (r: ReponsePlan) => void }) {
  const [pas, setPas] = useState<Pas>('avertissement');
  const [f, setF] = useState<Formulaire>(() => versFormulaire(SAISIE_DEFAUT));
  const [erreurs, setErreurs] = useState<Erreurs>({});
  const [autres, setAutres] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const occupe = useRef(false);

  const [poidsVise, setPoidsVise] = useState('');
  const [rythme, setRythme] = useState<RythmePerte>(0.5);
  const [problemeObjectif, setProblemeObjectif] = useState<string | null>(null);
  const PAS = pasDe(f.objectif === 'perte');
  const index = PAS.indexOf(pas);
  const maj = (partiel: Partial<Formulaire>): void => {
    setF((avant) => ({ ...avant, ...partiel }));
    setErreurs((avant) => sansErreurs(avant, partiel));
  };
  const principal = useRef<HTMLElement>(null);
  const premierRendu = useRef(true);
  // Nouvelle étape : le focus va au titre (h1 focalisable par programme), pour les lecteurs d'écran et le clavier.
  useEffect(() => {
    if (premierRendu.current) {
      premierRendu.current = false;
      return;
    }
    const titre = principal.current?.querySelector('h1');
    titre?.setAttribute('tabindex', '-1');
    titre?.focus();
  }, [pas]);
  const aller = (p: Pas): void => { setPas(p); document.documentElement.scrollTop = 0; };

  /** « Continuer » : les contrôles de l'écran sur l'étape affichée (le budget de la semaine) gardent sur l'étape. */
  function continuer() {
    if (pas === 'objectif' && poidsVise.trim() !== '') {
      const refus = verifierObjectif();
      if (refus) {
        setProblemeObjectif(refus);
        return;
      }
    }
    if (estEtapeMontree(pas)) {
      const locales = erreursDesEtapes(verifierFormulaire(f), [pas]);
      if (aDesErreurs(locales)) {
        setErreurs((avant) => ({ ...avant, ...locales }));
        return;
      }
    }
    aller(PAS[index + 1] ?? 'installation');
  }

  /** Poids visé : entre 30 et 300 kg, une décimale, sous le poids saisi ; null s'il est bon. */
  function verifierObjectif(): string | null {
    const kg = lirePoidsKg(poidsVise);
    const poids = Number(f.poidsKg.replace(',', '.'));
    if (kg === null) return 'Entre un poids visé entre 30 et 300 kg, avec une décimale au plus (par exemple 75,5).';
    if (Number.isFinite(poids) && kg >= poids) return 'Ton poids visé doit être sous ton poids actuel.';
    return null;
  }

  async function envoyer() {
    if (occupe.current) return;
    const locales = erreursDesEtapes(verifierFormulaire(f), ETAPES_MONTREES);
    const etapeLocale = premiereEtapeEnErreur(locales);
    if (etapeLocale) {
      setErreurs(locales);
      setAutres([]);
      setMessage(null);
      aller(etapeLocale as Pas);
      return;
    }
    occupe.current = true;
    setEnCours(true);
    setMessage(null);
    setErreurs({});
    setAutres([]);
    try {
      let plan = await appelerCuisine<ReponsePlan>({ action: 'reglages', ...versSaisie(f) });
      const vise = f.objectif === 'perte' && poidsVise.trim() !== '' ? lirePoidsKg(poidsVise) : null;
      if (vise !== null) {
        // L'objectif est un plus : s'il échoue, le plan des réglages s'affiche quand même (il se fixe ensuite dans Progrès).
        try {
          plan = await appelerCuisine<ReponsePlan>({ action: 'objectif', poidsViseKg: vise, rythmeKgSemaine: rythme });
        } catch {
          // gardé : le plan déjà reçu
        }
      }
      surTermine(plan);
    } catch (e) {
      if (e instanceof ErreurApi && e.code === 'reglages_invalides') {
        const classees = classerErreurs(e.details);
        // Une raison sur un réglage que le premier lancement ne montre pas ne peut pas se corriger ici : message général.
        const parCle = erreursDesEtapes(classees.parCle, ETAPES_MONTREES);
        const cachees = Object.keys(parCle).length < Object.keys(classees.parCle).length;
        const reste = cachees && !classees.autres.includes(MESSAGE_GENERIQUE) ? [...classees.autres, MESSAGE_GENERIQUE] : classees.autres;
        setErreurs(parCle);
        setAutres(reste);
        const etape = premiereEtapeEnErreur(parCle);
        if (etape) aller(etape as Pas);
        else if (reste.length === 0) setMessage('Certaines valeurs ne sont pas valides. Vérifie les étapes.');
      } else if (e instanceof ErreurApi && e.code === 'hors_ligne') {
        setMessage('Pas de réseau : réessaie dès que la connexion revient.');
      } else if (!(e instanceof ErreurApi && e.statut === 401)) {
        setMessage("Le serveur n'a pas pu enregistrer tes réglages. Réessaie dans un instant.");
      }
    } finally {
      occupe.current = false;
      setEnCours(false);
    }
  }

  const { titre, chapeau } = TITRES[pas];
  const proprietes = { f, maj, erreurs };
  // Rythmes et cibles calculés sur le profil saisi (le profil a été contrôlé à l'étape précédente).
  const optionsDuProfil = pas === 'objectif' ? optionsRythme(versSaisie(f).profil) : [];
  const dernier = pas === 'installation';

  return (
    <main ref={principal} className="ecran">
      <EnTete titre={titre} dessus={pas === 'avertissement' ? 'Premier lancement' : `Étape ${index} sur ${PAS.length - 1}`} />
      {chapeau && <p className="chapeau">{chapeau}</p>}

      <section className="module formulaire" aria-busy={enCours}>
        {autres.length > 0 && (
          <div className="message message--erreur" role="alert">
            <ul>{autres.map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
        )}
        {pas === 'avertissement' && (
          <>
            <p>
              Cuisine n'est pas un dispositif médical. Les repères nutritionnels proposés sont des valeurs courantes,
              réglables, et ne sont pas des prescriptions.
            </p>
            <p>
              En cas de pathologie, de grossesse ou de trouble du comportement alimentaire, consulte un professionnel de
              santé : son avis prime sur celui de l'appli.
            </p>
          </>
        )}
        {pas === 'profil' && <SectionProfil {...proprietes} />}
        {pas === 'objectif' && (
          <div className="formulaire">
            <div className="champ">
              <label className="champ__libelle" htmlFor="pl-vise">Poids visé (kg)</label>
              <input id="pl-vise" className="champ__saisie" inputMode="decimal" autoComplete="off" value={poidsVise}
                aria-invalid={problemeObjectif ? 'true' : undefined}
                onChange={(e) => { setPoidsVise(e.target.value); setProblemeObjectif(null); }} />
              {problemeObjectif && <p className="message message--erreur" role="alert">{problemeObjectif}</p>}
            </div>
            <fieldset className="progres__rythmes">
              <legend className="champ__libelle">Rythme</legend>
              {optionsDuProfil.map((o) => (
                <label key={o.rythme} className="progres__rythme">
                  <input type="radio" name="rythme-objectif" checked={rythme === o.rythme} disabled={!o.autorise}
                    onChange={() => setRythme(o.rythme)} />
                  <span>
                    {nombre(o.rythme, o.rythme === 0.5 ? 1 : 2)} kg par semaine
                    <span className="secondaire"> · {kcal(o.kcal)} par jour</span>
                    {o.limiteeParMb && <span className="secondaire"> · limité par ton métabolisme de base</span>}
                  </span>
                </label>
              ))}
            </fieldset>
            <p className="secondaire">{MENTION_MEDICALE}</p>
          </div>
        )}
        {pas === 'budgets' && <SectionBudgets {...proprietes} />}
        {pas === 'gouts' && <SectionGouts {...proprietes} />}
        {pas === 'temps' && <SectionTemps {...proprietes} />}
        {pas === 'materiel' && <SectionMateriel {...proprietes} />}
        {pas === 'heures' && <SectionHeures {...proprietes} />}
        {pas === 'installation' && <Installation />}
        {message && <p className="message message--erreur" role="alert">{message}</p>}
      </section>

      <div className="actions">
        {pas === 'avertissement' && (
          <button type="button" className="pilule pilule--action pilule--large" onClick={() => aller('profil')}>J'ai compris</button>
        )}
        {pas !== 'avertissement' && !dernier && (
          <button type="button" className="pilule pilule--action pilule--large" onClick={continuer}>
            Continuer
          </button>
        )}
        {pas === 'objectif' && (
          <button type="button" className="pilule pilule--fond pilule--large" onClick={() => { setPoidsVise(''); setProblemeObjectif(null); aller(PAS[index + 1] ?? 'budgets'); }}>
            Plus tard
          </button>
        )}
        {pas === 'gouts' && (
          <button
            type="button" className="pilule pilule--fond pilule--large"
            onClick={() => { setF(sansGouts); aller('temps'); }}
          >
            Passer
          </button>
        )}
        {dernier && (
          <button type="button" className="pilule pilule--action pilule--large" disabled={enCours} onClick={() => void envoyer()}>
            C'est parti
          </button>
        )}
        {pas !== 'avertissement' && (
          <button type="button" className="pilule pilule--fond pilule--large" disabled={enCours} onClick={() => aller(PAS[index - 1] ?? 'avertissement')}>
            Retour
          </button>
        )}
      </div>
    </main>
  );
}
