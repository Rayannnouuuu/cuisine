import { clear, del, get, set } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErreurApi } from '../src/api.ts';
import { exporterDonnees, partagerExport, supprimerToutesMesDonnees } from '../src/donnees.ts';
import { supabase } from '../src/supabase.ts';

vi.mock('idb-keyval', () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn(), clear: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), auth: { signOut: vi.fn() } } }));

const rpc = vi.mocked(supabase.rpc);
const signOut = vi.mocked(supabase.auth.signOut);
const reponse = (data: unknown, error: { message: string } | null = null, status = error ? 400 : 200) =>
  ({ data, error, status }) as never;

/** IndexedDB simulé : un dictionnaire en mémoire, avec ce que l'appli y garde d'habitude. */
let magasin: Map<string, unknown>;
/** Ce qui s'est passé, dans l'ordre : effacements du magasin et déconnexion. */
let journal: string[];
const CLES = ['dernier-etat', 'courses-liste', 'courses-coches', 'coches-file', 'reference', 'affichage-profil', 'cuisine-etat-recettes'];

beforeEach(() => {
  magasin = new Map(CLES.map((k) => [k, { valeur: k }]));
  journal = [];
  vi.mocked(get).mockImplementation(async (k) => magasin.get(String(k)) as never);
  vi.mocked(set).mockImplementation(async (k, v) => void magasin.set(String(k), structuredClone(v)));
  vi.mocked(del).mockImplementation(async (k) => { journal.push(`del:${String(k)}`); magasin.delete(String(k)); });
  vi.mocked(clear).mockImplementation(async () => { journal.push('clear'); magasin.clear(); });
  signOut.mockImplementation(async () => {
    journal.push(`signOut:${magasin.size}`);
    return { error: null };
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('exporterDonnees', () => {
  it('rend un Blob JSON indenté du résultat de exporter_donnees', async () => {
    const donnees = { profil: { profil: { age: 41 } }, jours: [], retours: [{ id: 1, type: 'like' }] };
    rpc.mockResolvedValue(reponse(donnees));
    const b = await exporterDonnees();
    expect(rpc).toHaveBeenCalledWith('exporter_donnees');
    expect(b.type).toBe('application/json');
    expect(await b.text()).toBe(JSON.stringify(donnees, null, 2));
  });

  it('le téléphone se sait hors ligne : hors_ligne, sans requête', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const e = await exporterDonnees().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ErreurApi);
    expect(e).toMatchObject({ statut: 0, code: 'hors_ligne' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('requête qui n\'aboutit pas (statut 0) : hors_ligne', async () => {
    rpc.mockResolvedValue(reponse(null, { message: 'TypeError: Failed to fetch' }, 0));
    await expect(exporterDonnees()).rejects.toMatchObject({ code: 'hors_ligne' });
  });

  it('erreur du serveur : une ErreurApi qui n\'est pas hors_ligne', async () => {
    rpc.mockResolvedValue(reponse(null, { message: 'non_authentifie' }, 400));
    const e = await exporterDonnees().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ErreurApi);
    expect(e).toMatchObject({ statut: 400 });
    expect((e as ErreurApi).code).not.toBe('hors_ligne');
  });
});

describe('partagerExport', () => {
  const BLOB = new Blob(['{"profil":null}'], { type: 'application/json' });
  let liens: { href: string; download: string }[];
  let partager: ReturnType<typeof vi.fn<(d: ShareData) => Promise<void>>>;

  beforeEach(() => {
    liens = [];
    partager = vi.fn<(d: ShareData) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:export') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    Object.defineProperty(navigator, 'share', { configurable: true, value: partager });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      liens.push({ href: this.href, download: this.download });
    });
  });
  afterEach(() => {
    for (const cle of ['share', 'canShare'] as const) Reflect.deleteProperty(navigator, cle);
  });

  it('feuille de partage disponible pour un fichier : partage de cuisine-donnees-<date>.json', async () => {
    const peut = vi.fn(() => true);
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: peut });
    expect(await partagerExport(BLOB, '2026-12-09')).toBe('partage');
    const fichiers = partager.mock.calls[0]?.[0].files ?? [];
    expect(fichiers).toHaveLength(1);
    expect(fichiers[0]?.name).toBe('cuisine-donnees-2026-12-09.json');
    expect(fichiers[0]?.type).toBe('application/json');
    expect(peut).toHaveBeenCalledWith({ files: fichiers });
    expect(liens).toEqual([]);
  });

  it('sans feuille de partage : téléchargement par un lien temporaire', async () => {
    expect(await partagerExport(BLOB, '2026-12-09')).toBe('telechargement');
    expect(liens).toEqual([{ href: 'blob:export', download: 'cuisine-donnees-2026-12-09.json' }]);
    expect(URL.createObjectURL).toHaveBeenCalledWith(BLOB);
    expect(document.querySelector('a[download]')).toBeNull();
    expect(partager).not.toHaveBeenCalled();
  });

  it('partage de fichiers refusé par le navigateur (canShare faux) : téléchargement', async () => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false });
    expect(await partagerExport(BLOB, '2026-12-09')).toBe('telechargement');
    expect(partager).not.toHaveBeenCalled();
    expect(liens).toHaveLength(1);
  });

  it('feuille fermée sans rien choisir (AbortError) : rien de plus', async () => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    partager.mockRejectedValue(new DOMException('Share canceled', 'AbortError'));
    expect(await partagerExport(BLOB, '2026-12-09')).toBe('partage');
    expect(liens).toEqual([]);
  });

  it('partage refusé (geste trop ancien, NotAllowedError) : téléchargement à la place', async () => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    partager.mockRejectedValue(new DOMException('Not allowed', 'NotAllowedError'));
    expect(await partagerExport(BLOB, '2026-12-09')).toBe('telechargement');
    expect(liens).toHaveLength(1);
  });
});

describe('supprimerToutesMesDonnees', () => {
  it('hors ligne : rejet hors_ligne, rien n\'est effacé, pas de déconnexion', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const e = await supprimerToutesMesDonnees().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ErreurApi);
    expect(e).toMatchObject({ statut: 0, code: 'hors_ligne' });
    expect(rpc).not.toHaveBeenCalled();
    expect(magasin.size).toBe(CLES.length);
    expect(journal).toEqual([]);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('RPC en erreur : rejet, rien n\'est effacé, pas de déconnexion', async () => {
    rpc.mockResolvedValue(reponse(null, { message: 'permission denied' }, 403));
    await expect(supprimerToutesMesDonnees()).rejects.toBeInstanceOf(ErreurApi);
    expect(rpc).toHaveBeenCalledWith('supprimer_mes_donnees');
    expect(magasin.size).toBe(CLES.length);
    expect(journal).toEqual([]);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('requête coupée (rejet) : rejet hors_ligne, rien n\'est effacé', async () => {
    rpc.mockRejectedValue(new TypeError('Load failed'));
    await expect(supprimerToutesMesDonnees()).rejects.toMatchObject({ code: 'hors_ligne' });
    expect(magasin.size).toBe(CLES.length);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('succès : tous les caches de l\'appli sont effacés, puis la session est retirée de l\'appareil', async () => {
    rpc.mockResolvedValue(reponse(null));
    await supprimerToutesMesDonnees();
    expect(rpc).toHaveBeenCalledWith('supprimer_mes_donnees');
    expect(magasin.size).toBe(0);
    // La file des coches est vidée sous son verrou, puis tout le reste ; la déconnexion vient en dernier, magasin vide.
    expect(journal).toEqual(['del:coches-file', 'clear', 'signOut:0']);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('succès, même si IndexedDB refuse d\'effacer : la session est quand même retirée', async () => {
    rpc.mockResolvedValue(reponse(null));
    vi.mocked(del).mockRejectedValue(new Error('IndexedDB'));
    vi.mocked(clear).mockRejectedValue(new Error('IndexedDB'));
    await expect(supprimerToutesMesDonnees()).resolves.toBeUndefined();
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('succès, déconnexion en échec : la suppression est faite, pas d\'erreur', async () => {
    rpc.mockResolvedValue(reponse(null));
    signOut.mockRejectedValue(new Error('abonné en échec'));
    await expect(supprimerToutesMesDonnees()).resolves.toBeUndefined();
  });
});
