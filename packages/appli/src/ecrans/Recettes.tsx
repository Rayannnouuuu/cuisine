import { CRENEAUX } from '@cuisine/core';
import type { Creneau, Recette, RepasPlanifie } from '@cuisine/core';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NOMS_CRENEAUX, avertissement, euros, kcal, majuscule } from '../affichage.ts';
import { ErreurApi } from '../api.ts';
import type { ReponsePlan } from '../api.ts';
import {
  etiquettesDe, filtrerRecettes, FILTRES_VIDES, libelleEtiquette, repasDeBibliotheque, tempsTotal,
} from '../bibliotheque.ts';
import type { FiltresRecettes, VueRecettes } from '../bibliotheque.ts';
import { useEnLigne } from '../composants/BandeauHorsLigne.tsx';
import { EnTete } from '../composants/EnTete.tsx';
import { usePrixCorriges } from '../composants/FeuillePrix.tsx';
import { Feuille } from '../composants/FeuilleActions.tsx';
import { IconeFavori } from '../composants/Icones.tsx';
import { Pastilles } from '../composants/Pastilles.tsx';
import { appliquerRetour, chargerEtatRecettes, envoyerRetourRecette, ETAT_RECETTES_VIDE } from '../etatRecettes.ts';
import type { EtatRecettes, RetourRecette } from '../etatRecettes.ts';
import { dateLocale } from '../horloge.ts';
import { chargerReference } from '../reference.ts';
import type { ReferenceChargee } from '../reference.ts';
import { FicheRecette } from './FicheRecette.tsx';
import '../styles/recettes.css';

const VUES: readonly { id: VueRecettes; libelle: string }[] = [
  { id: 'toutes', libelle: 'Toutes' }, { id: 'favoris', libelle: 'Favoris' }, { id: 'exclues', libelle: 'Exclues' },
];
const TEMPS_MAX = [10, 20, 30] as const;
const RESEAU = 'Il faut du réseau pour ça.';

const nomsCreneaux = (cs: readonly Creneau[]): string => majuscule(cs.map((c) => NOMS_CRENEAUX[c]).join(', '));
const nombreFiltres = (f: FiltresRecettes): number => [f.creneau, f.tempsMax, f.etiquette].filter((x) => x !== null).length;

function texteErreur(e: unknown): string | undefined {
  if (e instanceof ErreurApi && e.statut === 401) return undefined; // l'appli revient seule à la connexion
  if (e instanceof ErreurApi && e.code === 'hors_ligne') return RESEAU;
  return 'Le serveur ne répond pas comme prévu. Réessaie dans un instant.';
}

/**
 * `avertissements` et `achats` : réponse du serveur à une exclusion (le plan est recalculé ; un repas d'un jour où les
 * courses sont faites peut demander des achats en plus, `achats` porte déjà les noms des ingrédients).
 */
interface Message { info?: string; erreur?: string; avertissements?: string[]; achats?: string[] }

function Messages({ m, horsLigne }: { m: Message; horsLigne: boolean }) {
  const avertissements = m.avertissements ?? [];
  const achats = m.achats ?? [];
  if (!m.info && !m.erreur && !horsLigne && avertissements.length === 0 && achats.length === 0) return null;
  return (
    <div className="messages">
      {horsLigne && <p className="message message--info" role="status">{RESEAU}</p>}
      {m.erreur && <p className="message message--erreur" role="alert">{m.erreur}</p>}
      {m.info && <p className="message message--info" role="status">{m.info}</p>}
      {(avertissements.length > 0 || achats.length > 0) && (
        <div className="message message--info">
          {avertissements.map((a) => <p key={a}>{avertissement(a)}</p>)}
          {achats.length > 0 && <p>À acheter en plus : {achats.join(', ')}.</p>}
        </div>
      )}
    </div>
  );
}

const humaniser = (id: string): string => majuscule(id.replaceAll('_', ' '));

interface ProprietesCarte {
  recette: Recette;
  repas: RepasPlanifie | null;
  favori: boolean;
  /** Vue « Exclues » : la carte porte « Ne plus exclure ». */
  exclue: boolean;
  inactif: boolean;
  surOuvrir: () => void;
  surNePlusExclure: () => void;
}

/**
 * Une recette de la liste, sur la couleur de son premier type de repas. Le nom est le bouton qui ouvre la fiche ;
 * sa zone de toucher couvre toute la carte (sauf « Ne plus exclure », posé au-dessus).
 */
function Carte({ recette: r, repas, favori, exclue, inactif, surOuvrir, surNePlusExclure }: ProprietesCarte) {
  const id = `recette-${r.id}`;
  const chiffres = [repas && kcal(repas.nutriments.kcal), repas && euros(repas.coutEur), `${tempsTotal(r)} min`].filter(Boolean);
  return (
    <li>
      <article className={`module recette couleur-${r.creneaux[0] ?? 'diner'}`} aria-labelledby={id}>
        <span className="module__creneau">{nomsCreneaux(r.creneaux)}</span>
        <h2 className="module__titre recette__titre" id={id}>
          <button type="button" id={`${id}-ouvrir`} className="module__nom recette__ouvrir" onClick={surOuvrir}>{r.nom}</button>
        </h2>
        {favori && (
          <div className="puces"><span className="puce"><IconeFavori plein taille={12} />Favori</span></div>
        )}
        <div className="module__bloc">
          <span className="module__chiffres">{chiffres.join(' · ')}</span>
          {repas && <Pastilles score={repas.satiete} />}
        </div>
        {exclue && (
          <button
            type="button" className="pilule recette__action" disabled={inactif} aria-label={`Ne plus exclure ${r.nom}`}
            onClick={surNePlusExclure}
          >
            Ne plus exclure
          </button>
        )}
      </article>
    </li>
  );
}

function Filtres(
  { f, maj, etiquettes }: { f: FiltresRecettes; maj: (p: Partial<FiltresRecettes>) => void; etiquettes: string[] },
) {
  const base = useId();
  return (
    <div className="recettes__filtres" id={`${base}-filtres`}>
      <div className="champ">
        <label className="champ__libelle" htmlFor={`${base}-creneau`}>Type de repas</label>
        <select
          id={`${base}-creneau`} className="champ__saisie" value={f.creneau ?? ''}
          onChange={(e) => maj({ creneau: e.target.value === '' ? null : (e.target.value as Creneau) })}
        >
          <option value="">Tous</option>
          {CRENEAUX.map((c) => <option key={c} value={c}>{majuscule(NOMS_CRENEAUX[c])}</option>)}
        </select>
      </div>
      <div className="champ">
        <label className="champ__libelle" htmlFor={`${base}-temps`}>Temps total</label>
        <select
          id={`${base}-temps`} className="champ__saisie" value={f.tempsMax ?? ''}
          onChange={(e) => maj({ tempsMax: e.target.value === '' ? null : Number(e.target.value) })}
        >
          <option value="">Peu importe</option>
          {TEMPS_MAX.map((t) => <option key={t} value={t}>{t} min au plus</option>)}
        </select>
      </div>
      <div className="champ">
        <label className="champ__libelle" htmlFor={`${base}-etiquette`}>Étiquette</label>
        <select
          id={`${base}-etiquette`} className="champ__saisie" value={f.etiquette ?? ''}
          onChange={(e) => maj({ etiquette: e.target.value === '' ? null : e.target.value })}
        >
          <option value="">Toutes</option>
          {etiquettes.map((t) => <option key={t} value={t}>{libelleEtiquette(t)}</option>)}
        </select>
      </div>
      {nombreFiltres(f) > 0 && (
        <button
          type="button" className="pilule pilule--fond recettes__effacer"
          onClick={() => maj({ creneau: null, tempsMax: null, etiquette: null })}
        >
          Effacer les filtres
        </button>
      )}
    </div>
  );
}

/**
 * Onglet « Recettes » (§4.8) : toutes les recettes de la référence, consultables hors ligne, avec recherche par nom,
 * filtres (type de repas, temps total, étiquette) et vues « Favoris » et « Exclues ». Une recette s'ouvre dans la
 * fiche, à la portion de base, avec « Ajouter aux favoris » et « Exclure » (après confirmation). Une recette exclue
 * reste visible dans « Exclues » et peut revenir (« Ne plus exclure »). Ces actions exigent le réseau ; le plan
 * renvoyé par le serveur (recalculé après une exclusion) remonte par `surPlan`.
 */
export function Recettes({ surPlan }: { surPlan: (r: ReponsePlan) => void }) {
  const enLigne = useEnLigne();
  const { prix } = usePrixCorriges();
  const base = useId();
  const [reference, setReference] = useState<ReferenceChargee | null>(null);
  const [echec, setEchec] = useState(false);
  const [etat, setEtat] = useState<EtatRecettes>(ETAT_RECETTES_VIDE);
  const [filtres, setFiltres] = useState<FiltresRecettes>(FILTRES_VIDES);
  const [filtresOuverts, setFiltresOuverts] = useState(false);
  const [ouverte, setOuverte] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState<Message>({});
  const enCours = useRef(false); // drapeau synchrone : un double tapotement ne part jamais deux fois
  const monte = useRef(true);
  /** Retours envoyés depuis l'ouverture : rejoués sur l'état lu, s'il arrive après eux. */
  const locaux = useRef<[string, RetourRecette][]>([]);
  /** Position de la liste à l'ouverture d'une fiche, et recette ouverte : retrouvées à la fermeture. */
  const defilement = useRef(0);
  const derniere = useRef<string | null>(null);

  useEffect(() => {
    monte.current = true;
    chargerReference().then((r) => { if (monte.current) setReference(r); }, () => { if (monte.current) setEchec(true); });
    void chargerEtatRecettes().then((lu) => {
      if (monte.current) setEtat(locaux.current.reduce((e, [id, type]) => appliquerRetour(e, id, type), lu));
    });
    return () => { monte.current = false; };
  }, []);

  // Une fiche s'ouvre en haut de page ; à la fermeture, la liste retrouve sa position et le focus son bouton.
  useLayoutEffect(() => {
    const racine = document.documentElement;
    if (ouverte !== null) {
      racine.scrollTop = 0;
      return;
    }
    racine.scrollTop = defilement.current;
    if (derniere.current) document.getElementById(`recette-${derniere.current}-ouvrir`)?.focus({ preventScroll: true });
  }, [ouverte]);

  const repasParId = useMemo(() => {
    const m = new Map<string, RepasPlanifie | null>();
    if (!reference) return m;
    const date = dateLocale(new Date());
    for (const r of reference.recettes.values()) {
      try {
        m.set(r.id, repasDeBibliotheque(r, reference.ingredients, date, prix));
      } catch {
        m.set(r.id, null); // ingrédient absent de la référence : la recette s'affiche sans chiffres
      }
    }
    return m;
  }, [reference, prix]);
  const toutes = useMemo(() => (reference ? [...reference.recettes.values()] : []), [reference]);
  const etiquettes = useMemo(() => etiquettesDe(toutes), [toutes]);
  const visibles = useMemo(() => filtrerRecettes(toutes, filtres, etat), [toutes, filtres, etat]);

  const inactif = occupe || !enLigne;
  const maj = (p: Partial<FiltresRecettes>) => setFiltres((f) => ({ ...f, ...p }));

  function ouvrir(id: string) {
    if (!repasParId.get(id)) {
      setMessage({ erreur: 'Les détails de cette recette ne sont pas disponibles pour le moment.' });
      return;
    }
    defilement.current = document.documentElement.scrollTop;
    derniere.current = id;
    setMessage({});
    setOuverte(id);
  }

  function fermer() {
    setConfirmation(false);
    setMessage({});
    setOuverte(null);
  }

  async function agir(recetteId: string, type: RetourRecette) {
    if (enCours.current) return;
    enCours.current = true;
    setOccupe(true);
    setMessage({});
    try {
      const plan = await envoyerRetourRecette(recetteId, type);
      locaux.current.push([recetteId, type]);
      if (monte.current) {
        setEtat((e) => appliquerRetour(e, recetteId, type));
        if (type === 'exclusion') {
          const nom = reference?.recettes.get(recetteId)?.nom ?? 'Cette recette';
          fermer();
          const nomIngredient = (id: string): string => reference?.ingredients.get(id)?.nom ?? humaniser(id);
          setMessage({
            info: `« ${nom} » ne sera plus proposée. Tu la retrouves dans « Exclues ».`,
            avertissements: plan.avertissements, achats: plan.achatsEnPlus.map(nomIngredient),
          });
        } else {
          setMessage({
            info: type === 'favori' ? 'Ajoutée à tes favoris.'
              : type === 'retrait_favori' ? 'Retirée de tes favoris.'
                : 'Elle pourra revenir dans tes prochains repas.',
          });
        }
      }
      surPlan(plan);
    } catch (e) {
      if (monte.current) setMessage({ erreur: texteErreur(e) });
    } finally {
      enCours.current = false;
      if (monte.current) setOccupe(false);
    }
  }

  const recette = ouverte !== null ? reference?.recettes.get(ouverte) : undefined;
  const repas = ouverte !== null ? repasParId.get(ouverte) : undefined;
  if (recette && repas) {
    const favori = etat.favoris.has(recette.id);
    const exclue = etat.exclues.has(recette.id);
    const annuler = () => { setMessage({}); setConfirmation(false); };
    const actions = (
      <div className="recettes__actions">
        {!confirmation && <Messages m={message} horsLigne={!enLigne} />}
        <div className="actions">
          {exclue ? (
            <button type="button" className="pilule pilule--action pilule--large" disabled={inactif}
              onClick={() => void agir(recette.id, 'retrait_exclusion')}>
              Ne plus exclure
            </button>
          ) : (
            <>
              <button type="button" className="pilule pilule--action pilule--large" disabled={inactif}
                onClick={() => void agir(recette.id, favori ? 'retrait_favori' : 'favori')}>
                <IconeFavori plein={favori} taille={16} />{favori ? 'Retirer des favoris' : 'Ajouter aux favoris'}
              </button>
              <button type="button" className="pilule pilule--large" disabled={inactif}
                onClick={() => { setMessage({}); setConfirmation(true); }}>
                Exclure
              </button>
            </>
          )}
        </div>
      </div>
    );
    return (
      <>
        <FicheRecette key={recette.id} repas={repas} surRetour={fermer} actionsBibliotheque={actions} />
        {confirmation && (
          <Feuille titre="Exclure cette recette ?" surFermer={annuler}>
            <p>Elle ne sera plus proposée. Tu pourras revenir en arrière dans « Exclues ».</p>
            <Messages m={{ erreur: message.erreur }} horsLigne={!enLigne} />
            <div className="actions">
              <button type="button" className="pilule pilule--action pilule--large" disabled={inactif}
                onClick={() => void agir(recette.id, 'exclusion')}>
                Exclure
              </button>
              <button type="button" className="pilule pilule--fond pilule--large" onClick={annuler}>Annuler</button>
            </div>
          </Feuille>
        )}
      </>
    );
  }

  const filtresActifs = nombreFiltres(filtres);
  const cherche = filtres.texte.trim() !== '' || filtresActifs > 0;
  const vide = filtres.vue === 'favoris' && !cherche
    ? 'Aucun favori pour l\'instant. Ouvre une recette et touche « Ajouter aux favoris ».'
    : filtres.vue === 'exclues' && !cherche
      ? 'Aucune recette exclue.'
      : 'Aucune recette ne correspond. Essaie une autre recherche ou d\'autres filtres.';

  return (
    <main className="ecran recettes">
      <EnTete titre="Recettes" />

      <div className="recettes__vues" role="group" aria-label="Recettes à afficher">
        {VUES.map((v) => (
          <button
            key={v.id} type="button" className="pilule recettes__vue" aria-pressed={filtres.vue === v.id}
            onClick={() => maj({ vue: v.id })}
          >
            {v.libelle}
          </button>
        ))}
      </div>

      <section className="module recettes__outils" aria-label="Recherche et filtres">
        <div className="champ">
          <label className="champ__libelle" htmlFor={`${base}-recherche`}>Chercher une recette</label>
          <input
            id={`${base}-recherche`} className="champ__saisie" type="search" autoComplete="off" autoCapitalize="none"
            enterKeyHint="search" value={filtres.texte} onChange={(e) => maj({ texte: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          />
        </div>
        <button
          type="button" className="pilule pilule--fond recettes__bascule" aria-expanded={filtresOuverts}
          aria-controls={`${base}-panneau`} onClick={() => setFiltresOuverts((o) => !o)}
        >
          {filtresActifs > 0 ? `Filtres · ${filtresActifs}` : 'Filtres'}
        </button>
        <div id={`${base}-panneau`} hidden={!filtresOuverts}>
          {filtresOuverts && <Filtres f={filtres} maj={maj} etiquettes={etiquettes} />}
        </div>
      </section>

      <Messages m={message} horsLigne={!enLigne && filtres.vue === 'exclues'} />

      {!reference && !echec && <p className="attente" role="status">Chargement des recettes…</p>}
      {!reference && echec && (
        <p className="message message--info" role="status">
          Les recettes ne sont pas disponibles pour le moment. Réessaie avec du réseau.
        </p>
      )}
      {reference && (
        <>
          {visibles.length > 0
            ? <p className="recettes__compte" role="status">{visibles.length} {visibles.length > 1 ? 'recettes' : 'recette'}</p>
            : <p className="recettes__compte" role="status">{vide}</p>}
          <ul className="recettes__liste" aria-label="Recettes">
            {visibles.map((r) => (
              <Carte
                key={r.id} recette={r} repas={repasParId.get(r.id) ?? null} favori={etat.favoris.has(r.id)}
                exclue={filtres.vue === 'exclues'} inactif={inactif} surOuvrir={() => ouvrir(r.id)}
                surNePlusExclure={() => void agir(r.id, 'retrait_exclusion')}
              />
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
