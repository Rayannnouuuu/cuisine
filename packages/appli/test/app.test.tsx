import { AuthRetryableFetchError } from '@supabase/supabase-js';
import type { AuthChangeEvent, Session, Subscription } from '@supabase/supabase-js';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
let emettre: (e: AuthChangeEvent, s: Session | null) => void = () => {};

beforeEach(() => {
  auth.getSession.mockResolvedValue({ data: { session: SESSION }, error: null });
  auth.onAuthStateChange.mockImplementation((rappel) => {
    emettre = (e, s) => { void rappel(e, s); };
    return { data: { subscription: { unsubscribe: vi.fn() } as unknown as Subscription } };
  });
  appeler.mockResolvedValue(PLAN);
});

const titre = (nom: string | RegExp) => screen.findByRole('heading', { level: 1, name: nom });

describe('App', () => {
  it('sans session : l\'écran de connexion', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    render(<App />);
    expect(await titre('Connexion')).toBeInTheDocument();
    expect(appeler).not.toHaveBeenCalled();
  });

  it('connecté, assurer répond 200 : l\'écran du jour et la barre de navigation', async () => {
    const u = userEvent.setup();
    render(<App />);
    expect(await titre("Aujourd'hui")).toBeInTheDocument();
    expect(appeler).toHaveBeenCalledWith({ action: 'assurer' });
    const barre = screen.getByRole('navigation', { name: 'Navigation principale' });
    expect(barre).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Aujourd'hui" })).toHaveAttribute('aria-current', 'page');
    await u.click(screen.getByRole('button', { name: 'Courses' }));
    expect(await titre('Courses')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Courses' })).toHaveAttribute('aria-current', 'page');
    await u.click(screen.getByRole('button', { name: 'Réglages' }));
    expect(await titre('Réglages')).toBeInTheDocument();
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
    expect(await titre("Aujourd'hui")).toBeInTheDocument();
  });

  it('session expirée sans réseau pour la rafraîchir : l\'appli s\'ouvre quand même, avec un message clair', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) });
    appeler.mockRejectedValue(new ErreurApi(0, 'hors_ligne'));
    render(<App />);
    expect(await screen.findByText(/Pas de réseau/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Connexion' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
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
