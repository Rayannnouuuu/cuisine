import { describe, expect, it } from 'vitest';
import { VARIETE_PETITS_JOURS, violeVariete } from '../src/variete.ts';
import { ajouterJours } from '../src/dates.ts';
import { GOUT_VIDE } from '../src/types.ts';
import type { Creneau, ModeleGout, Recette, RepasPlanifie } from '../src/types.ts';
import { PREFS_TEST, ZERO, recettesFixture } from './fixtures.ts';

const base = recettesFixture().find((x) => x.id === 'plat-poulet-riz_complet-brocoli')!;
const mk = (id: string, proteinePrincipale: string, cuisine: string): Recette => ({ ...base, id, proteinePrincipale, cuisine });
const poulet = mk('poulet', 'poulet', 'francaise');
const boeuf = mk('boeuf', 'boeuf', 'asiatique');
const ita1 = mk('ita1', 'oeuf', 'italienne');
const ita2 = mk('ita2', 'lentilles', 'italienne');
const ita3 = mk('ita3', 'boeuf', 'italienne');
const recettes = new Map([poulet, boeuf, ita1, ita2, ita3].map((x) => [x.id, x]));

const repas = (date: string, creneau: Creneau, recetteId: string, extra: Partial<RepasPlanifie> = {}): RepasPlanifie => ({
  date, creneau, recetteId, facteur: 1, nutriments: ZERO, coutEur: 0, poidsG: 0, legumesG: 0, satiete: 0,
  origine: 'cuisine', statut: 'prevu', ...extra,
});
const viole = (r: Recette, c: Creneau, date: string, deja: RepasPlanifie[], g: ModeleGout = GOUT_VIDE, futurs: RepasPlanifie[] = []) =>
  violeVariete(r, c, date, deja, recettes, PREFS_TEST, g, futurs);
/** Le même plat, cuisiné le 10/12 au même créneau, revient-il `n` jours plus tard ? */
const revient = (c: Creneau, n: number, prefs = PREFS_TEST, g: ModeleGout = GOUT_VIDE): boolean => !violeVariete(
  poulet, c, ajouterJours('2026-12-10', n), [repas('2026-12-10', c, 'poulet')], recettes, prefs, g,
);

describe('violeVariete', () => {
  it('petit-déjeuner et collation : le même plat ne revient pas avant 3 jours', () => {
    expect(VARIETE_PETITS_JOURS).toBe(3);
    for (const c of ['petit_dejeuner', 'collation'] as const) {
      expect([1, 2, 3].map((n) => revient(c, n)), c).toEqual([false, false, true]);
      // vers l'avant aussi (futurs)
      const futur = (n: number) => viole(poulet, c, '2026-12-10', [], GOUT_VIDE, [repas(ajouterJours('2026-12-10', n), c, 'poulet')]);
      expect([1, 2, 3].map(futur), c).toEqual([true, true, false]);
    }
  });
  it('petits repas : le seuil de 3 jours ne dépasse jamais varieteJours ni varieteJoursFavori', () => {
    expect(revient('petit_dejeuner', 2, { ...PREFS_TEST, varieteJours: 2 })).toBe(true);
    expect(revient('collation', 1, { ...PREFS_TEST, varieteJours: 1 })).toBe(true);
    const favori = { ...GOUT_VIDE, favoris: ['poulet'] };
    expect(revient('petit_dejeuner', 2, { ...PREFS_TEST, varieteJoursFavori: 2 }, favori)).toBe(true);
    expect(revient('petit_dejeuner', 2, PREFS_TEST, favori)).toBe(false);
  });
  it('déjeuner et dîner gardent varieteJours (7 jours) et varieteJoursFavori (4 jours)', () => {
    for (const c of ['dejeuner', 'diner'] as const) {
      expect([1, 3, 6, 7].map((n) => revient(c, n)), c).toEqual([false, false, false, true]);
      const favori = { ...GOUT_VIDE, favoris: ['poulet'] };
      expect([3, 4].map((n) => revient(c, n, PREFS_TEST, favori)), c).toEqual([false, true]);
    }
  });
  it('règle 1 : même recette < 7 jours', () => {
    expect(viole(poulet, 'dejeuner', '2026-12-10', [repas('2026-12-04', 'collation', 'poulet')])).toBe(true);
    expect(viole(poulet, 'dejeuner', '2026-12-10', [repas('2026-12-03', 'collation', 'poulet')])).toBe(false);
  });
  it('règle 1 : favori seuil 4 jours', () => {
    const g = { ...GOUT_VIDE, favoris: ['poulet'] };
    expect(viole(poulet, 'dejeuner', '2026-12-10', [repas('2026-12-06', 'collation', 'poulet')], g)).toBe(false);
    expect(viole(poulet, 'dejeuner', '2026-12-10', [repas('2026-12-07', 'collation', 'poulet')], g)).toBe(true);
  });
  it('règle 1 : même jour viole', () => {
    expect(viole(poulet, 'diner', '2026-12-10', [repas('2026-12-10', 'dejeuner', 'poulet')])).toBe(true);
  });
  it('règle 1 : restes ignorés', () => {
    expect(viole(poulet, 'diner', '2026-12-10', [repas('2026-12-08', 'dejeuner', 'poulet', { origine: 'reste' })])).toBe(false);
  });
  it('règle 1 : repas mangé ailleurs ou désactivé ignorés, avant comme après (rien n’a été cuisiné)', () => {
    for (const statut of ['mange_ailleurs', 'desactive'] as const) {
      expect(viole(poulet, 'diner', '2026-12-10', [repas('2026-12-08', 'dejeuner', 'poulet', { statut })]), statut).toBe(false);
      expect(viole(poulet, 'diner', '2026-12-10', [], GOUT_VIDE, [repas('2026-12-12', 'diner', 'poulet', { statut })]), statut).toBe(false);
    }
    expect(viole(poulet, 'diner', '2026-12-10', [repas('2026-12-08', 'dejeuner', 'poulet', { statut: 'mange' })])).toBe(true);
  });
  it('règle 2 : recette écartée', () => {
    const g = { ...GOUT_VIDE, ecarteesJusquAu: { poulet: '2026-12-04' } };
    expect(viole(poulet, 'dejeuner', '2026-12-02', [], g)).toBe(true);
    expect(viole(poulet, 'dejeuner', '2026-12-04', [], g)).toBe(false);
  });
  it('règle 3 : même protéine sur repas principaux consécutifs', () => {
    const deja = [repas('2026-12-01', 'diner', 'poulet')];
    expect(viole(mk('p2', 'poulet', 'mexicaine'), 'dejeuner', '2026-12-02', deja)).toBe(true);
    expect(viole(boeuf, 'dejeuner', '2026-12-02', deja)).toBe(false);
    const dej = [repas('2026-12-02', 'dejeuner', 'poulet')];
    expect(viole(mk('p2', 'poulet', 'mexicaine'), 'diner', '2026-12-02', dej)).toBe(true);
  });
  it('règle 3 : repas mangé ailleurs, désactivé ou absent ignorés ; collation non concernée', () => {
    const p2 = mk('p2', 'poulet', 'mexicaine');
    expect(viole(p2, 'dejeuner', '2026-12-02', [repas('2026-12-01', 'diner', 'poulet', { statut: 'mange_ailleurs' })])).toBe(false);
    expect(viole(p2, 'dejeuner', '2026-12-02', [repas('2026-12-01', 'diner', 'poulet', { statut: 'desactive' })])).toBe(false);
    expect(viole(p2, 'dejeuner', '2026-12-02', [])).toBe(false);
    expect(viole(p2, 'collation', '2026-12-02', [repas('2026-12-01', 'diner', 'poulet')])).toBe(false);
    expect(viole(p2, 'dejeuner', '2026-12-02', [repas('2026-12-01', 'diner', 'inconnue')])).toBe(false);
  });
  it('règle 3 : un reste en repas principal précédent compte', () => {
    const deja = [repas('2026-12-01', 'diner', 'poulet', { origine: 'reste' })];
    expect(viole(mk('p2', 'poulet', 'mexicaine'), 'dejeuner', '2026-12-02', deja)).toBe(true);
    expect(viole(boeuf, 'dejeuner', '2026-12-02', deja)).toBe(false);
  });
  it('règle 1 : un repas cuisiné daté après `date` ne viole pas', () => {
    expect(viole(poulet, 'dejeuner', '2026-12-10', [repas('2026-12-12', 'collation', 'poulet')])).toBe(false);
  });
  it('règle 1 : un plat cuisiné dans `futurs` strictement après `date`, à moins de 7 jours, viole', () => {
    expect(viole(poulet, 'dejeuner', '2026-12-10', [], GOUT_VIDE, [repas('2026-12-16', 'diner', 'poulet')])).toBe(true);
    expect(viole(poulet, 'dejeuner', '2026-12-10', [], GOUT_VIDE, [repas('2026-12-17', 'diner', 'poulet')])).toBe(false);
    expect(viole(poulet, 'dejeuner', '2026-12-10', [], GOUT_VIDE, [repas('2026-12-10', 'diner', 'poulet')])).toBe(false);
    expect(viole(poulet, 'dejeuner', '2026-12-10', [], GOUT_VIDE, [repas('2026-12-11', 'diner', 'poulet', { origine: 'reste' })])).toBe(false);
    expect(viole(boeuf, 'dejeuner', '2026-12-10', [], GOUT_VIDE, [repas('2026-12-11', 'diner', 'poulet')])).toBe(false);
  });
  it('règle 1 : favori dans `futurs`, seuil 4 jours', () => {
    const g = { ...GOUT_VIDE, favoris: ['poulet'] };
    expect(viole(poulet, 'dejeuner', '2026-12-10', [], g, [repas('2026-12-13', 'diner', 'poulet')])).toBe(true);
    expect(viole(poulet, 'dejeuner', '2026-12-10', [], g, [repas('2026-12-14', 'diner', 'poulet')])).toBe(false);
  });
  it('règle 4 : ne compte que les repas principaux du jour, hors créneau évalué', () => {
    // Cas limite : deux repas italiens au même créneau principal (un seul en pratique).
    const deux = [repas('2026-12-01', 'dejeuner', 'ita1'), repas('2026-12-01', 'dejeuner', 'ita2')];
    expect(viole(ita3, 'diner', '2026-12-01', deux)).toBe(true);
    expect(viole(ita3, 'diner', '2026-12-01', deux.slice(0, 1))).toBe(false);
    expect(viole(ita3, 'diner', '2026-12-01', deux.map((m) => ({ ...m, statut: 'desactive' as const })))).toBe(false);
    expect(viole(ita3, 'dejeuner', '2026-12-01', deux)).toBe(false);
  });
  it('règle 4 : les cuisines du petit-déjeuner et de la collation ne comptent pas', () => {
    const horsPrincipaux = [repas('2026-12-01', 'petit_dejeuner', 'ita1'), repas('2026-12-01', 'collation', 'ita2')];
    expect(viole(ita3, 'diner', '2026-12-01', horsPrincipaux)).toBe(false);
    expect(viole(ita3, 'diner', '2026-12-01', [...horsPrincipaux, repas('2026-12-01', 'dejeuner', 'ita2')])).toBe(false);
  });
  it('règle 4 : jamais pour un petit-déjeuner ou une collation', () => {
    const deja = [
      repas('2026-12-01', 'dejeuner', 'ita1'), repas('2026-12-01', 'diner', 'ita2'), repas('2026-12-01', 'petit_dejeuner', 'ita2'),
    ];
    expect(viole(ita3, 'collation', '2026-12-01', deja)).toBe(false);
    expect(viole(ita3, 'petit_dejeuner', '2026-12-01', deja.slice(0, 2))).toBe(false);
  });
});
