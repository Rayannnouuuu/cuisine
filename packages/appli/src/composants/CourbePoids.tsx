import { ajouterJours, ecartJours } from '@cuisine/core';
import type { ObjectifPoids, Pesee } from '@cuisine/core';
import { useState } from 'react';
import { nombre, NB } from '../affichage.ts';
import '../styles/progres.css';

const SEMAINES_VUE = 8;
const L = 320;
const H = 180;
const MARGE = { haut: 12, droite: 12, bas: 26, gauche: 40 };
const FORMAT_COURT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateCourte = (iso: string): string => FORMAT_COURT.format(new Date(`${iso}T00:00:00Z`));

interface Proprietes {
  pesees: readonly Pesee[];
  tendance: readonly Pesee[];
  /** Sert à la ligne pointillée du rythme prévu depuis le départ. */
  objectif: ObjectifPoids | null;
  aujourdhui: string;
}

/**
 * Courbe du poids en SVG : un point par pesée, la tendance en ligne, et le rythme prévu depuis le départ en pointillés.
 * 8 semaines par défaut, « Tout » pour toute la période. Rien à dessiner sans pesée.
 */
export function CourbePoids({ pesees, tendance, objectif, aujourdhui }: Proprietes) {
  const [tout, setTout] = useState(false);
  if (pesees.length === 0) return null;

  const premiere = pesees.reduce((m, p) => (p.date < m ? p.date : m), pesees[0]!.date);
  const debutVue = ajouterJours(aujourdhui, -7 * SEMAINES_VUE);
  const debut = tout || premiere > debutVue ? premiere : debutVue;
  const fin = aujourdhui > premiere ? aujourdhui : ajouterJours(premiere, 1);
  const jours = Math.max(1, ecartJours(debut, fin));

  const points = pesees.filter((p) => p.date >= debut && p.date <= fin);
  const ligne = tendance.filter((p) => p.date >= debut && p.date <= fin);

  // Rythme prévu : de (départ, poids de départ) vers le bas de rythme/7 par jour, ramené dans la vue.
  const prevu: Pesee[] = [];
  if (objectif) {
    const poidsAu = (d: string) => Math.max(objectif.poidsViseKg, objectif.poidsDepartKg - (objectif.rythmeKgSemaine / 7) * ecartJours(objectif.dateDepart, d));
    const de = objectif.dateDepart > debut ? objectif.dateDepart : debut;
    if (de <= fin) {
      prevu.push({ date: de, poidsKg: poidsAu(de) }, { date: fin, poidsKg: poidsAu(fin) });
    }
  }

  const valeurs = [...points, ...ligne, ...prevu].map((p) => p.poidsKg);
  const bas = Math.floor(Math.min(...valeurs) - 0.5);
  const haut = Math.ceil(Math.max(...valeurs) + 0.5);
  const x = (d: string) => MARGE.gauche + (ecartJours(debut, d) / jours) * (L - MARGE.gauche - MARGE.droite);
  const y = (kg: number) => MARGE.haut + ((haut - kg) / (haut - bas)) * (H - MARGE.haut - MARGE.bas);
  const trace = (l: readonly Pesee[]) => l.map((p) => `${x(p.date).toFixed(1)},${y(p.poidsKg).toFixed(1)}`).join(' ');
  const milieu = (bas + haut) / 2;

  return (
    <figure className="courbe">
      <div className="courbe__periode" role="group" aria-label="Période de la courbe">
        <button type="button" className="pilule pilule--fond" aria-pressed={!tout} onClick={() => setTout(false)}>8 semaines</button>
        <button type="button" className="pilule pilule--fond" aria-pressed={tout} onClick={() => setTout(true)}>Tout</button>
      </div>
      <svg className="courbe__svg" viewBox={`0 0 ${L} ${H}`} role="img" aria-label={`Courbe du poids, du ${dateCourte(debut)} au ${dateCourte(fin)}`}>
        {[bas, milieu, haut].map((kg) => (
          <g key={kg}>
            <line className="courbe__grille" x1={MARGE.gauche} x2={L - MARGE.droite} y1={y(kg)} y2={y(kg)} />
            <text className="courbe__axe" x={MARGE.gauche - 6} y={y(kg) + 4} textAnchor="end">{nombre(kg, kg % 1 === 0 ? 0 : 1)}{NB}kg</text>
          </g>
        ))}
        <text className="courbe__axe" x={MARGE.gauche} y={H - 6} textAnchor="start">{dateCourte(debut)}</text>
        <text className="courbe__axe" x={L - MARGE.droite} y={H - 6} textAnchor="end">{dateCourte(fin)}</text>
        {prevu.length === 2 && <polyline className="courbe__prevu" points={trace(prevu)} fill="none" strokeDasharray="5 4" />}
        {ligne.length > 1 && <polyline className="courbe__tendance" points={trace(ligne)} fill="none" />}
        {points.map((p) => <circle key={p.date} className="courbe__point" cx={x(p.date)} cy={y(p.poidsKg)} r={3} />)}
      </svg>
      <figcaption className="courbe__legende">
        <span className="courbe__cle courbe__cle--points">Pesées</span>
        <span className="courbe__cle courbe__cle--tendance">Tendance</span>
        {prevu.length === 2 && <span className="courbe__cle courbe__cle--prevu">Rythme prévu</span>}
      </figcaption>
    </figure>
  );
}
