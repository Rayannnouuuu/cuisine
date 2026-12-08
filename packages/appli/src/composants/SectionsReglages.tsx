/**
 * Sections du formulaire de réglages, communes au premier lancement (une étape chacune) et à l'écran Réglages
 * (toutes à la suite). Chaque section reçoit le formulaire, une fonction de mise à jour et les erreurs du serveur.
 */
import { CRENEAUX, FAMILLES, MATERIELS } from '@cuisine/core';
import type { Activite, Creneau, Materiel, Objectif, Regime, Sexe } from '@cuisine/core';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { euros, kcal, NOMS_CRENEAUX } from '../affichage.ts';
import { chargerIngredients } from '../ingredients.ts';
import type { IngredientCourt } from '../ingredients.ts';
import {
  besoinDuFormulaire, budgetDuJour, CUISINES, JOURS_SEMAINE, LIBELLES_ACTIVITE, LIBELLES_CUISINES, LIBELLES_FAMILLES,
  LIBELLES_MATERIEL, LIBELLES_OBJECTIF, LIBELLES_REGIME, LIBELLES_SEXE,
} from '../reglages.ts';
import type { CleErreur, Erreurs, Formulaire } from '../reglages.ts';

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

function Nombre(
  { id, libelle, valeur, surChangement, aide, cle, erreurs, pas }: {
    id: string; libelle: string; valeur: string; surChangement: (v: string) => void; aide?: string; cle?: CleErreur;
    erreurs?: Erreurs; pas?: boolean;
  },
) {
  const messages = cle ? erreurs?.[cle] : undefined;
  const idMsg = cle ? idErreur(id, cle) : undefined;
  return (
    <Champ id={id} libelle={libelle} {...(aide ? { aide } : {})} erreur={idMsg ? <Erreur id={idMsg} messages={messages} /> : null}>
      <input
        id={id} className="champ__saisie" inputMode={pas ? 'numeric' : 'decimal'} autoComplete="off" value={valeur}
        aria-invalid={messages && messages.length > 0 ? true : undefined}
        aria-describedby={messages && messages.length > 0 ? idMsg : undefined}
        onChange={(ev) => surChangement(ev.target.value)}
      />
    </Champ>
  );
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

export function SectionBudgets({ f, maj, erreurs }: ProprietesSection) {
  const base = useId();
  return (
    <div className="formulaire">
      {CRENEAUX.map((c) => (
        <Nombre
          key={c} id={`${base}-${c}`} libelle={`${nomCreneau(c)} (€ par repas)`} valeur={f.budgets[c]}
          surChangement={(v) => maj({ budgets: { ...f.budgets, [c]: v } })}
        />
      ))}
      <p className="message message--info">Budget du jour : <strong>{euros(budgetDuJour(f))}</strong></p>
      <Erreur id={idErreur(base, 'budgets')} messages={erreurs.budgets} />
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
