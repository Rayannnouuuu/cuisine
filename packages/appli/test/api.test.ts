import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';
import type { Session } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appelerCuisine, ErreurApi } from '../src/api.ts';
import type { ReponsePlan } from '../src/api.ts';
import { CLE_PUBLIABLE, URL_SUPABASE } from '../src/config.ts';
import { supabase } from '../src/supabase.ts';

vi.mock('../src/supabase.ts', () => ({
  supabase: { auth: { getSession: vi.fn(), refreshSession: vi.fn(), signOut: vi.fn() } },
}));

const auth = vi.mocked(supabase.auth);
const session = (jeton: string): Session => ({
  access_token: jeton, refresh_token: `r-${jeton}`, expires_in: 3600, expires_at: 2_000_000_000, token_type: 'bearer',
  user: { id: 'u', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '2026-12-01T00:00:00Z' },
});
const PLAN: ReponsePlan = { jours: [], avertissements: [], achatsEnPlus: [] };
const reponse = (status: number, corps: unknown): Response =>
  new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json' } });

let fetchSimule: ReturnType<typeof vi.fn<typeof fetch>>;
const entetes = (appel: number): Headers => new Headers(fetchSimule.mock.calls[appel]?.[1]?.headers);

async function erreurDe(p: Promise<unknown>): Promise<ErreurApi> {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(ErreurApi);
  return e as ErreurApi;
}

beforeEach(() => {
  fetchSimule = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchSimule);
  auth.getSession.mockResolvedValue({ data: { session: session('A') }, error: null });
  auth.signOut.mockResolvedValue({ error: null });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('appelerCuisine', () => {
  it('envoie l\'action en POST à la fonction, avec Authorization et apikey', async () => {
    fetchSimule.mockResolvedValueOnce(reponse(200, PLAN));
    await expect(appelerCuisine<ReponsePlan>({ action: 'assurer' })).resolves.toEqual(PLAN);
    expect(fetchSimule).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSimule.mock.calls[0]!;
    expect(url).toBe(`${URL_SUPABASE}/functions/v1/cuisine`);
    expect(init?.method).toBe('POST');
    expect(entetes(0).get('Authorization')).toBe('Bearer A');
    expect(entetes(0).get('apikey')).toBe(CLE_PUBLIABLE);
    expect(entetes(0).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(init?.body))).toEqual({ action: 'assurer' });
  });

  it('401 : rafraîchit la session puis rejoue une seule fois avec le nouveau jeton', async () => {
    fetchSimule.mockResolvedValueOnce(reponse(401, { erreur: 'non_authentifie' })).mockResolvedValueOnce(reponse(200, PLAN));
    auth.refreshSession.mockResolvedValue({ data: { session: session('B'), user: session('B').user }, error: null });
    await expect(appelerCuisine({ action: 'statut', date: '2026-12-08', creneau: 'diner', statut: 'prevu' })).resolves.toEqual(PLAN);
    expect(auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(fetchSimule).toHaveBeenCalledTimes(2);
    expect(entetes(1).get('Authorization')).toBe('Bearer B');
    expect(JSON.parse(String(fetchSimule.mock.calls[1]?.[1]?.body))).toEqual(
      { action: 'statut', date: '2026-12-08', creneau: 'diner', statut: 'prevu' },
    );
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('deux 401 : ErreurApi(401, non_authentifie), sans troisième appel, et retour à la connexion', async () => {
    fetchSimule.mockResolvedValue(reponse(401, { erreur: 'non_authentifie' }));
    auth.refreshSession.mockResolvedValue({ data: { session: session('B'), user: session('B').user }, error: null });
    const e = await erreurDe(appelerCuisine({ action: 'assurer' }));
    expect(e.statut).toBe(401);
    expect(e.code).toBe('non_authentifie');
    expect(fetchSimule).toHaveBeenCalledTimes(2);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('rafraîchissement refusé : ErreurApi(401) sans rejeu', async () => {
    fetchSimule.mockResolvedValue(reponse(401, { erreur: 'non_authentifie' }));
    auth.refreshSession.mockResolvedValue({
      data: { session: null, user: null }, error: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'),
    });
    const e = await erreurDe(appelerCuisine({ action: 'assurer' }));
    expect(e.statut).toBe(401);
    expect(fetchSimule).toHaveBeenCalledTimes(1);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('sans session : ErreurApi(401) sans appel réseau', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    const e = await erreurDe(appelerCuisine({ action: 'assurer' }));
    expect(e.statut).toBe(401);
    expect(e.code).toBe('non_authentifie');
    expect(fetchSimule).not.toHaveBeenCalled();
  });

  it('erreur réseau : ErreurApi(0, hors_ligne), la session est gardée', async () => {
    fetchSimule.mockRejectedValueOnce(new TypeError('Load failed'));
    const e = await erreurDe(appelerCuisine({ action: 'autre_chose', date: '2026-12-08', creneau: 'diner' }));
    expect(e.statut).toBe(0);
    expect(e.code).toBe('hors_ligne');
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('session expirée et pas de réseau pour la rafraîchir : hors_ligne, pas de déconnexion', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) });
    const e = await erreurDe(appelerCuisine({ action: 'assurer' }));
    expect(e.statut).toBe(0);
    expect(e.code).toBe('hors_ligne');
    expect(fetchSimule).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('le téléphone se sait hors ligne : hors_ligne aussitôt, sans attendre supabase-js (jeton expiré : ~25 s de réessais)', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    auth.getSession.mockReturnValue(new Promise(() => undefined)); // rafraîchissement hors ligne en cours, sans fin
    const delai = new Promise<never>((_, ko) => { setTimeout(() => ko(new Error('appelerCuisine attend getSession')), 200); });
    const e = await Promise.race([erreurDe(appelerCuisine({ action: 'assurer' })), delai]);
    expect(e).toMatchObject({ statut: 0, code: 'hors_ligne' });
    expect(auth.getSession).not.toHaveBeenCalled();
    expect(fetchSimule).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('{ erreur: "jour_passe", details: [] } en 409 : ErreurApi(409, jour_passe)', async () => {
    fetchSimule.mockResolvedValueOnce(reponse(409, { erreur: 'jour_passe', details: [] }));
    const e = await erreurDe(appelerCuisine({ action: 'regenerer', date: '2026-12-01' }));
    expect(e.statut).toBe(409);
    expect(e.code).toBe('jour_passe');
    expect(e.details).toEqual([]);
  });

  it('400 reglages_invalides : les raisons du serveur sont gardées', async () => {
    fetchSimule.mockResolvedValueOnce(reponse(400, { erreur: 'reglages_invalides', details: ['age : entre 14 et 100'] }));
    const e = await erreurDe(appelerCuisine({ action: 'courses' }));
    expect(e).toMatchObject({ statut: 400, code: 'reglages_invalides', details: ['age : entre 14 et 100'] });
  });

  it('réponse illisible (passerelle en panne) : ErreurApi(502, reponse_invalide)', async () => {
    fetchSimule.mockResolvedValueOnce(new Response('<html>Bad gateway</html>', { status: 502 }));
    const e = await erreurDe(appelerCuisine({ action: 'courses_faites' }));
    expect(e).toMatchObject({ statut: 502, code: 'reponse_invalide', details: [] });
  });
});
