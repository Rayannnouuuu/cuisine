import { get, set } from 'idb-keyval';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appelerCuisine, ErreurApi } from '../src/api.ts';
import {
  appliquerRetour, chargerEtatRecettes, CLE_ETAT_RECETTES, envoyerRetourRecette, replier, TYPES_ETAT_RECETTES,
} from '../src/etatRecettes.ts';
import type { EtatRecettes } from '../src/etatRecettes.ts';
import { supabase } from '../src/supabase.ts';

vi.mock('idb-keyval', () => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({ supabase: { from: vi.fn() } }));
vi.mock('../src/api.ts', async (original) => ({ ...(await original<typeof import('../src/api.ts')>()), appelerCuisine: vi.fn() }));

const from = vi.mocked(supabase.from);
const appeler = vi.mocked(appelerCuisine);
let magasin: Map<string, unknown>;

/** Requête PostgREST simulée : chaque méthode est notée et renvoie la même chaîne, qui se résout en `resultat()`. */
function requete(resultat: () => Promise<unknown>) {
  const appels: [string, unknown[]][] = [];
  const chaine: Record<string, unknown> = {};
  for (const m of ['select', 'in', 'order']) {
    chaine[m] = (...a: unknown[]) => { appels.push([m, a]); return chaine; };
  }
  chaine.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => resultat().then(ok, ko);
  return { chaine, appels };
}

const ensembles = (e: EtatRecettes) => ({ favoris: [...e.favoris].sort(), exclues: [...e.exclues].sort() });
const PLAN = { jours: [], avertissements: [], achatsEnPlus: [] };

beforeEach(() => {
  magasin = new Map();
  vi.mocked(get).mockImplementation(async (k) => structuredClone(magasin.get(String(k))) as never);
  vi.mocked(set).mockImplementation(async (k, v) => void magasin.set(String(k), structuredClone(v)));
});

describe('replier', () => {
  it('favori puis retrait du favori : plus de favori', () => {
    expect(ensembles(replier([{ recette_id: 'a', type: 'favori' }, { recette_id: 'a', type: 'retrait_favori' }]))).toEqual({ favoris: [], exclues: [] });
  });

  it('exclusion, retrait, exclusion : le dernier retour l\'emporte', () => {
    const lignes = [
      { recette_id: 'b', type: 'exclusion' }, { recette_id: 'b', type: 'retrait_exclusion' }, { recette_id: 'b', type: 'exclusion' },
    ];
    expect(ensembles(replier(lignes))).toEqual({ favoris: [], exclues: ['b'] });
    expect(ensembles(replier(lignes.slice(0, 2)))).toEqual({ favoris: [], exclues: [] });
  });

  it('un retrait seul ne fait rien ; un type inconnu est ignoré', () => {
    expect(ensembles(replier([
      { recette_id: 'c', type: 'retrait_exclusion' }, { recette_id: 'a', type: 'favori' }, { recette_id: 'a', type: 'like' },
      { recette_id: 'a', type: 'nimporte' }, { recette_id: 'd', type: 'exclusion' },
    ]))).toEqual({ favoris: ['a'], exclues: ['d'] });
  });

  it('appliquerRetour ne modifie pas l\'état reçu', () => {
    const avant: EtatRecettes = { favoris: new Set(['a']), exclues: new Set() };
    const apres = appliquerRetour(avant, 'a', 'retrait_favori');
    expect([...avant.favoris]).toEqual(['a']);
    expect(apres.favoris.size).toBe(0);
  });
});

describe('chargerEtatRecettes', () => {
  it('lit les retours de favori et d\'exclusion, dans l\'ordre, et les garde sur le téléphone', async () => {
    const { chaine, appels } = requete(async () => ({
      data: [{ recette_id: 'a', type: 'favori' }, { recette_id: 'b', type: 'exclusion' }, { recette_id: 'a', type: 'retrait_favori' }],
      error: null,
    }));
    from.mockReturnValue(chaine as never);
    const etat = await chargerEtatRecettes();
    expect(from).toHaveBeenCalledWith('retour');
    expect(appels).toEqual([
      ['select', ['recette_id,type']], ['in', ['type', [...TYPES_ETAT_RECETTES]]], ['order', ['cree_le']], ['order', ['id']],
    ]);
    expect(TYPES_ETAT_RECETTES).toEqual(['favori', 'retrait_favori', 'exclusion', 'retrait_exclusion']);
    expect(ensembles(etat)).toEqual({ favoris: [], exclues: ['b'] });
    expect(magasin.get(CLE_ETAT_RECETTES)).toEqual({ favoris: [], exclues: ['b'] });
    expect(CLE_ETAT_RECETTES).toBe('cuisine-etat-recettes');
  });

  it('hors ligne : l\'état gardé, sans requête', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    magasin.set(CLE_ETAT_RECETTES, { favoris: ['a'], exclues: ['b'] });
    expect(ensembles(await chargerEtatRecettes())).toEqual({ favoris: ['a'], exclues: ['b'] });
    expect(from).not.toHaveBeenCalled();
  });

  it('hors ligne et rien de gardé : état vide', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(ensembles(await chargerEtatRecettes())).toEqual({ favoris: [], exclues: [] });
  });

  it('erreur de la base ou du réseau : l\'état gardé, sinon vide', async () => {
    magasin.set(CLE_ETAT_RECETTES, { favoris: ['a'], exclues: [] });
    from.mockReturnValue(requete(async () => ({ data: null, error: { message: 'permission denied' } })).chaine as never);
    expect(ensembles(await chargerEtatRecettes())).toEqual({ favoris: ['a'], exclues: [] });
    from.mockReturnValue(requete(() => Promise.reject(new TypeError('Failed to fetch'))).chaine as never);
    expect(ensembles(await chargerEtatRecettes())).toEqual({ favoris: ['a'], exclues: [] });
    magasin.clear();
    expect(ensembles(await chargerEtatRecettes())).toEqual({ favoris: [], exclues: [] });
  });

  it('cache illisible ou IndexedDB indisponible : état vide, sans planter', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    magasin.set(CLE_ETAT_RECETTES, { favoris: 'a' });
    expect(ensembles(await chargerEtatRecettes())).toEqual({ favoris: [], exclues: [] });
    vi.mocked(get).mockRejectedValue(new Error('SecurityError'));
    expect(ensembles(await chargerEtatRecettes())).toEqual({ favoris: [], exclues: [] });
  });
});

describe('envoyerRetourRecette', () => {
  it('envoie le retour, rend le plan du serveur et met l\'état gardé à jour', async () => {
    magasin.set(CLE_ETAT_RECETTES, { favoris: ['a'], exclues: ['b'] });
    appeler.mockResolvedValue(PLAN);
    expect(await envoyerRetourRecette('c', 'exclusion')).toBe(PLAN);
    expect(appeler).toHaveBeenCalledWith({ action: 'retour', recetteId: 'c', type: 'exclusion' });
    expect(magasin.get(CLE_ETAT_RECETTES)).toEqual({ favoris: ['a'], exclues: ['b', 'c'] });
    await envoyerRetourRecette('b', 'retrait_exclusion');
    expect(magasin.get(CLE_ETAT_RECETTES)).toEqual({ favoris: ['a'], exclues: ['c'] });
  });

  it('échec : l\'erreur remonte, l\'état gardé ne change pas', async () => {
    magasin.set(CLE_ETAT_RECETTES, { favoris: [], exclues: [] });
    appeler.mockRejectedValue(new ErreurApi(0, 'hors_ligne'));
    await expect(envoyerRetourRecette('a', 'favori')).rejects.toMatchObject({ code: 'hors_ligne' });
    expect(magasin.get(CLE_ETAT_RECETTES)).toEqual({ favoris: [], exclues: [] });
  });

  it('IndexedDB refuse d\'écrire : le retour réussi est quand même rendu', async () => {
    appeler.mockResolvedValue(PLAN);
    vi.mocked(set).mockRejectedValue(new Error('QuotaExceededError'));
    expect(await envoyerRetourRecette('a', 'favori')).toBe(PLAN);
  });
});
