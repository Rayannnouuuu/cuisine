import { ajouterJours } from '@cuisine/core';
import type { BilanSemaine, Creneau, Pesee, VueProgres } from '@cuisine/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  NB, arriveeTexte, dateLongue, heure, kcal, kcalEcarts, majuscule, nombre, NOMS_CRENEAUX, phraseAjustement, phraseConseil, poidsTexte,
  prochainRepas, totauxDuJour,
} from '../affichage.ts';
import { appelerCuisine, messageErreurSuivi } from '../api.ts';
import type { ReponsePlan } from '../api.ts';
import { useEnLigne } from '../composants/BandeauHorsLigne.tsx';
import { CourbePoids } from '../composants/CourbePoids.tsx';
import { EnTete } from '../composants/EnTete.tsx';
import { FeuilleObjectif, MENTION_MEDICALE } from '../composants/FeuilleObjectif.tsx';
import { FeuillePesee } from '../composants/FeuillePesee.tsx';
import { HEURES_REPAS, dateLocale } from '../horloge.ts';
import { chargerReference } from '../reference.ts';
import type { ReferenceChargee } from '../reference.ts';
import '../styles/progres.css';

interface Proprietes {
  plan: ReponsePlan;
  surPlan: (r: ReponsePlan) => void;
  /** Le résumé du jour ouvre l'onglet Aujourd'hui. */
  ouvrirAujourdhui: () => void;
  heuresRepas?: Readonly<Record<Creneau, string>>;
  repartition?: Readonly<Record<Creneau, number>>;
  /** Phrase sous le titre : le plan vient du téléphone (voir `planGarde`). */
  note?: string;
}

type Feuille = { type: 'pesee'; date: string; poidsKg?: number } | { type: 'objectif' };

const FORMAT_JOUR = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const jourCourt = (iso: string): string => FORMAT_JOUR.format(new Date(`${iso}T00:00:00Z`));
const kgPerdus = (kg: number): string => {
  const arrondi = Math.round(Math.abs(kg) * 10) / 10;
  if (arrondi === 0) return `0${NB}kg`;
  return `${kg > 0 ? '−' : '+'}${nombre(arrondi, arrondi % 1 === 0 ? 0 : 1)}${NB}kg`;
};

/** Résumé du jour : kcal d'aujourd'hui et prochain repas ; touché, il ouvre Aujourd'hui. */
function ResumeDuJour({ plan, ouvrir, heuresRepas, repartition }: Pick<Proprietes, 'plan' | 'heuresRepas' | 'repartition'> & { ouvrir: () => void }) {
  const [reference, setReference] = useState<ReferenceChargee | null>(null);
  useEffect(() => {
    let actif = true;
    chargerReference().then((r) => { if (actif) setReference(r); }, () => undefined);
    return () => { actif = false; };
  }, []);
  const maintenant = new Date();
  const jour = plan.jours.find((j) => j.date === dateLocale(maintenant));
  if (!jour) return null;
  const heures = heuresRepas ?? HEURES_REPAS;
  const t = totauxDuJour(jour, repartition);
  if (plan.suivi) t.kcal += kcalEcarts(plan.suivi.ecarts);
  const prochain = prochainRepas(jour, maintenant, heures);
  const nom = prochain && reference?.recettes.get(prochain.recetteId)?.nom;
  return (
    <button type="button" className="progres__jour" onClick={ouvrir}>
      <span className="progres__jour-titre">Aujourd'hui</span>
      <span className="progres__jour-valeur">{`≈${NB}${nombre(t.kcal)}${NB}kcal`}</span>
      <span className="secondaire">
        {prochain
          ? `Prochain repas : ${NOMS_CRENEAUX[prochain.creneau]} à ${heure(heures[prochain.creneau])}${nom ? `, ${nom}` : ''}`
          : 'Plus de repas prévu aujourd\'hui'}
      </span>
    </button>
  );
}

function Conseils({ bilan }: { bilan: BilanSemaine }) {
  const conseils = bilan.conseils.slice(0, 2);
  if (conseils.length === 0) return null;
  return <ul className="progres__conseils">{conseils.map((c, i) => <li key={`${c.code}-${i}`}>{phraseConseil(c)}</li>)}</ul>;
}

function DetailBilan({ bilan }: { bilan: BilanSemaine }) {
  const nbEcarts = bilan.ecarts.petit + bilan.ecarts.moyen + bilan.ecarts.gros;
  return (
    <>
      <ul className="progres__lignes">
        {bilan.poids && <li>Poids de tendance : ≈{NB}{kgPerdus(-bilan.poids.ecartKg)} ({poidsTexte(bilan.poids.debutKg)} → {poidsTexte(bilan.poids.finKg)})</li>}
        <li>Repas comme prévu : {bilan.repas.commePrevu}{bilan.repas.mangesAilleurs > 0 ? `, mangés ailleurs : ${bilan.repas.mangesAilleurs}` : ''}</li>
        <li>Protéines : ≈{NB}{nombre(bilan.proteines.moyenneG)}{NB}g par jour, objectif atteint {bilan.proteines.joursAtteints} jours sur {bilan.proteines.jours}</li>
        {nbEcarts > 0 && <li>Écarts : {nbEcarts}</li>}
        {bilan.fringales.jours > 0 && <li>Fringales : {bilan.fringales.jours} {bilan.fringales.jours > 1 ? 'jours' : 'jour'}</li>}
        {bilan.cible && <li>{phraseAjustement(bilan.cible)}</li>}
      </ul>
      <Conseils bilan={bilan} />
    </>
  );
}

const periode = (b: BilanSemaine): string => `du ${jourCourt(b.du)} au ${jourCourt(b.au)}`;

function Bilans({ progres }: { progres: VueProgres }) {
  const { bilanPrecedent: prec, bilanEnCours: cours } = progres;
  return (
    <section className="module progres__bilan" aria-labelledby="progres-bilan">
      <h2 className="progres__titre" id="progres-bilan">Bilan de la semaine</h2>
      <div>
        <p className="progres__sous-titre">Semaine en cours{cours.partiel ? ' · partielle' : ''}</p>
        <DetailBilan bilan={cours} />
      </div>
      {prec && (
        <details className="progres__depliant">
          <summary>Semaine écoulée, {periode(prec)}</summary>
          <DetailBilan bilan={prec} />
        </details>
      )}
    </section>
  );
}

/** Pesées des 7 derniers jours : corrigeables ou supprimables. */
function PeseesRecentes({ pesees, aujourdhui, enLigne, occupe, surCorriger, surSupprimer }: {
  pesees: readonly Pesee[]; aujourdhui: string; enLigne: boolean; occupe: boolean;
  surCorriger: (p: Pesee) => void; surSupprimer: (p: Pesee) => void;
}) {
  const depuis = ajouterJours(aujourdhui, -7);
  const recentes = pesees.filter((p) => p.date >= depuis).sort((a, b) => b.date.localeCompare(a.date));
  if (recentes.length === 0) return null;
  return (
    <section className="module" aria-labelledby="progres-pesees">
      <h2 className="progres__titre" id="progres-pesees">Mes pesées récentes</h2>
      <ul className="progres__pesees">
        {recentes.map((p) => (
          <li key={p.date} className="progres__pesee">
            <span>{majuscule(dateLongue(p.date))} · {poidsTexte(p.poidsKg)}</span>
            <span className="progres__pesee-actions">
              <button type="button" className="pilule pilule--fond" disabled={!enLigne || occupe}
                aria-label={`Corriger la pesée du ${dateLongue(p.date)}`} onClick={() => surCorriger(p)}>Corriger</button>
              <button type="button" className="pilule pilule--fond" disabled={!enLigne || occupe}
                aria-label={`Supprimer la pesée du ${dateLongue(p.date)}`} onClick={() => surSupprimer(p)}>Supprimer</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Onglet Progrès : résumé du jour, objectif (kg perdus, barre, arrivée estimée, cible et son dernier ajustement),
 * courbe du poids, pesées récentes et bilan de la semaine. Un plan gardé avant l'arrivée du suivi n'a pas de `progres` :
 * l'écran le dit sans rien casser.
 */
export function Progres({ plan, surPlan, ouvrirAujourdhui, heuresRepas, repartition, note }: Proprietes) {
  const enLigne = useEnLigne();
  const [feuille, setFeuille] = useState<Feuille | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const enCours = useRef(false);
  const progres = plan.progres;

  const lancer = useCallback(async (a: Parameters<typeof appelerCuisine>[0]) => {
    if (enCours.current) return;
    enCours.current = true;
    setOccupe(true);
    setErreur(null);
    try {
      surPlan(await appelerCuisine<ReponsePlan>(a));
    } catch (e) {
      setErreur(messageErreurSuivi(e) ?? null);
    } finally {
      enCours.current = false;
      setOccupe(false);
    }
  }, [surPlan]);

  const o = progres?.objectif ?? null;
  const dernier = progres?.ajustements.reduce<VueProgres['ajustements'][number] | undefined>(
    (m, a) => (m === undefined || a.date >= m.date ? a : m), undefined);

  return (
    <main className="ecran">
      <div className="ecran__contenu" {...(feuille ? { inert: '' } : {})}>
        <EnTete titre="Progrès" />
        {note && <p className="chapeau" role="status">{note}</p>}
        <ResumeDuJour plan={plan} ouvrir={ouvrirAujourdhui} heuresRepas={heuresRepas} repartition={repartition} />
        {erreur && <p className="message message--erreur" role="alert">{erreur}</p>}
        {!enLigne && <p className="message message--info" role="status">Il faut du réseau pour ça</p>}

        {(!progres || !o) && (
          <section className="module progres__carte" aria-labelledby="progres-objectif">
            <h2 className="progres__titre" id="progres-objectif">Fixe ton objectif</h2>
            <p>
              {progres
                ? 'Un poids visé et un rythme : ton appli en déduit la cible du jour et suit ta progression.'
                : 'Ton suivi s\'affichera dès que ton plan sera remis à jour.'}
            </p>
            {progres && (
              <button type="button" className="pilule pilule--action pilule--large" onClick={() => setFeuille({ type: 'objectif' })}>
                Fixer mon objectif
              </button>
            )}
          </section>
        )}

        {progres && o && (
          <section className="module progres__carte" aria-labelledby="progres-objectif">
            <h2 className="progres__titre" id="progres-objectif">
              {o.etat === 'atteint' ? 'Objectif atteint' : o.etat === 'pause' ? 'Objectif en pause' : 'Mon objectif'}
            </h2>
            <p className="progres__chiffre">{`≈${NB}${kgPerdus(o.perduKg)} sur ${nombre(o.totalKg, o.totalKg % 1 === 0 ? 0 : 1)}${NB}kg`}</p>
            <div className="progres__barre" role="progressbar" aria-label="Progression vers ton objectif" aria-valuemin={0}
              aria-valuemax={100} aria-valuenow={o.pourcent}>
              <span className="progres__barre-remplie" style={{ width: `${o.pourcent}%` }} />
            </div>
            <p className="secondaire">Poids de tendance ≈{NB}{o.poidsActuelKg === null ? '—' : poidsTexte(o.poidsActuelKg)} · visé {poidsTexte(o.poidsViseKg)}</p>
            {o.etat === 'atteint' ? (
              <>
                <p>Bravo, tu as atteint ton objectif ! Passe en maintien pour garder ce poids sans effort de plus.</p>
                <button type="button" className="pilule pilule--action pilule--large" disabled={occupe || !enLigne}
                  onClick={() => void lancer({ action: 'objectif_fin' })}>Passer en maintien</button>
              </>
            ) : (
              <>
                {o.etat === 'actif' && (
                  <p>Arrivée estimée {o.arriveeEstimee ? arriveeTexte(o.arriveeEstimee) : 'dès qu\'il y aura assez de pesées'}</p>
                )}
                <p>Cible du jour {kcal(progres.cibleKcal)}</p>
                {dernier && <p className="secondaire">{phraseAjustement(dernier)}</p>}
                {progres.prochainControle && <p className="secondaire">Prochain contrôle : {dateLongue(progres.prochainControle)}</p>}
                <button type="button" className="pilule pilule--fond pilule--large" onClick={() => setFeuille({ type: 'objectif' })}>
                  Changer mon objectif
                </button>
              </>
            )}
          </section>
        )}

        {progres && (
          <>
            <button type="button" className="pilule pilule--action pilule--large" disabled={occupe}
              onClick={() => setFeuille({ type: 'pesee', date: progres.aujourdhui })}>
              Me peser
            </button>
            {progres.pesees.length > 0 && (
              <section className="module" aria-labelledby="progres-courbe">
                <h2 className="progres__titre" id="progres-courbe">Mon poids</h2>
                <CourbePoids pesees={progres.pesees} tendance={progres.tendance} objectif={o} aujourdhui={progres.aujourdhui} />
              </section>
            )}
            <PeseesRecentes
              pesees={progres.pesees} aujourdhui={progres.aujourdhui} enLigne={enLigne} occupe={occupe}
              surCorriger={(p) => setFeuille({ type: 'pesee', date: p.date, poidsKg: p.poidsKg })}
              surSupprimer={(p) => void lancer({ action: 'pesee', date: p.date, poidsKg: null })}
            />
            {o && <Bilans progres={progres} />}
          </>
        )}
        <p className="secondaire progres__mention">{MENTION_MEDICALE}</p>
      </div>
      {feuille?.type === 'pesee' && progres && (
        <FeuillePesee
          titre={feuille.date === progres.aujourdhui ? 'Me peser' : `Corriger la pesée du ${dateLongue(feuille.date)}`}
          date={feuille.date} poidsInitialKg={feuille.poidsKg} surPlan={surPlan} surFermer={() => setFeuille(null)}
        />
      )}
      {feuille?.type === 'objectif' && progres && (
        <FeuilleObjectif progres={progres} surPlan={surPlan} surFermer={() => setFeuille(null)} />
      )}
    </main>
  );
}
