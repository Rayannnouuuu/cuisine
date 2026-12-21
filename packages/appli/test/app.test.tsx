import { AuthRetryableFetchError } from '@supabase/supabase-js';
import type { AuthChangeEvent, Session, Subscription } from '@supabase/supabase-js';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appelerCuisine, ErreurApi } from '../src/api.ts';
import type { ReponsePlan } from '../src/api.ts';
import { App } from '../src/App.tsx';
import { supabase } from '../src/supabase.ts';

vi.mock('../src/supabase.ts', () => ({
  supabase: {
    auth: { getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn(), signInWithPassword: vi.fn(), signUp: vi.fn() },
  },
}));
vi.mock('../src/api.ts', async (original) => ({ ...(await original<typeof import('../src/api.ts')>()), appelerCuisine: vi.fn() }));

const auth = vi.mocked(supabase.auth);
const appeler = vi.mocked(appelerCuisine);
const SESSION = { access_token: 'A', refresh_token: 'R' } as Session;
const PLAN: ReponsePlan = { jours: [], avertissements: [], achatsEnPlus: [] };
/** Abonnés à onAuthStateChange (App, puis l'espace connecté) : un événement est remis à chacun, comme supabase-js. */
const abonnes = new Set<(e: AuthChangeEvent, s: Session | null) => void>();
const emettre = (e: AuthChangeEvent, s: Session | null): void => { for (const rappel of [...abonnes]) void rappel(e, s); };
/** La session telle que supabase-js la garde dans le stockage local (clé `cuisine-session`), jeton d'accès expiré. */
const SESSION_GARDEE = {
  access_token: 'A', refresh_token: 'R', token_type: 'bearer', expires_in: 3600, expires_at: 1_700_000_000,
  user: { id: 'u', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' },
};

beforeEach(() => {
  abonnes.clear();
  auth.getSession.mockResolvedValue({ data: { session: SESSION }, error: null });
  auth.onAuthStateChange.mockImplementation((rappel) => {
    abonnes.add(rappel);
    return { data: { subscription: { unsubscribe: vi.fn(() => { abonnes.delete(rappel); }) } as unknown as Subscription } };
  });
  appeler.mockResolvedValue(PLAN);
});
afterEach(() => {
  window.history.replaceState({}, '', '/');
  localStorage.clear();
});

const titre = (nom: string | RegExp) => screen.findByRole('heading', { level: 1, name: nom });

describe('App', () => {
  it('sans session : l\'écran de connexion', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    render(<App />);
    expect(await titre('Connexion')).toBeInTheDocument();
    expect(appeler).not.toHaveBeenCalled();
  });

  it('connecté, assurer répond 200 : Progrès s\'ouvre en premier, avec la barre de navigation', async () => {
    const u = userEvent.setup();
    render(<App />);
    expect(await titre('Progrès')).toBeInTheDocument();
    expect(appeler).toHaveBeenCalledWith({ action: 'assurer' });
    const barre = screen.getByRole('navigation', { name: 'Navigation principale' });
    expect(barre).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Progrès' })).toHaveAttribute('aria-current', 'page');
    await u.click(screen.getByRole('button', { name: "Aujourd'hui" }));
    expect(await titre("Aujourd'hui")).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Courses' }));
    expect(await titre('Courses')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Courses' })).toHaveAttribute('aria-current', 'page');
    await u.click(screen.getByRole('button', { name: 'Réglages' }));
    expect(await titre('Réglages')).toBeInTheDocument();
  });

  it('la barre a cinq onglets, dans l\'ordre : Progrès, Aujourd\'hui, Recettes, Courses, Réglages', async () => {
    const u = userEvent.setup();
    render(<App />);
    expect(await titre('Progrès')).toBeInTheDocument();
    const barre = screen.getByRole('navigation', { name: 'Navigation principale' });
    expect(within(barre).getAllByRole('button').map((b) => b.textContent)).toEqual(['Progrès', "Aujourd'hui", 'Recettes', 'Courses', 'Réglages']);
    await u.click(within(barre).getByRole('button', { name: 'Recettes' }));
    expect(await titre('Recettes')).toBeInTheDocument();
    expect(within(barre).getByRole('button', { name: 'Recettes' })).toHaveAttribute('aria-current', 'page');
    await u.click(within(barre).getByRole('button', { name: "Aujourd'hui" }));
    expect(await titre("Aujourd'hui")).toBeInTheDocument();
  });

  it('ouverte avec ?jour= (notification du matin) : l\'appli s\'ouvre sur Aujourd\'hui', async () => {
    window.history.replaceState({}, '', '/?jour=2026-12-21');
    render(<App />);
    expect(await titre("Aujourd'hui")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Aujourd'hui" })).toHaveAttribute('aria-current', 'page');
  });

  it('assurer répond 409 profil_absent : le premier lancement, sans barre de navigation', async () => {
    appeler.mockRejectedValue(new ErreurApi(409, 'profil_absent'));
    render(<App />);
    expect(await titre('Bienvenue')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('session refusée (401 après rejeu) : retour à la connexion, sans plantage', async () => {
    appeler.mockImplementation(async () => {
      emettre('SIGNED_OUT', null); // ce que fait appelerCuisine en se déconnectant localement
      throw new ErreurApi(401, 'non_authentifie');
    });
    render(<App />);
    expect(await titre('Connexion')).toBeInTheDocument();
  });

  it('connexion réussie (SIGNED_IN) : la suite s\'affiche', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    render(<App />);
    expect(await titre('Connexion')).toBeInTheDocument();
    act(() => emettre('SIGNED_IN', SESSION));
    expect(await titre('Progrès')).toBeInTheDocument();
  });

  it('session expirée sans réseau pour la rafraîchir : l\'appli s\'ouvre quand même, avec un message clair', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) });
    appeler.mockRejectedValue(new ErreurApi(0, 'hors_ligne'));
    render(<App />);
    expect(await screen.findByText(/Pas de réseau/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Connexion' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
  });

  it('session gardée sur le téléphone : l\'espace connecté s\'ouvre sans attendre getSession (rafraîchissement hors ligne de ~25 s)', async () => {
    localStorage.setItem('cuisine-session', JSON.stringify(SESSION_GARDEE));
    auth.getSession.mockReturnValue(new Promise(() => undefined));
    render(<App />);
    expect(await titre('Progrès')).toBeInTheDocument();
    expect(appeler).toHaveBeenCalledWith({ action: 'assurer' });
    expect(screen.queryByRole('heading', { name: 'Connexion' })).not.toBeInTheDocument();
  });

  it('session gardée, puis SIGNED_OUT (session refusée) : retour à la connexion', async () => {
    localStorage.setItem('cuisine-session', JSON.stringify(SESSION_GARDEE));
    auth.getSession.mockReturnValue(new Promise(() => undefined));
    render(<App />);
    expect(await titre('Progrès')).toBeInTheDocument();
    act(() => emettre('SIGNED_OUT', null));
    expect(await titre('Connexion')).toBeInTheDocument();
  });

  it('session gardée mais getSession n\'en trouve aucune, sans erreur réseau : la connexion', async () => {
    localStorage.setItem('cuisine-session', JSON.stringify(SESSION_GARDEE));
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    render(<App />);
    expect(await titre('Connexion')).toBeInTheDocument();
  });

  it('stockage local vide, illisible ou sans session complète : on attend getSession', async () => {
    for (const brut of [null, 'pas du JSON', JSON.stringify({ access_token: 'A' }), JSON.stringify(null)]) {
      localStorage.clear();
      if (brut !== null) localStorage.setItem('cuisine-session', brut);
      auth.getSession.mockReturnValue(new Promise(() => undefined));
      const vue = render(<App />);
      await act(async () => { await Promise.resolve(); });
      expect(screen.queryByRole('heading', { level: 1 }), String(brut)).not.toBeInTheDocument();
      expect(appeler, String(brut)).not.toHaveBeenCalled();
      vue.unmount();
    }
  });

  it('bannière « Hors ligne » visible quand navigator.onLine est faux, retirée au retour du réseau', async () => {
    const enLigne = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<App />);
    expect(await screen.findByText('Hors ligne')).toBeInTheDocument();
    enLigne.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event('online')); });
    expect(screen.queryByText('Hors ligne')).not.toBeInTheDocument();
  });
});
