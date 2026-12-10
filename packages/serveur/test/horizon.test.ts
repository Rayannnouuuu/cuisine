import { ajouterJours, creerRng, verifierHorizon } from '@cuisine/core';
import type { RepasPlanifie } from '@cuisine/core';
import { describe, expect, it } from 'vitest';
import { assurerHorizon, figerRepasPasses, horizonEtHistorique } from '../src/cas-plan.ts';
import { appliquerReglages } from '../src/cas-reglages.ts';
import { differences } from '../src/differences.ts';
import type { EtatUtilisateur } from '../src/etat.ts';
import { etatVide, referenceReelle } from './donnees.ts';

const J0 = '2026-12-07';
const verifier = (etat: EtatUtilisateur, jour: string): string[] => {
  const { h, historique } = horizonEtHistorique(etat, jour);
  return verifierHorizon(h, historique);
};

describe('assurerHorizon', () => {
  it('sur un état vide planifie la semaine de courses (7 jours)', () => {
    const r = assurerHorizon(etatVide(), referenceReelle(), J0, creerRng(1));
    expect(r.etat.jours.map((j) => j.date)).toEqual([0, 1, 2, 3, 4, 5, 6].map((n) => ajouterJours(J0, n)));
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
    expect(deux.jours).toHaveLength(8);
    const e = differences(un, deux);
    expect(e.jours.map((j) => j.date)).toContain(ajouterJours(J0, 7));
    // Les jours stockés gardent leurs repas. Seule exception (mode nocturne, C2) : une cuisson qui n'avait pas de
    // place pour ses restes (jamais le lendemain, cœur ECART_MIN_RESTE_JOURS) devient une préparation, dont la
    // portion va sur le nouveau jour (avec la semaine de courses, plusieurs cuissons peuvent le faire).
    const sansLot = (ms: readonly RepasPlanifie[]) => ms.map((m) => (m.origine === 'cuisine' ? { ...m, preparationId: undefined } : m));
    const nouveau = deux.jours.find((x) => x.date === ajouterJours(J0, 7))!.plan.repas;
    for (const j of un.jours.slice(1)) {
      const apres = deux.jours.find((x) => x.date === j.date)?.plan;
      if (apres === j.plan) continue;
      expect(sansLot(apres?.repas ?? []), j.date).toEqual(sansLot(j.plan.repas));
      const lots = (apres?.repas ?? []).filter((m) => m.preparationId !== undefined && !j.plan.repas.some((x) => x.preparationId === m.preparationId));
      expect(lots.length, j.date).toBeGreaterThan(0);
      for (const m of lots) {
        expect(m.origine, j.date).toBe('cuisine');
        expect(nouveau.some((x) => x.origine === 'reste' && x.preparationId === m.preparationId), j.date).toBe(true);
      }
    }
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
  it('fige les repas passés selon l\'heure locale (12:00 : petit-déjeuner de 07:30 figé, déjeuner de 12:30 prévu)', () => {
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

  it('C19 : un repas du jour est figé une heure après son heure, pas avant (borne comprise)', () => {
    const etat = assurerHorizon(etatVide(), referenceReelle(), J0, creerRng(3)).etat;
    const statut = (instant: string, c: string) =>
      figerRepasPasses(etat, new Date(instant)).jours.find((j) => j.date === J0)!.plan.repas.find((m) => m.creneau === c)?.statut;
    expect(statut('2026-12-07T06:30:00Z', 'petit_dejeuner')).toBe('prevu'); // 07:30 à Paris : l'heure du repas
    expect(statut('2026-12-07T07:29:00Z', 'petit_dejeuner')).toBe('prevu'); // 08:29
    expect(statut('2026-12-07T07:30:00Z', 'petit_dejeuner')).toBe('mange'); // 08:30 = 07:30 + 60 min
    expect(statut('2026-12-07T12:29:00Z', 'dejeuner')).toBe('prevu'); // 13:29
    expect(statut('2026-12-07T12:30:00Z', 'dejeuner')).toBe('mange'); // 13:30
    expect(statut('2026-12-07T19:30:00Z', 'diner')).toBe('mange'); // 20:30
  });

  it('un créneau vide du jour dont l\'heure est passée est fermé (désactivé) : aucun recalcul ne le remplit', () => {
    const ref = referenceReelle();
    const etat = assurerHorizon(etatVide(), ref, J0, creerRng(3)).etat;
    // petit-déjeuner du jour absent (aucune recette ne convenait, ou budget à 0) ; collation vide aussi
    const vide: EtatUtilisateur = {
      ...etat,
      jours: etat.jours.map((j) => (j.date !== J0 ? j : {
        ...j, plan: { ...j.plan, repas: j.plan.repas.filter((m) => m.creneau !== 'petit_dejeuner' && m.creneau !== 'collation') },
      })),
    };
    const midi = new Date('2026-12-07T11:00:00Z'); // 12:00 à Paris : petit-déjeuner passé, collation (16:30) à venir
    const fige = figerRepasPasses(vide, midi);
    const j7 = fige.jours.find((j) => j.date === J0)!;
    expect(j7.ajustements.desactives).toEqual(['petit_dejeuner']);
    expect(figerRepasPasses(fige, midi)).toBe(fige); // rien de plus à figer
    // une heure plus tôt, rien n'est encore passé : l'état est rendu tel quel
    expect(figerRepasPasses(vide, new Date('2026-12-07T06:00:00Z'))).toBe(vide);
    // le recalcul des réglages ne remplit pas le créneau passé, mais remplit la collation
    const s = { profil: { ...fige.profil, budgetSemaineEur: 70 }, preferences: fige.preferences, reglages: fige.reglages };
    const r = appliquerReglages(fige, ref, J0, s, creerRng(5), () => creerRng(5));
    const creneaux = r.etat.jours.find((j) => j.date === J0)!.plan.repas.map((m) => m.creneau);
    expect(creneaux).not.toContain('petit_dejeuner');
    expect(creneaux).toContain('collation');
  });
});
