import { NOMS_CRENEAUX, euros, heure, kcal, majuscule } from '../affichage.ts';
import type { RepasPlanifie } from '@cuisine/core';
import { IconeAutreChose, IconeCoche } from './Icones.tsx';
import { Pastilles } from './Pastilles.tsx';

export type TailleModule = 'grand' | 'large' | 'petit';

export interface ProprietesModuleRepas {
  repas: RepasPlanifie;
  /** Nom de la recette (ou, tant que la référence n'est pas là, un texte d'attente). */
  nom: string;
  taille: TailleModule;
  /** Vrai pour le prochain repas de la journée : le libellé du créneau le dit. */
  prochain: boolean;
  heureRepas: string;
  tempsMin?: number;
  /** « + 2 tranches de pain complet ». */
  accompagnement?: string;
  /** Puces : « Reste · 1/2 », « À emporter »… */
  puces: string[];
  /** Kcal déclarées pour un repas mangé ailleurs (les autres repas montrent leurs propres kcal). */
  kcalAffichees?: number;
  /** « Autre chose » directement sur le module (prévu et encore modifiable). */
  autreChoseDirect: boolean;
  /** Boutons d'action désactivés : appel en cours, ou pas de réseau. */
  inactif: boolean;
  surOuvrir: () => void;
  surAutreChose: () => void;
}

const MENTION: Partial<Record<RepasPlanifie['statut'], string>> = {
  mange: 'Mangé', mange_ailleurs: 'Mangé ailleurs', desactive: 'Désactivé',
};

/**
 * Un repas du jour, sur son module couleur. Le nom est un bouton qui ouvre la feuille d'actions (le module entier
 * n'est pas cliquable : les puces et les chiffres restent du texte). Le prochain repas est grand ; les repas
 * principaux, larges ; les autres, petits. Un repas mangé ou désactivé passe en texte secondaire et affiche sa mention.
 */
export function ModuleRepas(p: ProprietesModuleRepas) {
  const { repas } = p;
  const mention = MENTION[repas.statut];
  const termine = repas.statut !== 'prevu';
  const idTitre = `repas-${repas.date}-${repas.creneau}`;
  const creneau = p.prochain
    ? `Prochain repas · ${NOMS_CRENEAUX[repas.creneau]} · ${heure(p.heureRepas)}`
    : `${majuscule(NOMS_CRENEAUX[repas.creneau])} · ${heure(p.heureRepas)}`;

  const chiffres = termine
    ? [p.kcalAffichees === undefined ? undefined : kcal(p.kcalAffichees)]
    : [kcal(repas.nutriments.kcal), euros(repas.coutEur), p.tempsMin === undefined ? undefined : `${p.tempsMin} min`];
  const lignes = chiffres.filter((x): x is string => x !== undefined);
  const nomAutreChose = `Autre chose pour ${NOMS_CRENEAUX[repas.creneau] === 'collation' ? 'la ' : 'le '}${NOMS_CRENEAUX[repas.creneau]}`;

  const autreChose = p.autreChoseDirect && p.taille !== 'petit' && (
    p.taille === 'grand' ? (
      <button type="button" className="pilule" disabled={p.inactif} aria-label={nomAutreChose} onClick={p.surAutreChose}>
        <IconeAutreChose taille={16} />Autre chose
      </button>
    ) : (
      <button type="button" className="pilule pilule--icone" disabled={p.inactif} aria-label={nomAutreChose} onClick={p.surAutreChose}>
        <IconeAutreChose taille={17} />
      </button>
    )
  );

  return (
    <article
      className={`module couleur-${repas.creneau}${p.taille === 'grand' ? ' module--grand' : ''}${p.taille === 'large' ? ' module--large' : ''}${termine ? ' module--termine' : ''}`}
      aria-labelledby={idTitre}
    >
      <span className="module__creneau">{creneau}</span>
      <h2 className="module__titre" id={idTitre}>
        <button type="button" className="module__nom" onClick={p.surOuvrir}>{p.nom}</button>
      </h2>
      {p.accompagnement && !termine && <p className="module__accompagnement">{p.accompagnement}</p>}
      {(p.puces.length > 0) && (
        <div className="puces">{p.puces.map((t) => <span key={t} className="puce">{t}</span>)}</div>
      )}
      <div className="module__pied">
        <div className="module__bloc">
          {mention && (
            <span className="module__statut">
              {repas.statut === 'mange' && <IconeCoche taille={16} />}{mention}
            </span>
          )}
          {lignes.length > 0 && <span className="module__chiffres">{lignes.join(' · ')}</span>}
          {!termine && <Pastilles score={repas.satiete} />}
        </div>
        {autreChose}
      </div>
    </article>
  );
}
