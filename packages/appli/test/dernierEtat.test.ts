import { del, get, set } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReponsePlan } from '../src/api.ts';
import { ecrireDernierEtat, lireDernierEtat, oublierDernierEtat } from '../src/cache.ts';

vi.mock('idb-keyval', () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({ supabase: { from: vi.fn() } }));

/** IndexedDB simulé : un dictionnaire en mémoire. */
let magasin: Map<string, unknown>;
beforeEach(() => {
  magasin = new Map();
  vi.mocked(get).mockImplementation(async (k) => magasin.get(String(k)) as never);
  vi.mocked(set).mockImplementation(async (k, v) => void magasin.set(String(k), structuredClone(v)));
  vi.mocked(del).mockImplementation(async (k) => void magasin.delete(String(k)));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 8, 7, 31));
});
afterEach(() => {
  vi.useRealTimers();
});

const PLAN: ReponsePlan = { jours: [], avertissements: ['variete'], achatsEnPlus: ['lait'] };

describe('dernier état (dernier plan reçu du serveur)', () => {
  it('écrit le plan avec son horodatage, puis le relit', async () => {
    await ecrireDernierEtat(PLAN);
    expect(await lireDernierEtat()).toEqual({ le: new Date(2026, 11, 8, 7, 31).getTime(), plan: PLAN });
  });

  it('le dernier écrit remplace le précédent', async () => {
    await ecrireDernierEtat(PLAN);
    vi.setSystemTime(new Date(2026, 11, 8, 12, 0));
    const suivant: ReponsePlan = { jours: [], avertissements: [], achatsEnPlus: [] };
    await ecrireDernierEtat(suivant);
    expect(await lireDernierEtat()).toEqual({ le: new Date(2026, 11, 8, 12, 0).getTime(), plan: suivant });
  });

  it('rien d\'enregistré : undefined', async () => {
    expect(await lireDernierEtat()).toBeUndefined();
  });

  it('une valeur de mauvaise forme n\'est jamais servie', async () => {
    for (const v of [
      'texte', 42, null, { plan: PLAN }, { le: 'hier', plan: PLAN }, { le: 1, plan: { jours: 'x' } },
      { le: 1, plan: { jours: [], avertissements: 'x', achatsEnPlus: [] } }, { le: 1, plan: { jours: [{}], avertissements: [], achatsEnPlus: [] } },
    ]) {
      magasin.set('dernier-etat', v);
      expect(await lireDernierEtat(), JSON.stringify(v)).toBeUndefined();
    }
  });

  it('IndexedDB indisponible : la lecture donne undefined, l\'écriture et l\'oubli ne lèvent jamais', async () => {
    vi.mocked(get).mockRejectedValue(new Error('IndexedDB'));
    vi.mocked(set).mockRejectedValue(new Error('IndexedDB'));
    vi.mocked(del).mockImplementation(() => { throw new ReferenceError('indexedDB is not defined'); });
    expect(await lireDernierEtat()).toBeUndefined();
    await expect(ecrireDernierEtat(PLAN)).resolves.toBeUndefined();
    await expect(oublierDernierEtat()).resolves.toBeUndefined();
  });

  it('oublier efface le dernier état', async () => {
    await ecrireDernierEtat(PLAN);
    await oublierDernierEtat();
    expect(await lireDernierEtat()).toBeUndefined();
  });
});
