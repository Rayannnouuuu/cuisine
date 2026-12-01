import { describe, expect, it } from 'vitest';
import { verifierHorizon } from '../src/edition.ts';
import type { PlanHorizon } from '../src/horizon.ts';
import type { Creneau, Preparation, RepasPlanifie } from '../src/types.ts';
import { ZERO } from './fixtures.ts';

const repasV = (date: string, creneau: Creneau, o: Partial<RepasPlanifie> = {}): RepasPlanifie => ({
  date, creneau, recetteId: 'bowl-poulet', facteur: 1, nutriments: ZERO, coutEur: 0, poidsG: 0, legumesG: 0, satiete: 0,
  origine: 'cuisine', statut: 'prevu', ...o,
});
const horizonV = (ms: RepasPlanifie[], preparations: Preparation[]): PlanHorizon => ({
  jours: [...new Set(ms.map((m) => m.date))].sort().map((date) => ({
    date, cibles: { cibleJourKcal: 0, cibles: {}, ecartKcal: 0, modifie: false },
    repas: ms.filter((m) => m.date === date), relachements: [], avertissements: [],
  })),
  preparations,
});

describe('verifierHorizon', () => {
  const P = 'bowl-poulet@2026-12-01';
  const prep = (o: Partial<Preparation> = {}): Preparation => ({
    id: P, recetteId: 'bowl-poulet', dateCuisson: '2026-12-01', facteurs: [1.2, 1.1, 0.9], dateLimite: '2026-12-04', ...o,
  });
  const cuisson = repasV('2026-12-01', 'diner', { facteur: 1.2, preparationId: P });
  const p1 = repasV('2026-12-02', 'dejeuner', { facteur: 1.1, preparationId: P, origine: 'reste' });
  const p2 = repasV('2026-12-04', 'diner', { facteur: 0.9, preparationId: P, origine: 'reste' });

  it('horizon cohérent : aucune erreur', () => {
    expect(verifierHorizon(horizonV([cuisson, p1, p2, repasV('2026-12-02', 'diner')], [prep()]))).toEqual([]);
  });

  it('la cuisson ou des portions peuvent être dans l’historique', () => {
    expect(verifierHorizon(horizonV([p2], [prep()]), [cuisson, p1])).toEqual([]);
    expect(verifierHorizon(horizonV([p2], [prep()]))).toEqual([`preparation_orpheline:${P}`, `facteurs_incoherents:${P}`]);
  });

  it('reste sans préparation connue, cuisson sans préparation', () => {
    const orphelin = repasV('2026-12-03', 'dejeuner', { origine: 'reste', preparationId: 'x@2026-12-01' });
    const sansId = repasV('2026-12-03', 'diner', { origine: 'reste' });
    const cuissonSeule = repasV('2026-12-05', 'diner', { preparationId: 'y@2026-12-05' });
    expect(verifierHorizon(horizonV([cuisson, p1, p2, orphelin, sansId, cuissonSeule], [prep()]))).toEqual([
      'reste_orphelin:2026-12-03:dejeuner', 'reste_orphelin:2026-12-03:diner', 'cuisson_sans_preparation:2026-12-05:diner',
    ]);
  });

  it('préparation orpheline, en double, deux cuissons', () => {
    expect(verifierHorizon(horizonV([p1, p2], [prep()]))).toContain(`preparation_orpheline:${P}`);
    expect(verifierHorizon(horizonV([cuisson, p1, p2], [prep(), prep()]))).toEqual([`preparation_en_double:${P}`]);
    const deux = repasV('2026-12-01', 'dejeuner', { facteur: 1.2, preparationId: P });
    expect(verifierHorizon(horizonV([deux, cuisson, p1, p2], [prep()]))).toContain(`cuissons_multiples:${P}`);
  });

  it('facteurs : [cuisson, …portions par ordre chronologique]', () => {
    expect(verifierHorizon(horizonV([cuisson, p1, p2], [prep({ facteurs: [1.2, 0.9, 1.1] })]))).toEqual([`facteurs_incoherents:${P}`]);
    expect(verifierHorizon(horizonV([cuisson, p1, p2], [prep({ facteurs: [1.2, 1.1] })]))).toEqual([`facteurs_incoherents:${P}`]);
  });

  it('jamais deux repas d’une préparation le même jour ; portions dans ]dateCuisson, dateLimite]', () => {
    const memeJour = repasV('2026-12-02', 'diner', { facteur: 1, preparationId: P, origine: 'reste' });
    expect(verifierHorizon(horizonV([cuisson, p1, memeJour, p2], [prep({ facteurs: [1.2, 1.1, 1, 0.9] })])))
      .toEqual([`meme_jour:${P}:2026-12-02`]);
    const tard = { ...p2, date: '2026-12-05' };
    const jourCuisson = { ...p1, date: '2026-12-01', creneau: 'dejeuner' as const };
    expect(verifierHorizon(horizonV([jourCuisson, cuisson, tard], [prep()]))).toEqual([
      `meme_jour:${P}:2026-12-01`, `portion_hors_fenetre:${P}:2026-12-01`, `portion_hors_fenetre:${P}:2026-12-05`,
    ]);
  });

  it('recette ou date de cuisson incohérente avec la préparation', () => {
    expect(verifierHorizon(horizonV([cuisson, p1, p2], [prep({ dateCuisson: '2026-11-30' })]))).toEqual([`cuisson_incoherente:${P}`]);
    const autre = { ...p1, recetteId: 'pates-beurre' };
    expect(verifierHorizon(horizonV([cuisson, autre, p2], [prep()]))).toEqual([`portion_incoherente:${P}:2026-12-02`]);
  });
});
