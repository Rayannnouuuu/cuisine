import { get, set } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chargerReference, DUREE_CACHE_MS, VERSION_REFERENCE } from '../src/reference.ts';
import { supabase } from '../src/supabase.ts';

vi.mock('idb-keyval', () => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({ supabase: { rpc: vi.fn() } }));

const lire = vi.mocked(get);
const ecrire = vi.mocked(set);
const rpc = vi.mocked(supabase.rpc);

const BRUTE = {
  ingredients: [{ id: 'lait', nom: 'Lait' }], recettes: [{ id: 'chili', nom: 'Chili' }], accompagnements: [{ id: 'pain', nom: 'Pain' }],
};
const reponse = (data: unknown, error: { message: string } | null = null) => ({ data, error }) as never;
const entree = (ageMs: number, version = VERSION_REFERENCE) => ({ version, le: Date.now() - ageMs, donnees: BRUTE });

beforeEach(() => {
  lire.mockResolvedValue(undefined);
  ecrire.mockResolvedValue(undefined);
  rpc.mockResolvedValue(reponse(BRUTE));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('chargerReference', () => {
  it('sans cache : charger_reference, mis en cache, rendu en tables par identifiant', async () => {
    const r = await chargerReference();
    expect(rpc).toHaveBeenCalledWith('charger_reference');
    expect(r.ingredients.get('lait')).toEqual({ id: 'lait', nom: 'Lait' });
    expect(r.recettes.get('chili')).toBeDefined();
    expect(r.accompagnements.get('pain')).toBeDefined();
    expect(ecrire).toHaveBeenCalledWith('reference', expect.objectContaining({ version: VERSION_REFERENCE, donnees: BRUTE }));
  });

  it('cache de moins de 24 h : servi tel quel, sans réseau', async () => {
    lire.mockResolvedValue(entree(DUREE_CACHE_MS - 60_000));
    const r = await chargerReference();
    expect(rpc).not.toHaveBeenCalled();
    expect(r.recettes.get('chili')).toBeDefined();
  });

  it('cache de plus de 24 h : rechargé', async () => {
    lire.mockResolvedValue(entree(DUREE_CACHE_MS + 60_000));
    await chargerReference();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(ecrire).toHaveBeenCalledTimes(1);
  });

  it('cache d\'une autre version : rechargé', async () => {
    lire.mockResolvedValue(entree(1000, VERSION_REFERENCE - 1));
    await chargerReference();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('le téléphone se sait hors ligne : le cache périmé tout de suite, sans attendre supabase-js', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    lire.mockResolvedValue(entree(DUREE_CACHE_MS + 60_000));
    rpc.mockReturnValue(new Promise(() => undefined) as never); // jeton expiré : la requête attendrait ~25 s
    const delai = new Promise<never>((_, ko) => { setTimeout(() => ko(new Error('chargerReference attend le réseau')), 200); });
    const r = await Promise.race([chargerReference(), delai]);
    expect(rpc).not.toHaveBeenCalled();
    expect(r.recettes.get('chili')).toBeDefined();
  });

  it('hors ligne et sans cache : la requête est quand même tentée (l\'erreur vient d\'elle)', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    rpc.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(chargerReference()).rejects.toThrow();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('réseau en échec : le cache périmé sert de repli', async () => {
    lire.mockResolvedValue(entree(5 * DUREE_CACHE_MS));
    rpc.mockRejectedValue(new TypeError('Failed to fetch'));
    const r = await chargerReference();
    expect(r.ingredients.get('lait')).toBeDefined();
    expect(ecrire).not.toHaveBeenCalled();
  });

  it('erreur du serveur : le cache périmé sert de repli', async () => {
    lire.mockResolvedValue(entree(5 * DUREE_CACHE_MS));
    rpc.mockResolvedValue(reponse(null, { message: 'permission denied' }));
    expect((await chargerReference()).recettes.size).toBe(1);
  });

  it('ni réseau ni cache : une erreur', async () => {
    rpc.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(chargerReference()).rejects.toThrow();
  });

  it('réponse illisible : une erreur, rien en cache', async () => {
    rpc.mockResolvedValue(reponse({ ingredients: [] }));
    await expect(chargerReference()).rejects.toThrow();
    expect(ecrire).not.toHaveBeenCalled();
  });

  it('IndexedDB indisponible : on charge quand même, sans planter', async () => {
    lire.mockRejectedValue(new Error('SecurityError'));
    ecrire.mockRejectedValue(new Error('QuotaExceededError'));
    expect((await chargerReference()).ingredients.size).toBe(1);
  });
});
