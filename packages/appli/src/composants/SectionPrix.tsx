import type { Ingredient } from '@cuisine/core';
import { useEffect, useId, useRef, useState } from 'react';
import { euros, majuscule } from '../affichage.ts';
import { ErreurApi } from '../api.ts';
import { chargerPrixUtilisateur, prixUnitaire, retablirPrix } from '../prix.ts';
import { chargerReference } from '../reference.ts';
import { useEnLigne } from './BandeauHorsLigne.tsx';
import '../styles/prix.css';

type Etat =
  | { nom: 'chargement' }
  | { nom: 'hors_ligne' }
  | { nom: 'erreur' }
  | { nom: 'pret'; prix: Readonly<Record<string, number>>; ingredients: ReadonlyMap<string, Ingredient> };

type Message = { type: 'ok' | 'erreur'; texte: string } | null;

const nomDe = (id: string, ing: Ingredient | undefined): string => ing?.nom ?? majuscule(id.replaceAll('_', ' '));

/**
 * Réglages › Prix corrigés (§4.2) : les prix que l'utilisateur a corrigés, chacun avec son prix par défaut et
 * « Revenir au prix par défaut ». La liste se lit dans `prix_utilisateur` (réseau exigé) ; les noms et les prix par
 * défaut viennent de la référence (cache du téléphone).
 */
export function SectionPrix() {
  const enLigne = useEnLigne();
  const idTitre = useId();
  const [etat, setEtat] = useState<Etat>({ nom: 'chargement' });
  const [essai, setEssai] = useState(0);
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const occupe = useRef(false); // drapeau synchrone : un double tapotement n'envoie qu'une fois
  const monte = useRef(true);
  const titre = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    monte.current = true;
    return () => { monte.current = false; };
  }, []);

  useEffect(() => {
    if (!enLigne) {
      setEtat((e) => (e.nom === 'pret' ? e : { nom: 'hors_ligne' })); // une liste déjà lue reste affichée
      return undefined;
    }
    let actif = true;
    void (async () => {
      try {
        const prix = await chargerPrixUtilisateur();
        let ingredients: ReadonlyMap<string, Ingredient> = new Map();
        if (Object.keys(prix).length > 0) {
          try {
            ingredients = (await chargerReference()).ingredients;
          } catch {
            // sans référence : le nom vient de l'identifiant, sans prix par défaut
          }
        }
        if (actif) setEtat({ nom: 'pret', prix, ingredients });
      } catch (e) {
        if (actif) setEtat(e instanceof ErreurApi && e.code === 'hors_ligne' ? { nom: 'hors_ligne' } : { nom: 'erreur' });
      }
    })();
    return () => { actif = false; };
  }, [enLigne, essai]);

  async function retablir(id: string, nom: string) {
    if (occupe.current) return;
    occupe.current = true;
    setEnCours(true);
    setMessage(null);
    try {
      await retablirPrix(id);
      if (!monte.current) return;
      setEtat((e) => (e.nom === 'pret' ? { ...e, prix: Object.fromEntries(Object.entries(e.prix).filter(([i]) => i !== id)) } : e));
      setMessage({ type: 'ok', texte: `Prix par défaut rétabli pour ${nom}.` });
      titre.current?.focus(); // le bouton touché disparaît avec sa ligne
    } catch (e) {
      if (monte.current) {
        setMessage({
          type: 'erreur',
          texte: e instanceof ErreurApi && e.code === 'hors_ligne'
            ? 'Pas de réseau : réessaie dès que la connexion revient.'
            : "Le prix n'a pas pu être rétabli. Réessaie dans un instant.",
        });
      }
    } finally {
      occupe.current = false;
      if (monte.current) setEnCours(false);
    }
  }

  let contenu;
  if (etat.nom === 'chargement') contenu = <p className="secondaire">Lecture de tes prix corrigés…</p>;
  else if (etat.nom === 'hors_ligne') contenu = <p className="secondaire">Il faut du réseau pour voir et rétablir tes prix corrigés.</p>;
  else if (etat.nom === 'erreur') {
    contenu = (
      <>
        <p>Impossible de lire tes prix corrigés pour le moment.</p>
        <button type="button" className="pilule pilule--fond" onClick={() => { setEtat({ nom: 'chargement' }); setEssai((n) => n + 1); }}>
          Réessayer
        </button>
      </>
    );
  } else {
    const lignes = Object.entries(etat.prix)
      .map(([id, prix]) => ({ id, prix, ing: etat.ingredients.get(id), nom: nomDe(id, etat.ingredients.get(id)) }))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    contenu = lignes.length === 0 ? (
      <p className="secondaire">
        Aucun prix corrigé. Pour en corriger un, touche un ingrédient dans une recette ou un prix dans ta liste de courses.
      </p>
    ) : (
      <>
        <p className="secondaire">Ils valent pour tes listes de courses et tes prochains repas.</p>
        <ul className="prix__liste">
          {lignes.map(({ id, prix, ing, nom }) => (
            <li key={id} className="prix__corrige">
              <span className="prix__texte">
                <span className="prix__nom">{nom}</span>
                <span className="prix__valeurs">
                  {ing ? prixUnitaire(prix, ing.unitePrix) : euros(prix)}
                  {ing && <span className="secondaire"> · par défaut {prixUnitaire(ing.prix, ing.unitePrix)}</span>}
                </span>
              </span>
              <button
                type="button" className="pilule pilule--fond prix__retablir" disabled={enCours || !enLigne}
                aria-label={`Revenir au prix par défaut : ${nom}`} onClick={() => void retablir(id, nom)}
              >
                Revenir au prix par défaut
              </button>
            </li>
          ))}
        </ul>
        {!enLigne && <p className="champ__aide">Il faut du réseau pour ça.</p>}
      </>
    );
  }

  return (
    <section className="module formulaire" aria-labelledby={idTitre}>
      <h2 className="module__titre" id={idTitre} ref={titre} tabIndex={-1}>Prix corrigés</h2>
      {contenu}
      {message && (
        <p className={message.type === 'ok' ? 'message message--info' : 'message message--erreur'} role={message.type === 'ok' ? 'status' : 'alert'}>
          {message.texte}
        </p>
      )}
    </section>
  );
}
