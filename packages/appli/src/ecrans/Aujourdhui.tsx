import { CRENEAUX, jourSemaine } from '@cuisine/core';
import type { Creneau, RepasPlanifie } from '@cuisine/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { NB, avertissement, dateLongue, euros, kcal, kcalEcarts, majuscule, nombre, prochainRepas, quantite, totauxDuJour } from '../affichage.ts';
import { appelerCuisine, ErreurApi } from '../api.ts';
import type { ActionCuisine, ReponsePlan } from '../api.ts';
import { useEnLigne } from '../composants/BandeauHorsLigne.tsx';
import { EnTete } from '../composants/EnTete.tsx';
import { QuestionFringale } from '../composants/QuestionFringale.tsx';
import { Feuille, FeuilleActions } from '../composants/FeuilleActions.tsx';
import { FeuilleEcart } from '../composants/FeuilleEcart.tsx';
import { ModuleRepas } from '../composants/ModuleRepas.tsx';
import type { TailleModule } from '../composants/ModuleRepas.tsx';
import { HEURES_REPAS, dateLocale, minutes, repasPasse } from '../horloge.ts';
import { chargerReference } from '../reference.ts';
import type { ReferenceChargee } from '../reference.ts';
import type { JourStocke, SuiviJour } from '../types.ts';
import { ajouterJours, KCAL_ECART } from '@cuisine/core';
import type { MomentFringale } from '@cuisine/core';
import '../styles/suivi-jour.css';

const FORMAT_COURT = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
const dateCourte = (iso: string): string => FORMAT_COURT.format(new Date(`${iso}T00:00:00Z`));
const REFERENCE_INDISPONIBLE = 'Les détails des recettes ne sont pas disponibles pour le moment.';

/** Texte d'une erreur d'action ; undefined pour un 401 (l'appli revient seule à la connexion). */
function texteErreur(e: unknown): string | undefined {
  if (!(e instanceof ErreurApi)) return 'Le serveur ne répond pas comme prévu. Réessaie dans un instant.';
  if (e.statut === 401) return undefined;
  switch (e.code) {
    case 'hors_ligne': return 'Il faut du réseau pour ça';
    case 'jour_passe': return 'Ce jour est passé : il ne peut plus changer.';
    case 'jour_hors_horizon': return "Ce jour est au-delà de ton horizon de planification : il n'est pas encore modifiable.";
    case 'repas_absent': return "Ce repas n'existe plus dans ton plan : il vient d'être remis à jour.";
    case 'conflit': return 'Le plan a changé pendant ton action : réessaie.';
    case 'requete_invalide': return "Ta demande n'a pas été comprise par le serveur. Réessaie, ou relance l'appli.";
    case 'profil_absent': return "Ton profil n'est pas encore enregistré : termine d'abord le premier lancement.";
    default: return 'Le serveur ne répond pas comme prévu. Réessaie dans un instant.';
  }
}

interface Messages { erreur?: string; info?: string; avertissements: string[]; achats: string[] }
const AUCUN: Messages = { avertissements: [], achats: [] };

type Ouverte = { type: 'repas'; date: string; creneau: Creneau } | { type: 'regenerer'; date: string } | { type: 'ecart' };

/** Rang d'un reste parmi les restes de sa préparation encore dans le plan : « 1/2 », « 2/2 ». */
function rangReste(jours: JourStocke[], r: RepasPlanifie): { k: number; n: number } | undefined {
  if (r.origine !== 'reste' || r.preparationId === undefined) return undefined;
  const lot = jours.flatMap((j) => j.plan.repas)
    .filter((m) => m.origine === 'reste' && m.preparationId === r.preparationId)
    .sort((a, b) => a.date.localeCompare(b.date) || CRENEAUX.indexOf(a.creneau) - CRENEAUX.indexOf(b.creneau));
  const k = lot.findIndex((m) => m.date === r.date && m.creneau === r.creneau) + 1;
  return k > 0 ? { k, n: lot.length } : undefined;
}

const humaniser = (id: string): string => majuscule(id.replaceAll('_', ' '));

function Resume({ jour, repartition, suivi }: { jour: JourStocke; repartition?: Readonly<Record<Creneau, number>>; suivi?: SuiviJour }) {
  const t = totauxDuJour(jour, repartition);
  // Les écarts « J'ai craqué » du jour comptent dans le total d'aujourd'hui.
  if (suivi && jour.date === suivi.aujourdhui) t.kcal += kcalEcarts(suivi.ecarts);
  const cible = jour.plan.cibles.cibleJourKcal;
  const ecart = Math.round(t.kcal - cible);
  const notable = !t.incomplet && cible > 0 && Math.abs(ecart) / cible > 0.05;
  return (
    <section className="resume" aria-label="Résumé de la journée">
      <div className="resume__case"><span className="resume__valeur">{`≈${NB}${nombre(t.kcal)}`}</span><span className="resume__unite">kcal</span></div>
      <div className="resume__case"><span className="resume__valeur">{euros(t.cout)}</span><span className="resume__unite">budget</span></div>
      {suivi && jour.date === suivi.aujourdhui ? (
        <div className="resume__case" aria-label={`Protéines ≈${NB}${nombre(t.proteines)} / ${nombre(suivi.objectifProteinesG)}${NB}g`}>
          <span className="resume__valeur">{`≈${NB}${nombre(t.proteines)} / ${nombre(suivi.objectifProteinesG)}${NB}g`}</span>
          <span className="resume__unite">protéines</span>
        </div>
      ) : (
        <div className="resume__case"><span className="resume__valeur">{`${nombre(t.proteines)}${NB}g`}</span><span className="resume__unite">protéines</span></div>
      )}
      <div className="resume__case"><span className="resume__valeur">{`${nombre(t.fibres)}${NB}g`}</span><span className="resume__unite">fibres</span></div>
      {t.incomplet && <p className="resume__ecart">kcal non précisées pour un repas mangé ailleurs : pas d'écart calculé</p>}
      {notable && (
        <p className="resume__ecart">{kcal(Math.abs(ecart))} {ecart > 0 ? 'au-dessus de' : 'en dessous de'} ta cible</p>
      )}
    </section>
  );
}

function Retours({ messages, nomIngredient }: { messages: Messages; nomIngredient: (id: string) => string }) {
  const { erreur, info, avertissements, achats } = messages;
  if (!erreur && !info && avertissements.length === 0 && achats.length === 0) return null;
  return (
    <div className="messages">
      {erreur && <p className="message message--erreur" role="alert">{erreur}</p>}
      {info && <p className="message message--info" role="status">{info}</p>}
      {(avertissements.length > 0 || achats.length > 0) && (
        <div className="message message--info" role="status">
          {avertissements.map((a) => <p key={a}>{avertissement(a)}</p>)}
          {achats.length > 0 && <p>À acheter en plus : {achats.map(nomIngredient).join(', ')}.</p>}
        </div>
      )}
    </div>
  );
}

/**
 * Gestes du jour : la question de fringale (celle d'aujourd'hui à partir de l'heure du dîner, sinon celle d'hier si elle
 * n'a pas de réponse), « J'ai craqué » et les écarts du jour, que « Annuler » retire.
 */
function SuiviDuJour({ suivi, aujourdhui, maintenant, heureDiner, inactif, surFringale, surCraque, surAnnuler }: {
  suivi: SuiviJour; aujourdhui: string; maintenant: Date; heureDiner: string; inactif: boolean;
  surFringale: (date: string, moments: MomentFringale[]) => void; surCraque: () => void; surAnnuler: (id: string) => void;
}) {
  const hier = ajouterJours(aujourdhui, -1);
  const apresDiner = maintenant.getHours() * 60 + maintenant.getMinutes() >= minutes(heureDiner);
  const duJour = suivi.fringales.find((f) => f.date === aujourdhui);
  const dHier = suivi.fringales.find((f) => f.date === hier);
  const question = apresDiner || duJour ? { date: aujourdhui, quand: "aujourd'hui" as const, reponse: duJour }
    : dHier ? undefined : { date: hier, quand: 'hier' as const, reponse: undefined };
  return (
    <>
      {question && (
        <QuestionFringale
          key={question.date} quand={question.quand} reponse={question.reponse} inactif={inactif}
          surReponse={(moments) => surFringale(question.date, moments)}
        />
      )}
      {suivi.ecarts.length > 0 && (
        <ul className="suivi__ecarts" aria-label="Écarts du jour">
          {suivi.ecarts.map((e) => (
            <li key={e.id} className="suivi__ecart">
              <span>Écart {e.taille} · {kcal(KCAL_ECART[e.taille])}</span>
              <button type="button" className="pilule pilule--fond" disabled={inactif} aria-label={`Annuler l'écart ${e.taille}`}
                onClick={() => surAnnuler(e.id)}>Annuler</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="pilule pilule--fond pilule--large" disabled={inactif} onClick={surCraque}>J'ai craqué</button>
    </>
  );
}

interface ProprietesAujourdhui {
  /** La dernière réponse du serveur. */
  plan: ReponsePlan;
  /** À appeler avec la réponse de chaque action : le plan est remplacé. */
  surPlan: (r: ReponsePlan) => void;
  /** Ouvre la fiche d'un repas (Task 6). Absent : « Voir la recette » n'est pas proposé. */
  ouvrirRecette?: (date: string, creneau: Creneau) => void;
  /** Jours de la semaine (0 = dimanche) où le déjeuner est emporté : ils portent la puce « À emporter ». */
  joursDejeunerEmporte?: number[];
  /** Heures des repas réglées dans Réglages ; absent : celles par défaut. */
  heuresRepas?: Readonly<Record<Creneau, string>>;
  /** Répartition des kcal du jour entre les repas, en % (`profil.repartition`) : sert aux repas mangés ailleurs sans kcal. */
  repartition?: Readonly<Record<Creneau, number>>;
  /** Phrase sous le titre : le plan vient du téléphone et n'a pas pu être remis à jour (voir `planGarde`). */
  note?: string;
}

/**
 * Écran du jour : résumé, repas (le prochain en grand), jours suivants, actions sur un repas et sur la journée.
 * Un drapeau synchrone (`enCours`) laisse passer un seul appel à la fois : un double tapotement ne part jamais deux fois.
 */
export function Aujourdhui({ plan, surPlan, ouvrirRecette, joursDejeunerEmporte = [], heuresRepas = HEURES_REPAS, repartition, note }: ProprietesAujourdhui) {
  const enLigne = useEnLigne();
  const [reference, setReference] = useState<ReferenceChargee | null>(null);
  const [referenceEchec, setReferenceEchec] = useState(false);
  const [choisi, setChoisi] = useState<string | null>(() => new URLSearchParams(window.location.search).get('jour'));
  const [ouverte, setOuverte] = useState<Ouverte | null>(null);
  const [messages, setMessages] = useState<Messages>(AUCUN);
  const [occupe, setOccupe] = useState(false);
  /** Avis envoyés depuis la feuille, par recette : ses pouces restent désactivés (le serveur ne dédoublonne pas). */
  const [avis, setAvis] = useState<Readonly<Record<string, 'like' | 'dislike'>>>({});
  const enCours = useRef(false);

  useEffect(() => {
    let actif = true;
    chargerReference().then(
      (r) => { if (actif) setReference(r); },
      () => { if (actif) setReferenceEchec(true); },
    );
    return () => { actif = false; };
  }, []);

  // Horloge vivante : un rendu par minute et au retour au premier plan (date du jour, prochain repas, « Réactiver »).
  const [, setBattement] = useState(0);
  useEffect(() => {
    const battre = () => setBattement((n) => n + 1);
    const minuterie = setInterval(battre, 60_000);
    const surVisibilite = () => { if (document.visibilityState !== 'hidden') battre(); };
    document.addEventListener('visibilitychange', surVisibilite);
    return () => {
      clearInterval(minuterie);
      document.removeEventListener('visibilitychange', surVisibilite);
    };
  }, []);

  const maintenant = new Date();
  const aujourdhui = dateLocale(maintenant);
  const jour = plan.jours.find((j) => j.date === choisi) ?? plan.jours.find((j) => j.date === aujourdhui) ?? plan.jours[0];
  const estAujourdhui = jour === undefined || jour.date === aujourdhui;

  /** Lance une action ; vrai si le serveur l'a acceptée. */
  const agir = useCallback(async (a: ActionCuisine, options: { fermer?: boolean; info?: string } = {}): Promise<boolean> => {
    if (enCours.current) return false;
    enCours.current = true;
    setOccupe(true);
    setMessages(AUCUN);
    try {
      const r = await appelerCuisine<ReponsePlan>(a);
      surPlan(r);
      setMessages({ info: options.info, avertissements: r.avertissements, achats: r.achatsEnPlus });
      if (options.fermer ?? true) setOuverte(null);
      return true;
    } catch (e) {
      let erreur = texteErreur(e);
      if (e instanceof ErreurApi && e.code === 'repas_absent') {
        // Le plan affiché est périmé : on le recharge pour de bon.
        try { surPlan(await appelerCuisine<ReponsePlan>({ action: 'assurer' })); } catch { erreur = "Ce repas n'existe plus dans ton plan. Ferme et rouvre l'appli pour le mettre à jour."; }
      }
      setMessages({ ...AUCUN, erreur });
      if (e instanceof ErreurApi && e.code === 'repas_absent') setOuverte(null);
      return false;
    } finally {
      enCours.current = false;
      setOccupe(false);
    }
  }, [surPlan]);

  const nomIngredient = (id: string): string => reference?.ingredients.get(id)?.nom ?? humaniser(id);
  const retours = <Retours messages={messages} nomIngredient={nomIngredient} />;

  const nomRecette = (id: string): string =>
    reference?.recettes.get(id)?.nom ?? (referenceEchec ? humaniser(id) : 'Chargement…');

  function texteAccompagnement(r: RepasPlanifie): string | undefined {
    const acc = r.accompagnement;
    const ing = acc && reference?.ingredients.get(acc.ingredientId);
    if (!acc || !ing) return undefined;
    const q = quantite({ ingredientId: acc.ingredientId, quantite: acc.quantite, unite: acc.unite, ajustable: false }, ing, 1);
    if (acc.unite === 'unite') return `+ ${q}`;
    const nom = (reference?.accompagnements.get(acc.id)?.nom ?? ing.nom).toLocaleLowerCase('fr-FR');
    return `+ ${q} ${/^[aeiouyhéèêàâîôûœ]/.test(nom) ? "d'" : 'de '}${nom}`;
  }

  function pucesDe(r: RepasPlanifie): string[] {
    const puces: string[] = [];
    const reste = rangReste(plan.jours, r);
    if (reste) puces.push(`Reste · ${reste.k}/${reste.n}`);
    if (r.creneau === 'dejeuner' && joursDejeunerEmporte.includes(jourSemaine(r.date))) puces.push('À emporter');
    return puces;
  }

  // Le prochain repas : aujourd'hui seulement, le premier repas prévu dont l'heure plus 60 minutes n'est pas passée.
  const prochain = jour && estAujourdhui ? prochainRepas(jour, maintenant, heuresRepas) : undefined;
  const repasOrdonnes = jour
    ? [...jour.plan.repas].sort((a, b) => CRENEAUX.indexOf(a.creneau) - CRENEAUX.indexOf(b.creneau))
    : [];
  const aAfficher = prochain ? [prochain, ...repasOrdonnes.filter((r) => r !== prochain)] : repasOrdonnes;
  const taille = (r: RepasPlanifie): TailleModule =>
    r === prochain ? 'grand' : r.creneau === 'dejeuner' || r.creneau === 'diner' ? 'large' : 'petit';

  const repasOuvert = ouverte?.type === 'repas' && jour
    ? jour.plan.repas.find((r) => r.date === ouverte.date && r.creneau === ouverte.creneau)
    : undefined;

  const ouvrirFeuille = (r: RepasPlanifie) => { setMessages(AUCUN); setOuverte({ type: 'repas', date: r.date, creneau: r.creneau }); };
  const fermer = () => setOuverte(null);
  const autreChose = (r: RepasPlanifie) => void agir({ action: 'autre_chose', date: r.date, creneau: r.creneau });

  let feuille: ReactNode = null;
  if (repasOuvert) {
    const r = repasOuvert;
    feuille = (
      <FeuilleActions
        repas={r} nom={nomRecette(r.recetteId)} aujourdhui={r.date === aujourdhui}
        modifiable={!repasPasse(r.date, r.creneau, maintenant, heuresRepas)} occupe={occupe} enLigne={enLigne} messages={retours}
        surAutreChose={() => autreChose(r)}
        surStatut={(statut, k) => void agir(
          statut === 'mange_ailleurs'
            ? { action: 'statut', date: r.date, creneau: r.creneau, statut, kcal: k ?? null }
            : { action: 'statut', date: r.date, creneau: r.creneau, statut },
        )}
        avis={avis[r.recetteId] ?? null}
        surRetour={(type) => void agir({ action: 'retour', recetteId: r.recetteId, type }, { fermer: false, info: 'Merci, c\'est noté.' })
          .then((ok) => { if (ok) setAvis((av) => ({ ...av, [r.recetteId]: type })); })}
        surRecette={ouvrirRecette && (() => { fermer(); ouvrirRecette(r.date, r.creneau); })}
        surFermer={fermer}
      />
    );
  } else if (ouverte?.type === 'ecart') {
    feuille = (
      <FeuilleEcart
        inactif={occupe} enLigne={enLigne} surFermer={fermer}
        surChoix={(taille) => void agir({ action: 'ecart', taille }, { info: 'Pas de souci : on reprend au prochain repas, rien à compenser.' })}
      />
    );
  } else if (ouverte?.type === 'regenerer') {
    const date = ouverte.date;
    feuille = (
      <Feuille titre="Régénérer la journée ?" surFermer={fermer}>
        {retours}
        {!enLigne && <p className="message message--info" role="status">Il faut du réseau pour ça</p>}
        <p>Les repas à venir de ce jour sont remplacés par de nouvelles idées. Ceux que tu as déjà mangés restent.</p>
        <div className="actions">
          <button type="button" className="pilule pilule--action pilule--large" disabled={occupe || !enLigne}
            onClick={() => void agir({ action: 'regenerer', date })}>Régénérer</button>
          <button type="button" className="pilule pilule--large" onClick={fermer}>Annuler</button>
        </div>
      </Feuille>
    );
  }

  return (
    <main className="ecran">
      {/* Feuille ouverte : tout ce qui est derrière devient inerte (ni focus, ni lecteur d'écran, ni tapotement). */}
      <div className="ecran__contenu" {...(feuille ? { inert: '' } : {})}>
      <EnTete
        titre={jour && !estAujourdhui ? majuscule(dateLongue(jour.date)) : "Aujourd'hui"}
        dessus={jour && estAujourdhui ? majuscule(dateLongue(jour.date)) : undefined}
      />
      {note && <p className="chapeau" role="status">{note}</p>}
      {plan.jours.length > 1 && (
        <nav className="jours" aria-label="Jours suivants">
          {plan.jours.map((j) => (
            <button key={j.date} type="button" className="pilule pilule--fond jours__jour" aria-pressed={j.date === jour?.date}
              onClick={() => setChoisi(j.date)}>
              {dateCourte(j.date)}
            </button>
          ))}
        </nav>
      )}
      {!enLigne && <p className="message message--info" role="status">Il faut du réseau pour ça</p>}
      {!ouverte && retours}
      {referenceEchec && !reference && <p className="message message--info" role="status">{REFERENCE_INDISPONIBLE}</p>}
      {jour ? (
        <>
          <Resume jour={jour} repartition={repartition} suivi={plan.suivi} />
          <section className="grille-repas" aria-label="Repas du jour">
            {aAfficher.map((r) => (
              <ModuleRepas
                key={`${r.date}-${r.creneau}`} repas={r} nom={nomRecette(r.recetteId)} taille={taille(r)} prochain={r === prochain}
                heureRepas={heuresRepas[r.creneau]} tempsMin={(() => {
                  const rec = reference?.recettes.get(r.recetteId);
                  return rec ? rec.tempsPreparationMin + rec.tempsCuissonMin : undefined;
                })()}
                accompagnement={texteAccompagnement(r)} puces={pucesDe(r)}
                kcalAffichees={r.statut === 'mange_ailleurs' ? (jour.ajustements.mangeAilleurs[r.creneau] ?? undefined) : undefined}
                autreChoseDirect={r.statut === 'prevu' && !repasPasse(r.date, r.creneau, maintenant, heuresRepas)}
                inactif={occupe || !enLigne}
                surOuvrir={() => ouvrirFeuille(r)} surAutreChose={() => autreChose(r)}
              />
            ))}
          </section>
          {estAujourdhui && plan.suivi && (
            <SuiviDuJour
              suivi={plan.suivi} aujourdhui={aujourdhui} maintenant={maintenant} heureDiner={heuresRepas.diner} inactif={occupe || !enLigne}
              surFringale={(date, moments) => void agir({ action: 'fringale', date, moments }, { fermer: false })}
              surCraque={() => { setMessages(AUCUN); setOuverte({ type: 'ecart' }); }}
              surAnnuler={(id) => void agir({ action: 'ecart_annuler', id }, { fermer: false })}
            />
          )}
          <button type="button" className="pilule pilule--fond pilule--large" disabled={occupe || !enLigne || jour.date < aujourdhui}
            onClick={() => { setMessages(AUCUN); setOuverte({ type: 'regenerer', date: jour.date }); }}>
            Régénérer la journée
          </button>
        </>
      ) : (
        <section className="module"><p className="secondaire">Aucun repas n'est planifié pour le moment.</p></section>
      )}
      </div>
      {feuille}
    </main>
  );
}
