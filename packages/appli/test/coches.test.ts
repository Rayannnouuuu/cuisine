import { del, get, set } from 'idb-keyval';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lireFile, mettreEnFileCoche, oublierFileCoches, viderFileCoches } from '../src/cache.ts';
import type { OperationCoche } from '../src/cache.ts';

vi.mock('idb-keyval', () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({ supabase: { from: vi.fn() } }));

/** IndexedDB simulé : un dictionnaire en mémoire, partagé par toutes les « instances » du module. */
let magasin: Map<string, unknown>;
beforeEach(() => {
  magasin = new Map();
  vi.mocked(get).mockImplementation(async (k) => magasin.get(String(k)) as never);
  vi.mocked(set).mockImplementation(async (k, v) => void magasin.set(String(k), structuredClone(v)));
  vi.mocked(del).mockImplementation(async (k) => void magasin.delete(String(k)));
});

const resume = (o: OperationCoche) => `${o.coche ? '+' : '-'}${o.ingredientId}`;

describe('file des coches', () => {
  it('cocher, décocher, cocher hors ligne : 3 opérations, envoyées dans l\'ordre', async () => {
    await mettreEnFileCoche('L1', 'lait', true);
    await mettreEnFileCoche('L1', 'lait', false);
    await mettreEnFileCoche('L1', 'lait', true);
    const envoyees: string[] = [];
    const n = await viderFileCoches(async (o) => void envoyees.push(`${o.listeId}${resume(o)}`));
    expect(envoyees).toEqual(['L1+lait', 'L1-lait', 'L1+lait']);
    expect(n).toBe(3);
    expect(await lireFile()).toEqual([]);
  });

  it('un échec au deuxième envoi : 1 envoyée, 2 restantes, l\'ordre est gardé', async () => {
    await mettreEnFileCoche('L1', 'a', true);
    await mettreEnFileCoche('L1', 'b', true);
    await mettreEnFileCoche('L1', 'c', false);
    const envoyer = vi.fn<(o: OperationCoche) => Promise<void>>()
      .mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('réseau'));
    expect(await viderFileCoches(envoyer)).toBe(1);
    expect(envoyer).toHaveBeenCalledTimes(2);
    expect((await lireFile()).map(resume)).toEqual(['+b', '-c']);
    const envoyees: string[] = [];
    expect(await viderFileCoches(async (o) => void envoyees.push(resume(o)))).toBe(2);
    expect(envoyees).toEqual(['+b', '-c']);
  });

  it('la file survit à une nouvelle instance du module (appli fermée puis rouverte)', async () => {
    await mettreEnFileCoche('L1', 'lait', true);
    await mettreEnFileCoche('L1', 'oeufs', false);
    vi.resetModules();
    const neuf = await import('../src/cache.ts');
    expect((await neuf.lireFile()).map(resume)).toEqual(['+lait', '-oeufs']);
    const envoyees: string[] = [];
    await neuf.viderFileCoches(async (o) => void envoyees.push(resume(o)));
    expect(envoyees).toEqual(['+lait', '-oeufs']);
  });

  it('une coche ajoutée pendant un vidage part aussi, après les précédentes', async () => {
    await mettreEnFileCoche('L1', 'a', true);
    const envoyees: string[] = [];
    let ajoute = false;
    const n = await viderFileCoches(async (o) => {
      envoyees.push(resume(o));
      if (!ajoute) { ajoute = true; await mettreEnFileCoche('L1', 'b', true); }
    });
    expect(envoyees).toEqual(['+a', '+b']);
    expect(n).toBe(2);
  });

  it('deux vidages simultanés n\'envoient jamais deux fois la même opération', async () => {
    await mettreEnFileCoche('L1', 'a', true);
    await mettreEnFileCoche('L1', 'b', true);
    const envoyees: string[] = [];
    const envoyer = async (o: OperationCoche) => { await Promise.resolve(); envoyees.push(resume(o)); };
    await Promise.all([viderFileCoches(envoyer), viderFileCoches(envoyer)]);
    expect(envoyees).toEqual(['+a', '+b']);
  });

  it('retrait impossible (écriture IndexedDB refusée) : le vidage s\'arrête au lieu de renvoyer la même opération en boucle', async () => {
    await mettreEnFileCoche('L1', 'lait', true);
    vi.mocked(set).mockRejectedValue(new Error('QuotaExceededError'));
    const envoyer = vi.fn(async () => {});
    const n = await viderFileCoches(envoyer);
    expect(envoyer).toHaveBeenCalledTimes(1);
    expect(n).toBe(1);
  });

  it('oublier la file pendant un vidage (« Tout supprimer ») : la suite n\'est pas envoyée, la file reste vide', async () => {
    await mettreEnFileCoche('L1', 'a', true);
    await mettreEnFileCoche('L1', 'b', true);
    const envoyees: string[] = [];
    let liberer: () => void = () => {};
    const vidage = viderFileCoches(async (o) => {
      envoyees.push(resume(o));
      if (envoyees.length === 1) await new Promise<void>((ok) => { liberer = ok; });
    });
    await vi.waitFor(() => expect(envoyees).toEqual(['+a']));
    await oublierFileCoches();
    liberer();
    await vidage;
    expect(envoyees).toEqual(['+a']);
    expect(await lireFile()).toEqual([]);
    expect(magasin.has('coches-file') ? magasin.get('coches-file') : []).toEqual([]);
  });

  it('IndexedDB indisponible : pas de plantage', async () => {
    vi.mocked(get).mockRejectedValue(new Error('SecurityError'));
    expect(await lireFile()).toEqual([]);
    expect(await viderFileCoches(async () => undefined)).toBe(0);
    vi.mocked(del).mockRejectedValue(new Error('SecurityError'));
    await expect(oublierFileCoches()).resolves.toBeUndefined();
  });
});
