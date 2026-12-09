import { useEffect, useRef, useState } from 'react';
import { appelerCuisine, ErreurApi } from '../api.ts';
import type { ReponsePlan } from '../api.ts';
import { EnTete } from '../composants/EnTete.tsx';
import {
  SectionBudgets, SectionGouts, SectionHeures, SectionMateriel, SectionProfil, SectionTemps,
} from '../composants/SectionsReglages.tsx';
import {
  aDesErreurs, classerErreurs, erreursDesEtapes, MESSAGE_GENERIQUE, premiereEtapeEnErreur, SAISIE_DEFAUT, sansErreurs,
  sansGouts, verifierFormulaire, versFormulaire, versSaisie,
} from '../reglages.ts';
import type { Erreurs, Etape, Formulaire } from '../reglages.ts';
import { Installation } from './Installation.tsx';

type Pas = 'avertissement' | 'profil' | 'budgets' | 'gouts' | 'temps' | 'materiel' | 'heures' | 'installation';
const PAS: readonly Pas[] = ['avertissement', 'profil', 'budgets', 'gouts', 'temps', 'materiel', 'heures', 'installation'];
/** Sections du formulaire que le premier lancement montre ; les autres (répartition, restes…) gardent leurs défauts. */
const ETAPES_MONTREES: readonly Etape[] = ['profil', 'budgets', 'gouts', 'temps', 'materiel', 'heures'];
const estEtapeMontree = (p: Pas): p is Pas & Etape => (ETAPES_MONTREES as readonly string[]).includes(p);

const TITRES: Record<Pas, { titre: string; chapeau?: string }> = {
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
    if (estEtapeMontree(pas)) {
      const locales = erreursDesEtapes(verifierFormulaire(f), [pas]);
      if (aDesErreurs(locales)) {
        setErreurs((avant) => ({ ...avant, ...locales }));
        return;
      }
    }
    aller(PAS[index + 1] ?? 'installation');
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
      const plan = await appelerCuisine<ReponsePlan>({ action: 'reglages', ...versSaisie(f) });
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
