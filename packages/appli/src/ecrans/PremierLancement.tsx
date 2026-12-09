import { useEffect, useRef, useState } from 'react';
import { appelerCuisine, ErreurApi } from '../api.ts';
import type { ReponsePlan } from '../api.ts';
import { EnTete } from '../composants/EnTete.tsx';
import {
  SectionBudgets, SectionGouts, SectionHeures, SectionMateriel, SectionProfil, SectionTemps,
} from '../composants/SectionsReglages.tsx';
import {
  classerErreurs, premiereEtapeEnErreur, SAISIE_DEFAUT, sansErreurs, sansGouts, versFormulaire, versSaisie,
} from '../reglages.ts';
import type { Erreurs, Formulaire } from '../reglages.ts';
import { Installation } from './Installation.tsx';

type Pas = 'avertissement' | 'profil' | 'budgets' | 'gouts' | 'temps' | 'materiel' | 'heures' | 'installation';
const PAS: readonly Pas[] = ['avertissement', 'profil', 'budgets', 'gouts', 'temps', 'materiel', 'heures', 'installation'];

const TITRES: Record<Pas, { titre: string; chapeau?: string }> = {
  avertissement: { titre: 'Bienvenue' },
  profil: { titre: 'Ton profil', chapeau: 'Ces chiffres servent à calculer tes calories. Tu pourras tout modifier dans Réglages.' },
  budgets: { titre: 'Tes budgets', chapeau: 'Le prix maximal visé pour chaque repas.' },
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

  async function envoyer() {
    if (occupe.current) return;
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
        const { parCle, autres: reste } = classerErreurs(e.details);
        setErreurs(parCle);
        setAutres(reste);
        const etape = premiereEtapeEnErreur(parCle);
        if (etape) aller(etape);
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
          <button type="button" className="pilule pilule--action pilule--large" onClick={() => aller(PAS[index + 1] ?? 'installation')}>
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
