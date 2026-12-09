import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ingredient, LigneCourses, Rayon } from '@cuisine/core';
import { appelerCuisine, ErreurApi } from '../api.ts';
import type { ReponseCourses, ReponsePlan } from '../api.ts';
import { euros, NB, nombre } from '../affichage.ts';
import {
  ecrireCacheCoches, ecrireCacheListe, envoyerCoche, lireCacheCoches, lireCacheListe, lireFile, mettreEnFileCoche,
  oublierCacheCourses, useVidageFile, viderFileCoches,
} from '../cache.ts';
import { useEnLigne } from '../composants/BandeauHorsLigne.tsx';
import { BudgetSemaine } from '../composants/BudgetSemaine.tsx';
import { EnTete } from '../composants/EnTete.tsx';
import { FeuillePrix, usePrixCorriges } from '../composants/FeuillePrix.tsx';
import { chargerReference } from '../reference.ts';
import { supabase } from '../supabase.ts';

const RAYONS: readonly { id: Rayon; titre: string }[] = [
  { id: 'fruits_legumes', titre: 'Fruits et légumes' },
  { id: 'boucherie', titre: 'Boucherie' },
  { id: 'frais', titre: 'Frais' },
  { id: 'boulangerie', titre: 'Boulangerie' },
  { id: 'epicerie', titre: 'Épicerie' },
  { id: 'surgeles', titre: 'Surgelés' },
];

const jourLong = (iso: string): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

const pluriel = (n: number, mot: string, motPluriel = `${mot}s`): string => `${nombre(n)} ${n > 1 ? motPluriel : mot}`;

/** Taille d'un conditionnement : « 500 g », « 1 L »… ; null si elle n'est pas connue. */
function tailleConditionnement(ing: Ingredient | undefined): string | null {
  const c = ing?.conditionnement;
  if (!c) return null;
  if (c.unite === 'g') return c.quantite >= 1000 ? `${nombre(c.quantite / 1000, 1)}${NB}kg` : `${nombre(c.quantite)}${NB}g`;
  if (c.unite === 'ml') return c.quantite >= 1000 ? `${nombre(c.quantite / 1000, 1)}${NB}L` : `${nombre(c.quantite)}${NB}ml`;
  return null;
}

/** Quantité lisible : grammes en g ou kg, sinon le nombre de conditionnements (« 2 paquets de 500 g »). */
export function quantiteCourses(l: LigneCourses, ing?: Ingredient): string {
  if (l.conditionnements === null) {
    return l.grammes >= 1000 ? `${nombre(l.grammes / 1000, 1)}${NB}kg` : `${nombre(Math.round(l.grammes))}${NB}g`;
  }
  if (!ing?.conditionnement && ing?.unitePrix === 'unite') return pluriel(l.conditionnements, 'pièce');
  const taille = tailleConditionnement(ing);
  const base = pluriel(l.conditionnements, 'paquet');
  return taille ? `${base} de ${taille}` : base;
}

type Etat =
  | { nom: 'chargement' }
  | { nom: 'erreur'; hors: boolean }
  | { nom: 'pret'; reponse: ReponseCourses; ancienne: boolean };

interface Proprietes {
  /**
   * Reçoit le plan renvoyé par « Courses faites » (jours approvisionnés), ou relu si la liste était déjà validée,
   * pour rafraîchir l'écran du jour.
   */
  surPlan?: (plan: ReponsePlan) => void;
}

/** Applique les opérations en attente (dans l'ordre) par-dessus un ensemble de coches. */
async function avecFile(listeId: string, coches: ReadonlySet<string>): Promise<Set<string>> {
  const r = new Set(coches);
  for (const o of await lireFile()) {
    if (o.listeId !== listeId) continue;
    if (o.coche) r.add(o.ingredientId);
    else r.delete(o.ingredientId);
  }
  return r;
}

/** Liste de courses par rayon, coches optimistes envoyées dans l'ordre (même hors ligne), « Courses faites ». */
export function Courses({ surPlan }: Proprietes = {}) {
  const enLigne = useEnLigne();
  const [etat, setEtat] = useState<Etat>({ nom: 'chargement' });
  const [coches, setCoches] = useState<ReadonlySet<string>>(new Set());
  const [ingredients, setIngredients] = useState<ReadonlyMap<string, Ingredient>>(new Map());
  const [placard, setPlacard] = useState(false);
  const [choix, setChoix] = useState<{ du: string; au: string } | null>(null);
  const [saisie, setSaisie] = useState<{ du: string; au: string } | null>(null);
  const [essai, setEssai] = useState(0);
  const [confirmation, setConfirmation] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [echec, setEchec] = useState(false);
  /** « Courses faites » refusé car la liste est déjà validée (réponse perdue, puis nouvel essai). */
  const [dejaValidees, setDejaValidees] = useState(false);
  const [faite, setFaite] = useState<{ du: string; au: string } | null>(null);
  const enCours = useRef(false); // drapeau synchrone : deux tapotements avant le rendu ne lancent qu'un appel
  const demande = useRef(0);
  const monte = useRef(true);
  const listeId = etat.nom === 'pret' ? etat.reponse.listeId : null;

  // ---------------------------------------------------------------- Correction des prix (§4.2)
  // Le prix d'un article ouvre « Je le paie plutôt… ». Un prix enregistré ou rétabli fait redemander la liste, que le
  // serveur recalcule à chaque demande : son coût change tout de suite, les coches restent (relues avec la liste).
  const { prix: prixCorriges, recharger: rechargerPrix } = usePrixCorriges();
  const [prixOuvert, setPrixOuvert] = useState<string | null>(null);
  const [prixEnregistre, setPrixEnregistre] = useState(false);
  const finirPrix = (change: boolean) => {
    setPrixOuvert(null);
    if (!change) return;
    setPrixEnregistre(true);
    rechargerPrix();
    setEssai((n) => n + 1);
  };

  useEffect(() => {
    monte.current = true;
    return () => {
      monte.current = false;
    };
  }, []);

  // Vidage de la file au démarrage de l'écran et à chaque retour du réseau.
  useVidageFile();

  useEffect(() => {
    let actif = true;
    void chargerReference().then((r) => actif && setIngredients(r.ingredients)).catch(() => undefined);
    return () => {
      actif = false;
    };
  }, []);

  useEffect(() => {
    const moi = ++demande.current;
    const courant = () => monte.current && demande.current === moi;
    void (async () => {
      let reponse: ReponseCourses;
      try {
        reponse = await appelerCuisine<ReponseCourses>(choix ? { action: 'courses', ...choix } : { action: 'courses' });
        if (!Array.isArray(reponse?.liste?.lignes)) throw new ErreurApi(200, 'reponse_invalide');
      } catch (e) {
        if (e instanceof ErreurApi && e.statut === 401) return; // SIGNED_OUT : App affiche la connexion
        const garde = await lireCacheListe();
        if (!courant()) return;
        if (!garde) {
          setEtat({ nom: 'erreur', hors: e instanceof ErreurApi && e.code === 'hors_ligne' });
          return;
        }
        const locales = garde.listeId ? await avecFile(garde.listeId, new Set(await lireCacheCoches(garde.listeId))) : new Set<string>();
        if (!courant()) return;
        setCoches(locales);
        setEtat({ nom: 'pret', reponse: garde, ancienne: true });
        return;
      }
      await ecrireCacheListe(reponse);
      let lues: Set<string>;
      if (reponse.listeId === null) lues = new Set();
      else {
        const id = reponse.listeId;
        try {
          const { data, error } = await supabase.from('article_coche').select('ingredient_id').eq('liste_id', id);
          if (error || !data) throw new Error('lecture impossible');
          lues = new Set((data as { ingredient_id: string }[]).map((l) => l.ingredient_id));
        } catch {
          lues = new Set(await lireCacheCoches(id));
        }
        lues = await avecFile(id, lues);
        await ecrireCacheCoches(id, [...lues]);
      }
      if (!courant()) return;
      setCoches(lues);
      setEtat({ nom: 'pret', reponse, ancienne: false });
    })();
  }, [choix, essai]);

  const basculer = useCallback((l: LigneCourses) => {
    if (listeId === null) return;
    const coche = !coches.has(l.ingredientId);
    const suivantes = new Set(coches);
    if (coche) suivantes.add(l.ingredientId);
    else suivantes.delete(l.ingredientId);
    setCoches(suivantes); // optimiste : l'écran ne attend ni la file ni le réseau
    void (async () => {
      try {
        await mettreEnFileCoche(listeId, l.ingredientId, coche);
      } catch {
        return; // IndexedDB refuse : la coche reste à l'écran, sans être mémorisée
      }
      await ecrireCacheCoches(listeId, [...suivantes]);
      await viderFileCoches(envoyerCoche);
    })();
  }, [coches, listeId]);

  const changerPlage = (du: string, au: string) => {
    setSaisie({ du, au });
    if (du && au && du <= au) setChoix({ du, au });
  };

  const courses_faites = async () => {
    if (enCours.current) return;
    enCours.current = true;
    setOccupe(true);
    setEchec(false);
    const liste = etat.nom === 'pret' ? etat.reponse.liste : null;
    try {
      const plan = await appelerCuisine<ReponsePlan>({ action: 'courses_faites' });
      if (!monte.current) return;
      await oublierCacheCourses();
      if (liste) setFaite({ du: liste.du, au: liste.au });
      setConfirmation(false);
      surPlan?.(plan);
    } catch (e) {
      if (!monte.current || (e instanceof ErreurApi && e.statut === 401)) return;
      if (e instanceof ErreurApi && e.code === 'liste_absente') {
        // Déjà validée (la réponse du premier essai s'est perdue) : on le dit, puis la liste et le plan sont relus.
        setConfirmation(false);
        setDejaValidees(true);
        await oublierCacheCourses();
        setEssai((n) => n + 1);
        try {
          const plan = await appelerCuisine<ReponsePlan>({ action: 'assurer' });
          if (monte.current) surPlan?.(plan);
        } catch {
          // le plan sera redemandé à la prochaine occasion (retour du réseau, de la session, au premier plan)
        }
        return;
      }
      setEchec(true);
    } finally {
      enCours.current = false;
      if (monte.current) setOccupe(false);
    }
  };

  if (faite) {
    return (
      <main className="ecran">
        <EnTete titre="Courses" />
        <section className="module">
          <p role="status">Jours approvisionnés : du {jourLong(faite.du)} au {jourLong(faite.au)}</p>
          <p className="secondaire">Les repas de ces jours ne bougent plus. Bonne dégustation !</p>
        </section>
      </main>
    );
  }

  if (etat.nom === 'chargement') {
    return (
      <main className="ecran">
        <EnTete titre="Courses" />
        <p className="attente" role="status">Préparation de ta liste…</p>
      </main>
    );
  }

  if (etat.nom === 'erreur') {
    return (
      <main className="ecran">
        <EnTete titre="Courses" />
        <section className="module">
          <p role="alert">
            {etat.hors
              ? 'Pas de réseau pour le moment, et ta liste n\'est pas encore enregistrée sur ton téléphone.'
              : 'Le serveur ne répond pas comme prévu. Réessaie dans un instant.'}
          </p>
          <button type="button" className="pilule pilule--action" onClick={() => { setEtat({ nom: 'chargement' }); setEssai((n) => n + 1); }}>
            Réessayer
          </button>
        </section>
      </main>
    );
  }

  const { liste } = etat.reponse;
  const valeurs = saisie ?? { du: liste.du, au: liste.au };
  const plageInvalide = !valeurs.du || !valeurs.au || valeurs.du > valeurs.au;
  const visibles = liste.lignes.filter((l) => placard || !l.placard);
  const nbPlacard = liste.lignes.filter((l) => l.placard).length;
  const ingredientPrix = prixOuvert !== null ? ingredients.get(prixOuvert) : undefined;

  return (
    <main className="ecran">
      <EnTete titre="Courses" dessus={`Du ${jourLong(liste.du)} au ${jourLong(liste.au)}`} />
      <BudgetSemaine liste={liste} budgetSemaineEur={etat.reponse.budgetSemaineEur} />
      {etat.ancienne && (
        <p className="message message--info" role="status">
          Liste enregistrée sur ton téléphone{enLigne ? '' : ' : tes coches partiront au retour du réseau'}.
        </p>
      )}
      {prixEnregistre && <p className="message message--info" role="status">Prix enregistré : ta liste est recalculée.</p>}
      <section className="module courses__plage" aria-label="Plage de dates">
        <label className="champ courses__date">
          <span className="champ__libelle">Du</span>
          <input className="champ__saisie" type="date" value={valeurs.du} onChange={(e) => changerPlage(e.target.value, valeurs.au)} />
        </label>
        <label className="champ courses__date">
          <span className="champ__libelle">Au</span>
          <input className="champ__saisie" type="date" value={valeurs.au} onChange={(e) => changerPlage(valeurs.du, e.target.value)} />
        </label>
        {plageInvalide && <p className="champ__aide courses__aide" role="alert">La date de début doit précéder celle de fin.</p>}
      </section>

      {liste.lignes.length === 0 && <p className="message message--info" role="status">Rien à acheter sur cette période.</p>}

      {RAYONS.map(({ id, titre }) => {
        const lignes = visibles.filter((l) => l.rayon === id);
        if (lignes.length === 0) return null;
        return (
          <section key={id} className="module courses__rayon" aria-labelledby={`rayon-${id}`}>
            <h2 id={`rayon-${id}`} className="courses__titre">{titre}</h2>
            <ul className="courses__lignes">
              {lignes.map((l) => {
                // Ingrédient connu : son prix est un bouton (correction du prix), à côté de la case.
                const corrigeable = ingredients.has(l.ingredientId);
                return (
                  <li key={l.ingredientId} className={corrigeable ? 'courses__ligne prix__article' : 'courses__ligne'}>
                    <label className="courses__etiquette">
                      <input type="checkbox" className="courses__case" checked={coches.has(l.ingredientId)}
                        disabled={listeId === null} onChange={() => basculer(l)} />
                      <span className="courses__corps">
                        <span className="courses__texte">
                          <span className="courses__nom">{l.nom}</span>
                          <span className="courses__quantite secondaire">{quantiteCourses(l, ingredients.get(l.ingredientId))}</span>
                        </span>
                        {!corrigeable && <span className="courses__prix">{euros(l.coutEstimeEur)}</span>}
                      </span>
                    </label>
                    {corrigeable && (
                      <button
                        type="button" className="pilule pilule--fond prix__article-bouton" aria-haspopup="dialog"
                        aria-label={`${euros(l.coutEstimeEur)}, corriger le prix de ${l.nom}`}
                        onClick={() => { setPrixEnregistre(false); setPrixOuvert(l.ingredientId); }}
                      >
                        {euros(l.coutEstimeEur)}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {nbPlacard > 0 && (
        <button type="button" className="pilule pilule--fond pilule--large" aria-pressed={placard} onClick={() => setPlacard((p) => !p)}>
          {placard ? 'Masquer le placard' : 'Afficher le placard'}
        </button>
      )}

      <section className="module courses__total">
        <p className="courses__total-ligne">
          <span>Total estimé</span> <strong>{euros(liste.totalEur)}</strong>
        </p>
        <p className="champ__aide">On achète des paquets entiers : le total dépasse le prix des portions ({euros(liste.totalPortionsEur)}).</p>
      </section>

      {confirmation ? (
        <section className="module" aria-label="Confirmation">
          <p>Les jours du {jourLong(liste.du)} au {jourLong(liste.au)} seront marqués comme approvisionnés : leurs repas ne bougeront plus. Tu confirmes ?</p>
          {echec && <p className="message message--erreur" role="alert">Ça n'a pas marché. Réessaie dans un instant.</p>}
          <div className="actions">
            <button type="button" className="pilule pilule--action pilule--large" disabled={occupe} onClick={() => void courses_faites()}>
              Oui, courses faites
            </button>
            <button type="button" className="pilule pilule--large" disabled={occupe} onClick={() => { setConfirmation(false); setEchec(false); }}>
              Annuler
            </button>
          </div>
        </section>
      ) : (
        <>
          {dejaValidees && <p className="message message--info" role="status">Ces courses sont déjà validées.</p>}
          {!enLigne && <p className="champ__aide">Il faut du réseau pour valider les courses.</p>}
          <button type="button" className="pilule pilule--action pilule--large" disabled={occupe || !enLigne || listeId === null}
            onClick={() => { setDejaValidees(false); setConfirmation(true); }}>
            Courses faites
          </button>
        </>
      )}

      {ingredientPrix && (
        <FeuillePrix ingredient={ingredientPrix} prixActuel={prixCorriges[ingredientPrix.id] ?? ingredientPrix.prix} surFini={finirPrix} />
      )}
    </main>
  );
}
