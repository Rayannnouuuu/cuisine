import { AJUSTEMENTS_VIDES, ciblesRepas, creerRng, verifierHorizon } from '@cuisine/core';
import type { Creneau, RepasPlanifie } from '@cuisine/core';
import { describe, expect, it } from 'vitest';
import { assurerHorizon, autreChose, changerStatut, figerRepasPasses, horizonEtHistorique, regenerer } from '../src/cas-plan.ts';
import { ErreurMetier } from '../src/etat.ts';
import type { EtatUtilisateur } from '../src/etat.ts';
import { etatVide, referenceReelle } from './donnees.ts';
import { PROFIL_A } from '../../../scripts/profils.ts';

const J0 = '2026-12-07';
const ref = referenceReelle();
const MAINTENANT = new Date('2026-12-07T06:00:00Z'); // 07 h locale
const assure = (): EtatUtilisateur => assurerHorizon(etatVide(), ref, J0, creerRng(11)).etat;
const jour = (e: EtatUtilisateur, d = J0) => e.jours.find((j) => j.date === d)!;
const repas = (e: EtatUtilisateur, c: Creneau, d = J0): RepasPlanifie | undefined => jour(e, d).plan.repas.find((m) => m.creneau === c);
const verifier = (e: EtatUtilisateur): string[] => {
  const { h, historique } = horizonEtHistorique(e, J0);
  return verifierHorizon(h, historique);
};
const code = (f: () => unknown): string | undefined => {
  try { f(); } catch (e) { return e instanceof ErreurMetier ? e.code : 'autre'; }
  return undefined;
};
const kcal = (e: EtatUtilisateur, c: Creneau): number => repas(e, c)?.nutriments.kcal ?? 0;

describe('autreChose', () => {
  it('remplace le repas', () => {
    const etat = assure();
    const avant = repas(etat, 'diner')!;
    const r = autreChose(etat, ref, J0, J0, 'diner', creerRng(5));
    expect(repas(r.etat, 'diner')!.recetteId).not.toBe(avant.recetteId);
    expect(verifier(r.etat)).toEqual([]);
    expect(r.etat.retours.at(-1)).toEqual({ recetteId: avant.recetteId, date: J0, type: 'autre_chose' });
  });

  it('critère 7 : moins d\'une seconde, journée dans les tolérances', () => {
    const etat = assure();
    const t0 = performance.now();
    const r = autreChose(etat, ref, J0, J0, 'dejeuner', creerRng(6));
    const duree = performance.now() - t0;
    expect(duree, `${duree.toFixed(0)} ms`).toBeLessThan(1000);
    const j = jour(r.etat);
    const total = j.plan.repas.reduce((s, m) => s + m.nutriments.kcal, 0);
    const cible = j.plan.cibles.cibleJourKcal;
    const signale = j.plan.avertissements.some((a) => a.startsWith('journee_')) || j.plan.relachements.length > 0;
    expect(Math.abs(total - cible) <= 0.05 * cible || signale, `${total} vs ${cible}`).toBe(true);
  });

  it('jour passé et jour hors horizon', () => {
    const etat = assure();
    expect(code(() => autreChose(etat, ref, J0, '2026-12-06', 'diner', creerRng(1)))).toBe('jour_passe');
    expect(code(() => autreChose(etat, ref, J0, '2026-12-20', 'diner', creerRng(1)))).toBe('jour_hors_horizon');
    expect(code(() => regenerer(etat, ref, J0, '2026-12-06', creerRng(1)))).toBe('jour_passe');
    expect(code(() => changerStatut(etat, ref, J0, '2026-12-20', 'diner', 'desactive', undefined, creerRng(1), MAINTENANT))).toBe('jour_hors_horizon');
  });

  it('créneau sans repas', () => {
    const sansCollation = { ...PROFIL_A, repartition: { petit_dejeuner: 30, dejeuner: 40, collation: 0, diner: 30 } };
    const etat = assurerHorizon(etatVide(sansCollation), ref, J0, creerRng(11)).etat;
    expect(repas(etat, 'collation')).toBeUndefined();
    expect(code(() => autreChose(etat, ref, J0, J0, 'collation', creerRng(1)))).toBe('repas_absent');
    expect(code(() => changerStatut(etat, ref, J0, J0, 'collation', 'desactive', undefined, creerRng(1), MAINTENANT))).toBe('repas_absent');
  });

  it('repas mangé non modifiable', () => {
    const etat = figerRepasPasses(assure(), new Date('2026-12-07T13:00:00Z'));
    const r = autreChose(etat, ref, J0, J0, 'petit_dejeuner', creerRng(1));
    expect(r.avertissements).toContain('repas_non_modifiable:petit_dejeuner');
    expect(r.etat).toEqual(etat);
  });
});

describe('changerStatut', () => {
  it('critère 8 : déjeuner mangé ailleurs à 900 kcal', () => {
    const etat = figerRepasPasses(assure(), new Date('2026-12-07T13:00:00Z'));
    expect(repas(etat, 'dejeuner')!.statut).toBe('mange');
    const r = changerStatut(etat, ref, J0, J0, 'dejeuner', 'mange_ailleurs', 900, creerRng(7), MAINTENANT);
    expect(jour(r.etat).ajustements.mangeAilleurs).toEqual({ dejeuner: 900 });
    expect(repas(r.etat, 'dejeuner')!.statut).toBe('mange_ailleurs');
    const normal = ciblesRepas(2760, r.etat.profil.repartition, AJUSTEMENTS_VIDES).cibles;
    expect(kcal(r.etat, 'collation')).toBeGreaterThanOrEqual(0.7 * (normal.collation ?? 0));
    expect(kcal(r.etat, 'diner')).toBeGreaterThanOrEqual(0.7 * (normal.diner ?? 0));
    const total = kcal(r.etat, 'petit_dejeuner') + 900 + kcal(r.etat, 'collation') + kcal(r.etat, 'diner');
    const signale = jour(r.etat).plan.avertissements.some((a) => a.startsWith('journee_depassee') || a.startsWith('journee_allegee'));
    expect(Math.abs(total - 2760) <= 0.05 * 2760 || signale, `${total}`).toBe(true);
    expect(verifier(r.etat)).toEqual([]);
  });

  it('critère 8 : petit-déjeuner sauté', () => {
    const fige = figerRepasPasses(assure(), new Date('2026-12-07T06:00:00Z')); // 07 h locale : rien n'est encore passé
    expect(repas(fige, 'petit_dejeuner')!.statut).toBe('prevu');
    const r = changerStatut(fige, ref, J0, J0, 'petit_dejeuner', 'desactive', undefined, creerRng(8), MAINTENANT);
    const j = jour(r.etat);
    expect(j.ajustements.desactives).toEqual(['petit_dejeuner']);
    const normales = ciblesRepas(2760, PROFIL_A.repartition, { ...AJUSTEMENTS_VIDES, desactives: ['petit_dejeuner'] });
    expect(normales.cibles.dejeuner).toBe(1242);
    for (const [c, cible] of Object.entries(normales.cibles)) expect(cible, c).toBeLessThanOrEqual(0.45 * 2760);
    const actifs = j.plan.repas.filter((m) => m.statut !== 'desactive');
    const total = actifs.reduce((s, m) => s + m.nutriments.kcal, 0);
    // repas réels : pas plus de 45 % de la cible du jour, tolérance de ±10 % du repas incluse (§5)
    for (const m of actifs) expect(m.nutriments.kcal / 2760, m.creneau).toBeLessThanOrEqual(0.45 * 1.1);
    expect(Math.abs(total - 2760), `${total}`).toBeLessThanOrEqual(0.05 * 2760);
    expect(repas(r.etat, 'dejeuner')!.accompagnement).toBeDefined();
    expect(verifier(r.etat)).toEqual([]);
  });

  it('remettre mangé retire les ajustements', () => {
    const e1 = changerStatut(assure(), ref, J0, J0, 'diner', 'desactive', undefined, creerRng(2), MAINTENANT).etat;
    const e2 = changerStatut(e1, ref, J0, J0, 'diner', 'mange', undefined, creerRng(2), MAINTENANT).etat;
    expect(jour(e2).ajustements.desactives).toEqual([]);
    expect(repas(e2, 'diner')!.statut).toBe('mange');
  });
});

describe('changerStatut : prevu (« Réactiver »)', () => {
  const DEMAIN = '2026-12-08';
  it('réactiver un petit-déjeuner désactivé demain', () => {
    const off = changerStatut(assure(), ref, J0, DEMAIN, 'petit_dejeuner', 'desactive', undefined, creerRng(3), MAINTENANT).etat;
    expect(repas(off, 'petit_dejeuner', DEMAIN)!.statut).toBe('desactive');
    const r = changerStatut(off, ref, J0, DEMAIN, 'petit_dejeuner', 'prevu', undefined, creerRng(4), MAINTENANT);
    expect(repas(r.etat, 'petit_dejeuner', DEMAIN)!.statut).toBe('prevu');
    expect(jour(r.etat, DEMAIN).ajustements.desactives).toEqual([]);
    expect(jour(r.etat, DEMAIN).ajustements.mangeAilleurs).toEqual({});
    expect(jour(r.etat, DEMAIN).plan.cibles.cibles).toEqual({ petit_dejeuner: 690, dejeuner: 966, collation: 276, diner: 828 });
    expect(verifier(r.etat)).toEqual([]);
  });

  it('réactiver un repas passé', () => {
    const neuf = new Date('2026-12-07T08:00:00Z'); // 09 h locale : le petit-déjeuner de 07:30 est passé
    const base = assure();
    const e = { ...base, jours: base.jours.map((j) => (j.date !== J0 ? j : {
      ...j, plan: { ...j.plan, repas: j.plan.repas.map((m) => (m.creneau === 'petit_dejeuner' ? { ...m, statut: 'desactive' as const } : m)) },
    })) };
    const r = changerStatut(e, ref, J0, J0, 'petit_dejeuner', 'prevu', undefined, creerRng(5), neuf);
    expect(r.avertissements).toEqual(['repas_non_modifiable:petit_dejeuner']);
    expect(r.etat).toEqual(e);
  });
});

describe('regenerer', () => {
  it('change toutes les recettes cuisinées prévues du jour', () => {
    const etat = assure();
    const avant = jour(etat).plan.repas.filter((m) => m.origine === 'cuisine' && m.statut === 'prevu');
    const r = regenerer(etat, ref, J0, J0, creerRng(9));
    for (const m of avant) expect(repas(r.etat, m.creneau)!.recetteId, m.creneau).not.toBe(m.recetteId);
    expect(verifier(r.etat)).toEqual([]);
  });
});
