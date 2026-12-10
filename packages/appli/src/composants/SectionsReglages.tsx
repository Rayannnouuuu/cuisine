/**
 * Sections du formulaire de réglages, communes au premier lancement (une étape chacune) et à l'écran Réglages
 * (toutes à la suite). Chaque section reçoit le formulaire, une fonction de mise à jour et les erreurs du serveur.
 */
import { CRENEAUX, FAMILLES, MATERIELS } from '@cuisine/core';
import type { Activite, Creneau, Materiel, Objectif, Regime, Sexe } from '@cuisine/core';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { kcal, NB, nombre, NOMS_CRENEAUX } from '../affichage.ts';
import { chargerIngredients } from '../ingredients.ts';
import type { IngredientCourt } from '../ingredients.ts';
import {
  besoinDuFormulaire, BUDGET_SEMAINE, CONSERVATION, CUISINES, DEFICIT, JOURS_SEMAINE, LIBELLES_ACTIVITE, LIBELLES_CUISINES,
  LIBELLES_FAMILLES, LIBELLES_MATERIEL, LIBELLES_OBJECTIF, LIBELLES_REGIME, LIBELLES_SEXE, lireNombre, PART_MAX_PCT,
  PORTIONS, totalRepartition,
} from '../reglages.ts';
import type { CleErreur, Erreurs, Formulaire } from '../reglages.ts';
import '../styles/reglages-complets.css';

export interface ProprietesSection {
  f: Formulaire;
  maj: (partiel: Partial<Formulaire>) => void;
  erreurs: Erreurs;
}

const majuscule = (s: string): string => s.charAt(0).toLocaleUpperCase('fr-FR') + s.slice(1);
const nomCreneau = (c: Creneau): string => majuscule(NOMS_CRENEAUX[c]);

/** Messages d'erreur d'un champ ou d'une étape : un seul `role="alert"`, relié au champ par `aria-describedby`. */
function Erreur({ id, messages }: { id: string; messages: string[] | undefined }) {
  if (!messages || messages.length === 0) return null;
  return (
    <div id={id} className="message message--erreur" role="alert">
      {messages.map((m) => <p key={m}>{m}</p>)}
    </div>
  );
}
const idErreur = (base: string, cle: CleErreur): string => `${base}-erreur-${cle}`;

function Champ(
  { id, libelle, aide, erreur, children }: { id: string; libelle: string; aide?: string; erreur?: ReactNode; children: ReactNode },
) {
  return (
    <div className="champ">
      <label className="champ__libelle" htmlFor={id}>{libelle}</label>
      {children}
      {aide && <p className="champ__aide">{aide}</p>}
      {erreur}
    </div>
  );
}

/**
 * Champ numérique. `cle` : ses propres erreurs, affichées dessous. `section` : une erreur commune à plusieurs champs
 * (la répartition), affichée ailleurs, à laquelle le champ est relié quand il n'a pas d'erreur propre.
 */
function Nombre(
  { id, libelle, valeur, surChangement, aide, cle, erreurs, pas, section }: {
    id: string; libelle: string; valeur: string; surChangement: (v: string) => void; aide?: string | undefined; cle?: CleErreur;
    erreurs?: Erreurs; pas?: boolean; section?: { id: string; messages: string[] | undefined };
  },
) {
  const messages = cle ? erreurs?.[cle] : undefined;
  const idMsg = cle ? idErreur(id, cle) : undefined;
  const propres = messages !== undefined && messages.length > 0;
  const commune = section?.messages !== undefined && section.messages.length > 0;
  return (
    <Champ id={id} libelle={libelle} {...(aide ? { aide } : {})} erreur={idMsg ? <Erreur id={idMsg} messages={messages} /> : null}>
      <input
        id={id} className="champ__saisie" inputMode={pas ? 'numeric' : 'decimal'} autoComplete="off" value={valeur}
        aria-invalid={propres || commune ? true : undefined}
        aria-describedby={propres ? idMsg : commune ? section.id : undefined}
        onChange={(ev) => surChangement(ev.target.value)}
      />
    </Champ>
  );
}

/** « 25 % », « 12,5 % » : un pourcentage saisi, sans décimale inutile. */
function pourcentage(n: number): string {
  const decimales = Number.isInteger(n) ? 0 : Number.isInteger(n * 10) ? 1 : 2;
  return `${nombre(n, decimales)}${NB}%`;
}

function Choix<T extends string>(
  { id, libelle, valeur, options, surChangement }: {
    id: string; libelle: string; valeur: T; options: Record<T, string>; surChangement: (v: T) => void;
  },
) {
  return (
    <Champ id={id} libelle={libelle}>
      <select id={id} className="champ__saisie" value={valeur} onChange={(ev) => surChangement(ev.target.value as T)}>
        {(Object.keys(options) as T[]).map((k) => <option key={k} value={k}>{options[k]}</option>)}
      </select>
    </Champ>
  );
}

/** Cases à cocher d'une liste (familles, cuisines, matériel, jours) : chaque case garde 44 px de haut. */
function Cases<T extends string | number>(
  { legende, valeurs, choisies, libelle, surChangement, aide }: {
    legende: string; valeurs: readonly T[]; choisies: readonly T[]; libelle: (v: T) => string;
    surChangement: (v: T[]) => void; aide?: string;
  },
) {
  return (
    <fieldset className="groupe">
      <legend className="champ__libelle">{legende}</legend>
      {aide && <p className="champ__aide">{aide}</p>}
      <div className="cases">
        {valeurs.map((v) => {
          const coche = choisies.includes(v);
          return (
            <label key={String(v)} className={coche ? 'case case--cochee' : 'case'}>
              <input
                type="checkbox" checked={coche}
                onChange={() => surChangement(coche ? choisies.filter((c) => c !== v) : [...valeurs.filter((c) => c === v || choisies.includes(c))])}
              />
              <span>{libelle(v)}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

// ---------------------------------------------------------------------------------------------------------------

export function SectionProfil({ f, maj, erreurs }: ProprietesSection) {
  const base = useId();
  const besoin = besoinDuFormulaire(f);
  return (
    <div className="formulaire">
      <Choix id={`${base}-sexe`} libelle="Sexe" valeur={f.sexe} options={LIBELLES_SEXE as Record<Sexe, string>} surChangement={(sexe) => maj({ sexe })} />
      <Nombre id={`${base}-age`} libelle="Âge" valeur={f.age} pas cle="age" erreurs={erreurs} surChangement={(age) => maj({ age })} />
      <Nombre id={`${base}-taille`} libelle="Taille (cm)" valeur={f.tailleCm} pas cle="taille" erreurs={erreurs} surChangement={(tailleCm) => maj({ tailleCm })} />
      <Nombre id={`${base}-poids`} libelle="Poids (kg)" valeur={f.poidsKg} cle="poids" erreurs={erreurs} surChangement={(poidsKg) => maj({ poidsKg })} />
      <Choix id={`${base}-activite`} libelle="Activité" valeur={f.activite} options={LIBELLES_ACTIVITE as Record<Activite, string>} surChangement={(activite) => maj({ activite })} />
      <Choix id={`${base}-objectif`} libelle="Objectif" valeur={f.objectif} options={LIBELLES_OBJECTIF as Record<Objectif, string>} surChangement={(objectif) => maj({ objectif })} />
      {besoin && (
        <p className="message message--info">
          {besoin.manuel ? 'Ta cible : ' : 'Ton besoin estimé : '}<strong>{kcal(besoin.cible)}</strong> par jour.
          {besoin.manuel && <> Le calcul donnerait {kcal(besoin.calcule)}.</>}
        </p>
      )}
      <Nombre
        id={`${base}-cible`} libelle="Ta propre cible (kcal par jour, facultatif)" valeur={f.cible} pas cle="cible" erreurs={erreurs}
        aide="Laisse vide pour utiliser le besoin estimé."
        surChangement={(cible) => maj({ cible })}
      />
      <Erreur id={idErreur(base, 'profil')} messages={erreurs.profil} />
    </div>
  );
}

/** Rythme de perte : seulement quand l'objectif est de perdre du poids. */
export function SectionRythme({ f, maj, erreurs }: ProprietesSection) {
  const base = useId();
  if (f.objectif !== 'perte') return null;
  return (
    <div className="formulaire">
      <Nombre
        id={`${base}-rythme`} libelle="Rythme de perte (%)" pas valeur={f.deficitPct} cle="rythme" erreurs={erreurs}
        aide={`Ce que tu manges en moins que ta dépense estimée : de ${DEFICIT.min} à ${DEFICIT.max}${NB}%, ${DEFICIT.defaut}${NB}% par défaut. Sans effet si tu fixes ta propre cible.`}
        surChangement={(deficitPct) => maj({ deficitPct })}
      />
    </div>
  );
}

/** Part de chaque repas dans les calories du jour, avec la somme en direct. */
export function SectionRepartition({ f, maj, erreurs }: ProprietesSection) {
  const base = useId();
  const idMessages = idErreur(base, 'repartition');
  const total = totalRepartition(f);
  const ecart = Math.round((100 - total) * 1e6) / 1e6;
  return (
    <div className="formulaire">
      <p className="champ__aide">
        La part de chaque repas dans tes calories du jour, {PART_MAX_PCT}{NB}% au plus pour un repas. Une part à 0{NB}% le
        retire de tes journées.
      </p>
      <div className="reglages__grille">
        {CRENEAUX.map((c) => (
          <Nombre
            key={c} id={`${base}-${c}`} libelle={`${nomCreneau(c)} (%)`} pas valeur={f.repartition[c]}
            aide={lireNombre(f.repartition[c]) === 0 ? 'Désactivé : ce repas ne sera plus proposé.' : undefined}
            section={{ id: idMessages, messages: erreurs.repartition }}
            surChangement={(v) => maj({ repartition: { ...f.repartition, [c]: v } })}
          />
        ))}
      </div>
      <p className="repartition__total" aria-live="polite">
        {`Total : ${pourcentage(total)}`}
        {ecart !== 0 && (
          <span className="repartition__ecart">{ecart > 0 ? ` · il manque ${pourcentage(ecart)}` : ` · ${pourcentage(-ecart)} de trop`}</span>
        )}
      </p>
      <Erreur id={idMessages} messages={erreurs.repartition} />
    </div>
  );
}

/** Budget courses de la semaine : il remplace les budgets par repas (le planificateur en déduit ceux des repas). */
export function SectionBudgets({ f, maj, erreurs }: ProprietesSection) {
  const base = useId();
  return (
    <div className="formulaire">
      <Nombre
        id={`${base}-semaine`} libelle="Budget courses par semaine (€)" valeur={f.budgetSemaine} cle="budgets" erreurs={erreurs}
        aide={`Ce que tu comptes payer en caisse pour 7 jours de repas, sans les produits du placard (épices, huile…). De ${BUDGET_SEMAINE.min} à ${nombre(BUDGET_SEMAINE.max)}${NB}€.`}
        surChangement={(budgetSemaine) => maj({ budgetSemaine })}
      />
    </div>
  );
}

/** Recherche dans les ingrédients de la référence ; les choix s'affichent en puces qu'on retire d'un tapotement. */
function ChoixIngredients(
  { legende, ids, tous, autres, surChangement }: {
    legende: string; ids: string[]; tous: IngredientCourt[]; autres: string[]; surChangement: (v: string[]) => void;
  },
) {
  const idChamp = useId();
  const [recherche, setRecherche] = useState('');
  const normaliser = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr-FR');
  const terme = normaliser(recherche.trim());
  const trouves = terme === ''
    ? []
    : tous.filter((i) => !ids.includes(i.id) && !autres.includes(i.id) && normaliser(i.nom).includes(terme)).slice(0, 6);
  const nom = (id: string): string => tous.find((i) => i.id === id)?.nom ?? id;
  return (
    <fieldset className="groupe">
      <legend className="champ__libelle">{legende}</legend>
      {ids.length > 0 && (
        <ul className="puces puces--liste">
          {ids.map((id) => (
            <li key={id}>
              <button type="button" className="puce puce--bouton" onClick={() => surChangement(ids.filter((x) => x !== id))}>
                {nom(id)}<span className="puce__retrait" aria-hidden="true"> ×</span>
                <span className="sr-seul">, retirer</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="champ">
        <label className="champ__libelle champ__libelle--discret" htmlFor={idChamp}>Chercher un aliment</label>
        <input
          id={idChamp} className="champ__saisie" type="search" autoComplete="off" autoCapitalize="none"
          value={recherche} onChange={(ev) => setRecherche(ev.target.value)}
          onKeyDown={(ev) => { if (ev.key === 'Enter') ev.preventDefault(); }}
        />
      </div>
      {trouves.length > 0 && (
        <ul className="resultats">
          {trouves.map((i) => (
            <li key={i.id}>
              <button
                type="button" className="pilule pilule--fond pilule--large"
                onClick={() => { surChangement([...ids, i.id]); setRecherche(''); }}
              >
                Ajouter {i.nom}
              </button>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

export function SectionGouts({ f, maj, erreurs }: ProprietesSection) {
  const base = useId();
  const [tous, setTous] = useState<IngredientCourt[]>([]);
  const [horsLigne, setHorsLigne] = useState(false);
  useEffect(() => {
    let actif = true;
    chargerIngredients().then((liste) => { if (actif) setTous(liste); }, () => { if (actif) setHorsLigne(true); });
    return () => { actif = false; };
  }, []);
  return (
    <div className="formulaire">
      <Choix id={`${base}-regime`} libelle="Régime" valeur={f.regime} options={LIBELLES_REGIME as Record<Regime, string>} surChangement={(regime) => maj({ regime })} />
      <Cases
        legende="Familles d'aliments à exclure (allergies, interdits)" valeurs={FAMILLES} choisies={f.famillesExclues}
        libelle={(v) => LIBELLES_FAMILLES[v] ?? v} surChangement={(famillesExclues) => maj({ famillesExclues })}
      />
      <ChoixIngredients
        legende="Aliments refusés" ids={f.ingredientsExclus} tous={tous} autres={f.ingredientsAimes}
        surChangement={(ingredientsExclus) => maj({ ingredientsExclus })}
      />
      <ChoixIngredients
        legende="Aliments aimés" ids={f.ingredientsAimes} tous={tous} autres={f.ingredientsExclus}
        surChangement={(ingredientsAimes) => maj({ ingredientsAimes })}
      />
      {horsLigne && <p className="champ__aide">La recherche d'aliments demande du réseau : tu pourras la faire plus tard dans Réglages.</p>}
      <Cases
        legende="Cuisines préférées" valeurs={CUISINES} choisies={f.cuisinesPreferees}
        libelle={(v) => LIBELLES_CUISINES[v] ?? v} surChangement={(cuisinesPreferees) => maj({ cuisinesPreferees })}
      />
      <Erreur id={idErreur(base, 'gouts')} messages={erreurs.gouts} />
    </div>
  );
}

export function SectionTemps({ f, maj, erreurs }: ProprietesSection) {
  const base = useId();
  return (
    <div className="formulaire">
      {(['semaine', 'weekend'] as const).map((saison) => (
        <fieldset key={saison} className="groupe">
          <legend className="champ__libelle">{saison === 'semaine' ? 'Temps maximal en semaine (minutes)' : 'Temps maximal le week-end (minutes)'}</legend>
          {CRENEAUX.map((c) => (
            <Nombre
              key={c} id={`${base}-${saison}-${c}`} pas
              libelle={`${nomCreneau(c)}, ${saison === 'semaine' ? 'en semaine' : 'le week-end'}`}
              valeur={f.temps[saison][c]}
              surChangement={(v) => maj({ temps: { ...f.temps, [saison]: { ...f.temps[saison], [c]: v } } })}
            />
          ))}
        </fieldset>
      ))}
      <Erreur id={idErreur(base, 'temps')} messages={erreurs.temps} />
    </div>
  );
}

export function SectionMateriel({ f, maj, erreurs }: ProprietesSection) {
  const base = useId();
  return (
    <div className="formulaire">
      <Cases
        legende="Ton matériel" valeurs={MATERIELS} choisies={f.materiel} libelle={(m: Materiel) => LIBELLES_MATERIEL[m]}
        surChangement={(materiel) => maj({ materiel })}
      />
      <Cases
        legende="Jours de déjeuner à emporter" valeurs={JOURS_SEMAINE.map((j) => j.jour)} choisies={f.joursDejeunerEmporte}
        libelle={(j) => JOURS_SEMAINE.find((x) => x.jour === j)?.nom ?? String(j)}
        aide="Ces jours-là, le déjeuner est choisi parmi des plats qui se transportent."
        surChangement={(joursDejeunerEmporte) => maj({ joursDejeunerEmporte })}
      />
      <Erreur id={idErreur(base, 'materiel')} messages={erreurs.materiel} />
    </div>
  );
}

/** Restes : cuisiner plusieurs portions d'un coup, combien, et combien de jours elles se gardent. */
export function SectionRestes({ f, maj, erreurs }: ProprietesSection) {
  const base = useId();
  return (
    <div className="formulaire">
      <label className={f.restesActif ? 'case case--cochee' : 'case'}>
        <input type="checkbox" checked={f.restesActif} onChange={() => maj({ restesActif: !f.restesActif })} />
        <span>Cuisiner plusieurs portions et manger les restes</span>
      </label>
      <Nombre
        id={`${base}-portions`} libelle="Portions par cuisson" pas valeur={f.portionsParCuisson} cle="portions" erreurs={erreurs}
        aide={`De ${PORTIONS.min} à ${PORTIONS.max} : tu cuisines une fois, tu manges plusieurs fois.`}
        surChangement={(portionsParCuisson) => maj({ portionsParCuisson })}
      />
      <Nombre
        id={`${base}-conservation`} libelle="Conservation des restes (jours)" pas valeur={f.conservationMaxJours} cle="conservation"
        erreurs={erreurs}
        aide={`De ${CONSERVATION.min} à ${CONSERVATION.max} jours au réfrigérateur. Un reste ne revient jamais le lendemain, `
          + `au plus tôt le surlendemain : avec ${CONSERVATION.min} jour, il n'y a pas de restes.`}
        surChangement={(conservationMaxJours) => maj({ conservationMaxJours })}
      />
      <Erreur id={idErreur(base, 'restes')} messages={erreurs.restes} />
    </div>
  );
}

/** Variété : combien de jours avant de revoir un même plat, et un favori. */
export function SectionVariete({ f, maj, erreurs }: ProprietesSection) {
  const base = useId();
  return (
    <div className="formulaire">
      <Nombre
        id={`${base}-plat`} libelle="Jours avant de revoir un plat" pas valeur={f.varieteJours} cle="varieteJours" erreurs={erreurs}
        aide="Au moins 1 jour."
        surChangement={(varieteJours) => maj({ varieteJours })}
      />
      <Nombre
        id={`${base}-favori`} libelle="Jours avant de revoir un favori" pas valeur={f.varieteJoursFavori} cle="varieteFavori"
        erreurs={erreurs} aide="Au moins 1 jour : un favori peut revenir plus souvent que les autres plats."
        surChangement={(varieteJoursFavori) => maj({ varieteJoursFavori })}
      />
    </div>
  );
}

export function SectionHeures({ f, maj, erreurs }: ProprietesSection) {
  const base = useId();
  return (
    <div className="formulaire">
      <Champ id={`${base}-notification`} libelle="Heure de la notification du matin">
        <input
          id={`${base}-notification`} className="champ__saisie" type="time" value={f.heureNotification}
          onChange={(ev) => maj({ heureNotification: ev.target.value })}
        />
      </Champ>
      <label className={f.notificationsActives ? 'case case--cochee' : 'case'}>
        <input type="checkbox" checked={f.notificationsActives} onChange={() => maj({ notificationsActives: !f.notificationsActives })} />
        <span>Recevoir la notification du matin</span>
      </label>
      {CRENEAUX.map((c) => (
        <Champ key={c} id={`${base}-${c}`} libelle={`Heure du ${NOMS_CRENEAUX[c]}`}>
          <input
            id={`${base}-${c}`} className="champ__saisie" type="time" value={f.heuresRepas[c]}
            onChange={(ev) => maj({ heuresRepas: { ...f.heuresRepas, [c]: ev.target.value } })}
          />
        </Champ>
      ))}
      <Erreur id={idErreur(base, 'heures')} messages={erreurs.heures} />
    </div>
  );
}
