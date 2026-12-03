import { ajouterJours, creerRng, verifierHorizon } from '@cuisine/core';
import { describe, expect, it } from 'vitest';
import { assurerHorizon, figerRepasPasses, horizonEtHistorique } from '../src/cas-plan.ts';
import { differences } from '../src/differences.ts';
import type { EtatUtilisateur } from '../src/etat.ts';
import { etatVide, referenceReelle } from './donnees.ts';

const J0 = '2026-12-07';
const verifier = (etat: EtatUtilisateur, jour: string): string[] => {
  const { h, historique } = horizonEtHistorique(etat, jour);
  return verifierHorizon(h, historique);
};

describe('assurerHorizon', () => {
  it('sur un état vide planifie 4 jours', () => {
    const r = assurerHorizon(etatVide(), referenceReelle(), J0, creerRng(1));
    expect(r.etat.jours.map((j) => j.date)).toEqual([0, 1, 2, 3].map((n) => ajouterJours(J0, n)));
    expect(verifier(r.etat, J0)).toEqual([]);
  });

  it('idempotent', () => {
    const ref = referenceReelle();
    const un = assurerHorizon(etatVide(), ref, J0, creerRng(1)).etat;
    const deux = assurerHorizon(un, ref, J0, creerRng(2));
    expect(deux.etat).toBe(un);
    const e = differences(un, deux.etat);
    expect(e.jours).toEqual([]);
    expect(e.preparations).toEqual([]);
  });

  it('nuit suivante : un seul nouveau jour, jours stockés inchangés', () => {
    const ref = referenceReelle();
    const un = assurerHorizon(etatVide(), ref, J0, creerRng(1)).etat;
    const demain = ajouterJours(J0, 1);
    const deux = assurerHorizon(un, ref, demain, creerRng(2)).etat;
    expect(deux.jours).toHaveLength(5);
    const e = differences(un, deux);
    expect(e.jours.map((j) => j.date)).toEqual([ajouterJours(J0, 4)]);
    for (const j of un.jours.slice(1)) expect(deux.jours.find((x) => x.date === j.date)?.plan).toBe(j.plan);
  });

  it('restes entre les nuits', () => {
    const ref = referenceReelle();
    let etat = etatVide();
    const vues = new Set<string>();
    for (let n = 0; n < 6; n++) {
      const jour = ajouterJours(J0, n);
      etat = assurerHorizon(etat, ref, jour, creerRng(10 + n)).etat;
      expect(verifier(etat, jour), jour).toEqual([]);
      for (const p of etat.preparations) vues.add(p.id);
    }
    expect(vues.size).toBeGreaterThanOrEqual(1);
  });
});

describe('figerRepasPasses', () => {
  it('fige les repas passés selon l\'heure locale', () => {
    const ref = referenceReelle();
    const etat = assurerHorizon(etatVide(), ref, ajouterJours(J0, -2), creerRng(3)).etat;
    // un repas désactivé reste tel quel
    const jours = etat.jours.map((j, i) => (i === 0
      ? { ...j, plan: { ...j.plan, repas: j.plan.repas.map((m, k) => (k === 0 ? { ...m, statut: 'desactive' as const } : m)) } }
      : j));
    const fige = figerRepasPasses({ ...etat, jours }, new Date('2026-12-07T11:00:00Z'));
    const j7 = fige.jours.find((j) => j.date === J0)!;
    const statut = (c: string) => j7.plan.repas.find((m) => m.creneau === c)?.statut;
    expect(statut('petit_dejeuner')).toBe('mange');
    expect(statut('dejeuner')).toBe('prevu');
    for (const j of fige.jours.filter((x) => x.date < J0)) {
      for (const m of j.plan.repas) expect(m.statut === 'mange' || m.statut === 'desactive').toBe(true);
    }
    expect(fige.jours[0]?.plan.repas[0]?.statut).toBe('desactive');
    expect(fige.jours.find((j) => j.date > J0)?.plan.repas.every((m) => m.statut === 'prevu')).toBe(true);
  });
});
