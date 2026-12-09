import { useRef, useState } from 'react';
import { estInstallee, activerNotifications } from '../notifications.ts';
import type { ResultatNotifications } from '../notifications.ts';

/** Icônes du pas à pas : mêmes règles que Icones.tsx (trait de 1,8, extrémités arrondies, décoratives). */
function Dessin({ children }: { children: React.ReactNode }) {
  return (
    <svg
      width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
    >
      {children}
    </svg>
  );
}

/** Bouton « Partager » de Safari : un carré ouvert avec une flèche qui monte. */
const IconePartager = () => (
  <Dessin><path d="M12 15V4" /><path d="M8.5 7.5L12 4l3.5 3.5" /><path d="M7 10.5H6a1.5 1.5 0 0 0-1.5 1.5v6.5A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5V12A1.5 1.5 0 0 0 18 10.5h-1" /></Dessin>
);

/** « Sur l'écran d'accueil » : un carré arrondi avec un plus. */
const IconeEcranAccueil = () => (
  <Dessin><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M12 8.5v7M8.5 12h7" /></Dessin>
);

/** « Ajouter » : la confirmation en haut à droite. */
const IconeAjouter = () => (
  <Dessin><path d="M5 12.5l4.5 4.5L19 7.5" /></Dessin>
);

const MESSAGES: Record<Exclude<ResultatNotifications, 'active'>, string> = {
  ignore: 'Demande fermée : réessaie quand tu veux.',
  refuse: "Les notifications sont refusées. Pour les autoriser : Réglages de l'iPhone, Notifications, Cuisine.",
  non_installee: "Ajoute d'abord l'appli à l'écran d'accueil, puis ouvre-la depuis son icône.",
  non_production: "Les notifications ne s'activent que depuis l'adresse officielle de l'appli, pas depuis un aperçu.",
  non_supporte: "Cet appareil ne gère pas les notifications de l'appli. Il faut iOS 16.4 ou plus, avec l'appli installée.",
};

/**
 * Installation et notifications. Tant que l'appli n'est pas sur l'écran d'accueil, le pas à pas iOS s'affiche et le
 * bouton reste désactivé : iOS n'autorise les notifications qu'à l'appli installée.
 */
export function Installation() {
  const installee = estInstallee();
  const [resultat, setResultat] = useState<ResultatNotifications | 'echec' | null>(null);
  const [enCours, setEnCours] = useState(false);
  const occupe = useRef(false);

  async function activer() {
    if (occupe.current) return;
    occupe.current = true;
    setEnCours(true);
    try {
      setResultat(await activerNotifications());
    } catch {
      setResultat('echec');
    } finally {
      occupe.current = false;
      setEnCours(false);
    }
  }

  return (
    <div className="formulaire">
      {!installee && (
        <section aria-labelledby="installation-titre" className="groupe">
          <h3 id="installation-titre" className="champ__libelle">Ajoute l'appli à ton écran d'accueil</h3>
          <ol className="pas-a-pas">
            <li><IconePartager /><span>Dans Safari, touche le bouton <strong>Partager</strong>, en bas de l'écran.</span></li>
            <li><IconeEcranAccueil /><span>Fais défiler, puis touche <strong>Sur l'écran d'accueil</strong>.</span></li>
            <li><IconeAjouter /><span>Touche <strong>Ajouter</strong>, puis ouvre Cuisine depuis son icône.</span></li>
          </ol>
        </section>
      )}
      <button
        type="button" className="pilule pilule--large" disabled={!installee || enCours} aria-busy={enCours}
        onClick={() => void activer()}
      >
        Activer les notifications
      </button>
      {!installee && <p className="champ__aide">Les notifications se règlent depuis l'appli installée.</p>}
      {resultat === 'active' && (
        <p className="message message--info" role="status">Notifications activées. Tu recevras ton plan chaque matin.</p>
      )}
      {resultat === 'echec' && (
        <p className="message message--erreur" role="alert">L'activation a échoué. Vérifie ta connexion et réessaie.</p>
      )}
      {resultat !== null && resultat !== 'active' && resultat !== 'echec' && (
        <p className="message message--erreur" role="alert">{MESSAGES[resultat]}</p>
      )}
    </div>
  );
}
