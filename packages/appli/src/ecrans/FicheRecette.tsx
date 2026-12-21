import type { Creneau, LigneRecette, RepasPlanifie } from '@cuisine/core';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { NB, NOMS_CRENEAUX, euros, heure, kcal, majuscule, nombre, poidsSec, quantite } from '../affichage.ts';
import { appelerCuisine, ErreurApi } from '../api.ts';
import { libelleEtiquette } from '../bibliotheque.ts';
import { FeuillePrix, usePrixCorriges } from '../composants/FeuillePrix.tsx';
import { Pastilles } from '../composants/Pastilles.tsx';
import type { LotCuisson } from '../lots.ts';
import { chargerReference } from '../reference.ts';
import type { ReferenceChargee } from '../reference.ts';

const humaniser = (id: string): string => majuscule(id.replaceAll('_', ' '));
const SOURCES = { amorcage: 'Recette de base', ia: 'Recette générée par IA', manuelle: 'Recette ajoutée à la main' } as const;

function texteErreur(e: unknown): string | undefined {
  if (e instanceof ErreurApi && e.statut === 401) return undefined; // l'appli revient seule à la connexion
  if (e instanceof ErreurApi && e.code === 'hors_ligne') return 'Il faut du réseau pour ça';
  return 'Le serveur ne répond pas comme prévu. Réessaie dans un instant.';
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

interface ProprietesFiche {
  repas: RepasPlanifie;
  /** Les portions de la même cuisson (§4.11), s'il y en a plusieurs. */
  lot?: LotCuisson;
  /** Heure du repas, 'HH:MM' (absente pour une recette de la bibliothèque). */
  heureRepas?: string;
  surRetour: () => void;
  /**
   * Recette ouverte depuis la bibliothèque (§4.8) : ces actions (favori, exclusion) remplacent les pouces, et
   * l'en-tête montre les types de repas de la recette et « Portion de base » au lieu du créneau, de l'heure et du
   * facteur.
   */
  actionsBibliotheque?: ReactNode;
}

/** `ingredientId` : l'ingrédient connu de la référence, dont on peut corriger le prix ; null sinon. */
interface LigneAffichee { cle: string; ingredientId: string | null; nom: string; texte: string; sec: string | null }

/** Lignes d'une recette mises à l'échelle d'un facteur ; seules les lignes ajustables le suivent. */
function lignesDe(lignes: LigneRecette[], ref: ReferenceChargee, facteur: number): LigneAffichee[] {
  return lignes.flatMap((l, i): LigneAffichee[] => {
    const ing = ref.ingredients.get(l.ingredientId);
    if (!ing) return [{ cle: `${l.ingredientId}-${i}`, ingredientId: null, nom: humaniser(l.ingredientId), texte: '', sec: null }];
    const grammes = (l.ajustable ? l.quantite * facteur : l.quantite);
    return [{
      cle: `${l.ingredientId}-${i}`, ingredientId: ing.id, nom: ing.nom, texte: quantite(l, ing, facteur),
      sec: l.unite === 'g' ? poidsSec(ing, grammes) : null,
    }];
  });
}

/** Lignes d'ingrédients ; avec `surIngredient`, chaque ingrédient connu est un bouton (correction de son prix). */
function ListeLignes({ nom, lignes, surIngredient }: { nom: string; lignes: LigneAffichee[]; surIngredient?: (id: string) => void }) {
  return (
    <ul className="fiche__lignes" aria-label={nom}>
      {lignes.map((l) => {
        const contenu = (
          <>
            <span className="fiche__ligne-nom">{l.nom}</span>{' '}
            <span className="fiche__ligne-quantite">
              {l.sec && <span className="fiche__sec">{l.sec}</span>}
              {l.texte && <span>{l.texte}</span>}
            </span>
          </>
        );
        const id = l.ingredientId;
        if (!surIngredient || id === null) return <li key={l.cle} className="fiche__ligne">{contenu}</li>;
        return (
          <li key={l.cle} className="fiche__ligne fiche__ligne--touchable">
            <button type="button" className="prix__ingredient" aria-haspopup="dialog" onClick={() => surIngredient(id)}>
              {contenu}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Tuile({ valeur, unite }: { valeur: string; unite: string }) {
  return <div className="tuile"><span className="tuile__valeur">{valeur}</span><span className="tuile__unite">{unite}</span></div>;
}

/**
 * Fiche d'une recette (§4.5), pour un repas du plan : nom, créneau et portion, ingrédients à la taille de la portion,
 * encadré « À cuisiner » pour un plat en plusieurs portions (§4.11), étapes, temps, matériel, valeurs nutritives,
 * coût, étiquettes, source, pouces. La référence vient de `chargerReference` (cache IndexedDB, donc hors ligne aussi).
 */
export function FicheRecette({ repas, lot, heureRepas, surRetour, actionsBibliotheque }: ProprietesFiche) {
  const [reference, setReference] = useState<ReferenceChargee | null>(null);
  const [echec, setEchec] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [retour, setRetour] = useState<{ info?: string; erreur?: string }>({});
  // Avis envoyé : les pouces restent désactivés (un second envoi s'ajouterait au premier côté serveur).
  const [avis, setAvis] = useState<'like' | 'dislike' | null>(null);
  const enCours = useRef(false);
  const monte = useRef(true);
  // Correction des prix (§4.2) : un ingrédient touché ouvre « Je le paie plutôt… ».
  const { prix: prixCorriges, recharger: rechargerPrix } = usePrixCorriges();
  const [prixOuvert, setPrixOuvert] = useState<string | null>(null);
  const [prixEnregistre, setPrixEnregistre] = useState(false);

  useEffect(() => {
    monte.current = true;
    chargerReference().then(
      (r) => { if (monte.current) setReference(r); },
      () => { if (monte.current) setEchec(true); },
    );
    return () => { monte.current = false; };
  }, []);

  async function pouce(type: 'like' | 'dislike') {
    if (enCours.current) return; // drapeau synchrone : un double tapotement ne part jamais deux fois
    enCours.current = true;
    setOccupe(true);
    setRetour({});
    try {
      await appelerCuisine({ action: 'retour', recetteId: repas.recetteId, type });
      if (monte.current) { setAvis(type); setRetour({ info: "Merci, c'est noté." }); }
    } catch (e) {
      if (monte.current) setRetour({ erreur: texteErreur(e) });
    } finally {
      enCours.current = false;
      if (monte.current) setOccupe(false);
    }
  }

  const recette = reference?.recettes.get(repas.recetteId);
  const nom = recette?.nom ?? (echec ? humaniser(repas.recetteId) : 'Chargement…');
  const creneau: Creneau = repas.creneau;
  const reste = repas.origine === 'reste';
  const bibliotheque = actionsBibliotheque !== undefined;
  const surtitre = bibliotheque
    ? majuscule((recette?.creneaux ?? [creneau]).map((c) => NOMS_CRENEAUX[c]).join(', '))
    : `${majuscule(NOMS_CRENEAUX[creneau])}${heureRepas ? ` · ${heure(heureRepas)}` : ''}`;

  const lignes = recette && reference ? lignesDe(recette.lignes, reference, repas.facteur) : [];
  const acc = repas.accompagnement;
  const ingAcc = acc && reference?.ingredients.get(acc.ingredientId);
  if (acc && ingAcc) {
    lignes.push({
      cle: `acc-${acc.id}`, ingredientId: ingAcc.id, nom: reference?.accompagnements.get(acc.id)?.nom ?? ingAcc.nom,
      texte: quantite({ ingredientId: acc.ingredientId, quantite: acc.quantite, unite: acc.unite, ajustable: false }, ingAcc, 1),
      sec: null,
    });
  }

  const ingredientPrix = prixOuvert !== null ? reference?.ingredients.get(prixOuvert) : undefined;

  let encadre: ReactNode = null;
  if (lot && !reste && recette && reference) {
    const total = lot.facteurs.reduce((s, f) => s + f, 0);
    const boites = lot.facteurs.length;
    const parBoite = Math.round(lot.poidsG / boites / 10) * 10;
    encadre = (
      <section className="module fiche__lot" aria-labelledby="fiche-lot">
        <h2 className="fiche__titre-section" id="fiche-lot">À cuisiner</h2>
        <p className="fiche__lot-resume">
          Quantité totale pour {boites} portions
          {parBoite > 0 && <> : {boites} boîtes d'environ {nombre(parBoite)}{NB}g</>}.
        </p>
        <ListeLignes nom="Quantités totales à cuisiner" lignes={lignesDe(recette.lignes, reference, total)} />
      </section>
    );
  }

  return (
    <main className="ecran fiche">
      <header className={`fiche__en-tete couleur-${creneau}`}>
        <button type="button" className="pilule pilule--icone" aria-label="Retour" onClick={surRetour}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
            strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <p className="fiche__surtitre">{surtitre}</p>
        <h1 className="fiche__titre">{nom}</h1>
        <div className="puces">
          <span className="puce">
            {bibliotheque ? 'Portion de base' : `Portion × ${nombre(repas.facteur, Number.isInteger(repas.facteur) ? 0 : 1)}`}
          </span>
          {reste && <span className="puce">Reste</span>}
        </div>
      </header>

      {echec && !reference && (
        <p className="message message--info" role="status">Les détails de cette recette ne sont pas disponibles pour le moment.</p>
      )}

      <section className="fiche__tuiles" aria-label="Valeurs par portion">
        <Tuile valeur={kcal(repas.nutriments.kcal)} unite="énergie" />
        <Tuile valeur={`${nombre(repas.nutriments.proteines)}${NB}g`} unite="protéines" />
        <Tuile valeur={`${nombre(repas.nutriments.glucides)}${NB}g`} unite="glucides" />
        <Tuile valeur={`${nombre(repas.nutriments.lipides)}${NB}g`} unite="lipides" />
        <Tuile valeur={`${nombre(repas.nutriments.fibres)}${NB}g`} unite="fibres" />
        <Tuile valeur={euros(repas.coutEur)} unite="la portion" />
      </section>
      <p className="fiche__satiete"><Pastilles score={repas.satiete} /></p>

      {encadre}

      {recette && (
        <>
          <section className="module" aria-labelledby="fiche-ingredients">
            <h2 className="fiche__titre-section" id="fiche-ingredients">Ingrédients</h2>
            <p className="champ__aide">Touche un ingrédient pour corriger son prix.</p>
            <ListeLignes nom="Ingrédients" lignes={lignes} surIngredient={(id) => { setPrixEnregistre(false); setPrixOuvert(id); }} />
            {prixEnregistre && (
              <p className="message message--info" role="status">
                Prix enregistré. Il vaut pour tes listes de courses et tes prochains repas : les repas déjà prévus gardent leur
                coût estimé.
              </p>
            )}
          </section>

          <section className="module" aria-labelledby="fiche-etapes">
            <h2 className="fiche__titre-section" id="fiche-etapes">Étapes</h2>
            <ol className="fiche__etapes" aria-label="Étapes">
              {recette.etapes.map((e, i) => <li key={i}>{e}</li>)}
            </ol>
          </section>

          <section className="module" aria-labelledby="fiche-infos">
            <h2 className="fiche__titre-section" id="fiche-infos">Infos</h2>
            <div className="puces">
              {recette.tempsPreparationMin > 0 && <span className="puce">{recette.tempsPreparationMin} min de préparation</span>}
              {recette.tempsCuissonMin > 0 && <span className="puce">{recette.tempsCuissonMin} min de cuisson</span>}
              {recette.materiel.map((m) => <span className="puce" key={m}>{m}</span>)}
              {recette.etiquettes.map((t) => <span className="puce" key={t}>{t === 'plaisir' ? libelleEtiquette(t) : t}</span>)}
            </div>
            <p className="secondaire">{SOURCES[recette.source]}</p>
          </section>
        </>
      )}

      {reste && lot?.dateCuisson && (
        <p className="message message--info">Cuisiné le {new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${lot.dateCuisson}T00:00:00Z`))}.</p>
      )}

      {bibliotheque ? actionsBibliotheque : (
        <>
          <div className="messages">
            {retour.erreur && <p className="message message--erreur" role="alert">{retour.erreur}</p>}
            {retour.info && <p className="message message--info" role="status">{retour.info}</p>}
          </div>
          <div className="actions actions--cote-a-cote">
            <button
              type="button" className="pilule pilule--large" disabled={occupe || avis !== null} aria-pressed={avis === 'like'}
              onClick={() => void pouce('like')}
            >
              <Pouce />J'aime
            </button>
            <button
              type="button" className="pilule pilule--large" disabled={occupe || avis !== null} aria-pressed={avis === 'dislike'}
              onClick={() => void pouce('dislike')}
            >
              <Pouce bas />Je n'aime pas
            </button>
          </div>
        </>
      )}

      {ingredientPrix && (
        <FeuillePrix
          ingredient={ingredientPrix} prixActuel={prixCorriges[ingredientPrix.id] ?? ingredientPrix.prix}
          surFini={(change) => {
            setPrixOuvert(null);
            if (!change) return;
            setPrixEnregistre(true);
            rechargerPrix();
          }}
        />
      )}
    </main>
  );
}
