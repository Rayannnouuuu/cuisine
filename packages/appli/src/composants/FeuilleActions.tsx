import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { NOMS_CRENEAUX, majuscule } from '../affichage.ts';
import type { RepasPlanifie } from '@cuisine/core';
import { IconeAutreChose, IconeCoche } from './Icones.tsx';

/**
 * Feuille qui monte du bas (voir DESIGN.md §6) : `dialog` modal, focus sur le premier bouton à l'ouverture et de
 * retour au bouton d'origine à la fermeture, Échap et tapotement sur le voile ferment.
 */
export function Feuille({ titre, surFermer, children }: { titre: string; surFermer: () => void; children: ReactNode }) {
  const idTitre = useId();
  const racine = useRef<HTMLDivElement>(null);
  const fermer = useRef(surFermer);
  fermer.current = surFermer;

  useEffect(() => {
    const origine = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    racine.current?.querySelector<HTMLElement>('button:not(:disabled), input')?.focus();
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') fermer.current();
    };
    document.addEventListener('keydown', surTouche);
    return () => {
      document.removeEventListener('keydown', surTouche);
      origine?.focus();
    };
  }, []);

  // Le bouton focalisé devient désactivé pendant un appel : le focus se replie sur la feuille, il ne se perd pas.
  useEffect(() => {
    const actif = document.activeElement;
    const perdu = !actif || actif === document.body || !racine.current?.contains(actif)
      || (actif instanceof HTMLButtonElement && actif.disabled);
    if (perdu) racine.current?.focus();
  });

  return (
    <div className="voile" onClick={(e) => { if (e.target === e.currentTarget) surFermer(); }}>
      <div ref={racine} className="feuille" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={idTitre}>
        <span className="feuille__poignee" aria-hidden="true" />
        <h2 className="feuille__titre" id={idTitre}>{titre}</h2>
        {children}
      </div>
    </div>
  );
}

function Pouce({ bas }: { bas?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true" focusable="false"
    >
      <g transform={bas ? 'rotate(180 12 12)' : undefined}>
        <path d="M7 11v9H4v-9h3z" /><path d="M7 11l4-7c1.6 0 2.6 1.1 2.3 2.7L12.9 9H19a1.8 1.8 0 0 1 1.8 2.1l-1.2 7A2 2 0 0 1 17.6 20H7" />
      </g>
    </svg>
  );
}

export interface ProprietesFeuilleActions {
  repas: RepasPlanifie;
  nom: string;
  /** « Désactiver aujourd'hui » plutôt que « Désactiver ce repas ». */
  aujourdhui: boolean;
  /** L'heure du repas plus 60 minutes n'est pas passée : on peut le remplacer, le désactiver, le réactiver. */
  modifiable: boolean;
  /** Un appel est en cours : tout est désactivé, sauf « Annuler ». */
  occupe: boolean;
  enLigne: boolean;
  /** Messages (erreur, avertissements, achats) affichés en tête de la feuille. */
  messages: ReactNode;
  surAutreChose: () => void;
  surStatut: (statut: 'mange' | 'mange_ailleurs' | 'desactive' | 'prevu', kcal?: number | null) => void;
  surRetour: (type: 'like' | 'dislike') => void;
  /** Avis déjà envoyé sur cette recette : les pouces restent désactivés (le serveur ajouterait un second avis). */
  avis: 'like' | 'dislike' | null;
  /** Absent : le bouton « Voir la recette » n'est pas proposé. */
  surRecette?: () => void;
  surFermer: () => void;
}

/**
 * Kcal saisies : espaces (dont insécables) retirés ; un entier de 1 à 9 999, ou un décimal à virgule ou à point
 * arrondi à l'entier. Vide : `null` (kcal non précisées). Toute autre saisie : `'invalide'`.
 */
export function lireKcal(saisie: string): number | null | 'invalide' {
  const t = saisie.replace(/[\s\u00a0\u202f]/g, '');
  if (t === '') return null;
  if (!/^\d{1,4}(?:[.,]\d+)?$/.test(t)) return 'invalide';
  const n = Math.round(Number(t.replace(',', '.')));
  return n >= 1 && n <= 9999 ? n : 'invalide';
}

/** Actions d'un repas : remplacer, mangé, mangé ailleurs, désactiver, réactiver, pouces, voir la recette. */
export function FeuilleActions(p: ProprietesFeuilleActions) {
  const [saisie, setSaisie] = useState('');
  const idChamp = useId();
  const prevu = p.repas.statut === 'prevu';
  const reactivable = !prevu && p.modifiable;
  const serveur = p.occupe || !p.enLigne;
  const kcalSaisies = lireKcal(saisie);
  const idErreur = `${idChamp}-erreur`;

  return (
    <Feuille titre={p.nom} surFermer={p.surFermer}>
      <p className="secondaire feuille__sous-titre">{majuscule(NOMS_CRENEAUX[p.repas.creneau])}</p>
      {p.messages}
      {!p.enLigne && <p className="message message--info" role="status">Il faut du réseau pour ça</p>}
      <div className="actions">
        {prevu && p.modifiable && (
          <button type="button" className="pilule pilule--action pilule--large" disabled={serveur} onClick={p.surAutreChose}>
            <IconeAutreChose taille={16} />Autre chose
          </button>
        )}
        {prevu && (
          <button type="button" className="pilule pilule--fond pilule--large" disabled={serveur} onClick={() => p.surStatut('mange')}>
            <IconeCoche taille={16} />Mangé
          </button>
        )}
        {reactivable && (
          <button type="button" className="pilule pilule--action pilule--large" disabled={serveur} onClick={() => p.surStatut('prevu')}>
            Réactiver
          </button>
        )}
      </div>
      {prevu && (
        <div className="champ">
          <label className="champ__libelle" htmlFor={idChamp}>Calories estimées (facultatif)</label>
          <input
            id={idChamp} className="champ__saisie" inputMode="numeric" autoComplete="off" value={saisie}
            onChange={(e) => setSaisie(e.target.value)} aria-describedby={kcalSaisies === 'invalide' ? idErreur : `${idChamp}-aide`}
            aria-invalid={kcalSaisies === 'invalide' ? 'true' : undefined}
          />
          {kcalSaisies === 'invalide'
            ? <p className="message message--erreur" id={idErreur}>Entre un nombre de kcal entre 1 et 9 999, par exemple 900.</p>
            : <p className="champ__aide" id={`${idChamp}-aide`}>Pour un repas pris ailleurs, en kcal. Sans valeur, on garde la cible du repas.</p>}
          <button type="button" className="pilule pilule--fond pilule--large" disabled={serveur || kcalSaisies === 'invalide'}
            onClick={() => { if (kcalSaisies !== 'invalide') p.surStatut('mange_ailleurs', kcalSaisies); }}>
            Mangé ailleurs
          </button>
        </div>
      )}
      {prevu && p.modifiable && (
        <button type="button" className="pilule pilule--fond pilule--large" disabled={serveur} onClick={() => p.surStatut('desactive')}>
          {p.aujourdhui ? "Désactiver aujourd'hui" : 'Désactiver ce repas'}
        </button>
      )}
      <div className="actions actions--cote-a-cote">
        <button type="button" className="pilule pilule--fond" disabled={serveur || p.avis !== null} aria-pressed={p.avis === 'like'}
          onClick={() => p.surRetour('like')}>
          <Pouce />J'aime
        </button>
        <button type="button" className="pilule pilule--fond" disabled={serveur || p.avis !== null} aria-pressed={p.avis === 'dislike'}
          onClick={() => p.surRetour('dislike')}>
          <Pouce bas />Je n'aime pas
        </button>
      </div>
      <div className="actions">
        {p.surRecette && (
          <button type="button" className="pilule pilule--fond pilule--large" disabled={p.occupe} onClick={p.surRecette}>Voir la recette</button>
        )}
        <button type="button" className="pilule pilule--large" onClick={p.surFermer}>Annuler</button>
      </div>
    </Feuille>
  );
}
