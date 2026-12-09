import { useEffect, useId, useRef, useState } from 'react';
import { ErreurApi } from '../api.ts';
import { exporterDonnees, partagerExport, supprimerToutesMesDonnees } from '../donnees.ts';
import { dateLocale } from '../horloge.ts';
import { useEnLigne } from './BandeauHorsLigne.tsx';
import { Feuille } from './FeuilleActions.tsx';
import '../styles/donnees.css';

/** Le mot à taper, tel quel, pour confirmer la suppression. */
export const MOT_DE_CONFIRMATION = 'SUPPRIMER';

type Message = { type: 'ok' | 'erreur'; texte: string } | null;

const estHorsLigne = (e: unknown): boolean => e instanceof ErreurApi && e.code === 'hors_ligne';

/** Second écran de la suppression : taper SUPPRIMER, puis supprimer pour de bon. */
function FeuilleSuppression({ enLigne, surFermer }: { enLigne: boolean; surFermer: () => void }) {
  const [saisie, setSaisie] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const occupe = useRef(false);
  const monte = useRef(true);
  const idChamp = useId();
  useEffect(() => {
    monte.current = true;
    return () => { monte.current = false; };
  }, []);

  async function supprimer() {
    if (occupe.current) return;
    occupe.current = true;
    setEnCours(true);
    setErreur(null);
    try {
      await supprimerToutesMesDonnees(); // SIGNED_OUT : l'appli revient à la connexion
    } catch (e) {
      if (monte.current) {
        setErreur(estHorsLigne(e)
          ? "Pas de réseau : rien n'a été supprimé. Réessaie dès que la connexion revient."
          : "La suppression n'a pas abouti. Rien n'a été effacé sur ce téléphone : réessaie dans un instant.");
      }
    } finally {
      occupe.current = false;
      if (monte.current) setEnCours(false);
    }
  }

  return (
    <Feuille titre="Supprimer pour de bon ?" surFermer={() => { if (!occupe.current) surFermer(); }}>
      <p>Ton compte sera supprimé. Si les inscriptions sont fermées, il faudra les rouvrir dans Supabase pour en recréer un.</p>
      <div className="champ">
        <label className="champ__libelle" htmlFor={idChamp}>Pour confirmer, tape {MOT_DE_CONFIRMATION}</label>
        <input
          id={idChamp} className="champ__saisie" value={saisie} onChange={(e) => setSaisie(e.target.value)}
          autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="done"
        />
      </div>
      {erreur && <p className="message message--erreur" role="alert">{erreur}</p>}
      {!enLigne && <p className="champ__aide">Il faut du réseau pour ça.</p>}
      <div className="actions">
        <button
          type="button" className="pilule pilule--action pilule--large"
          disabled={saisie !== MOT_DE_CONFIRMATION || enCours || !enLigne} onClick={() => void supprimer()}>
          Supprimer définitivement
        </button>
        <button type="button" className="pilule pilule--large" disabled={enCours} onClick={surFermer}>Annuler</button>
      </div>
    </Feuille>
  );
}

/**
 * Réglages › Mes données : exporter toutes ses données (fichier JSON proposé par la feuille de partage), ou tout
 * supprimer après une double confirmation (un premier écran, puis un second où il faut taper SUPPRIMER).
 * Les deux exigent le réseau.
 */
export function SectionDonnees() {
  const enLigne = useEnLigne();
  const [exportEnCours, setExportEnCours] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [etape, setEtape] = useState<'aucune' | 'avertissement' | 'confirmation'>('aucune');
  const occupe = useRef(false);
  const monte = useRef(true);
  const idTitre = useId();
  useEffect(() => {
    monte.current = true;
    return () => { monte.current = false; };
  }, []);

  async function exporter() {
    if (occupe.current) return;
    occupe.current = true;
    setExportEnCours(true);
    setMessage(null);
    try {
      const aujourdhui = dateLocale(new Date());
      const fichier = await exporterDonnees();
      const mode = await partagerExport(fichier, aujourdhui);
      if (monte.current && mode === 'telechargement') {
        setMessage({ type: 'ok', texte: `Export prêt : cuisine-donnees-${aujourdhui}.json.` });
      }
    } catch (e) {
      if (monte.current) {
        setMessage({
          type: 'erreur',
          texte: estHorsLigne(e)
            ? 'Pas de réseau : réessaie dès que la connexion revient.'
            : "L'export n'a pas abouti. Réessaie dans un instant.",
        });
      }
    } finally {
      occupe.current = false;
      if (monte.current) setExportEnCours(false);
    }
  }

  return (
    <section className="module formulaire donnees" aria-labelledby={idTitre}>
      <h2 className="module__titre" id={idTitre}>Mes données</h2>
      <p className="secondaire">
        Ton profil, tes plans, tes listes de courses, tes avis et tes prix corrigés. Tu peux les récupérer dans un
        fichier, ou tout effacer.
      </p>
      <div className="actions">
        <button
          type="button" className="pilule pilule--fond pilule--large" disabled={exportEnCours || !enLigne}
          onClick={() => void exporter()}>
          Exporter mes données
        </button>
        <button
          type="button" className="pilule pilule--fond pilule--large" disabled={exportEnCours || !enLigne}
          onClick={() => { setMessage(null); setEtape('avertissement'); }}>
          Tout supprimer
        </button>
      </div>
      {!enLigne && <p className="champ__aide">Il faut du réseau pour ça.</p>}
      {message && (
        <p className={message.type === 'ok' ? 'message message--info' : 'message message--erreur'} role={message.type === 'ok' ? 'status' : 'alert'}>
          {message.texte}
        </p>
      )}

      {etape === 'avertissement' && (
        <Feuille titre="Tout supprimer ?" surFermer={() => setEtape('aucune')}>
          <p>
            Ton profil, tes plans, tes listes de courses, tes avis et tes prix corrigés seront effacés du serveur et de
            ce téléphone. Rien ne pourra être récupéré.
          </p>
          <p className="secondaire">Pour les garder, exporte d'abord tes données.</p>
          <div className="actions">
            <button type="button" className="pilule pilule--action pilule--large" onClick={() => setEtape('confirmation')}>
              Continuer
            </button>
            <button type="button" className="pilule pilule--large" onClick={() => setEtape('aucune')}>Annuler</button>
          </div>
        </Feuille>
      )}
      {etape === 'confirmation' && <FeuilleSuppression enLigne={enLigne} surFermer={() => setEtape('aucune')} />}
    </section>
  );
}
