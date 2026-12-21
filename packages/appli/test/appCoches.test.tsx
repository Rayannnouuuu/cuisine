import type { AuthChangeEvent, Session, Subscription } from '@supabase/supabase-js';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appelerCuisine } from '../src/api.ts';
import type { ReponsePlan } from '../src/api.ts';
import { App } from '../src/App.tsx';
import { envoyerCoche, useVidageFile, viderFileCoches } from '../src/cache.ts';
import { supabase } from '../src/supabase.ts';

vi.mock('../src/supabase.ts', () => ({
  supabase: {
    auth: { getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() },
    from: vi.fn(),
  },
}));
vi.mock('../src/api.ts', async (original) => ({ ...(await original<typeof import('../src/api.ts')>()), appelerCuisine: vi.fn() }));
vi.mock('../src/cache.ts', async (original) => ({
  ...(await original<typeof import('../src/cache.ts')>()), useVidageFile: vi.fn(), viderFileCoches: vi.fn(),
}));

const auth = vi.mocked(supabase.auth);
const SESSION = { access_token: 'A', refresh_token: 'R' } as Session;
const PLAN: ReponsePlan = { jours: [], avertissements: [], achatsEnPlus: [] };

const abonnes = new Set<(e: AuthChangeEvent, s: Session | null) => void>();
const emettre = (e: AuthChangeEvent): void => { for (const rappel of [...abonnes]) void rappel(e, SESSION); };

beforeEach(() => {
  window.history.replaceState({}, '', '/?jour='); // ouvre l'appli sur Aujourd'hui (sans jour choisi)
  abonnes.clear();
  auth.getSession.mockResolvedValue({ data: { session: SESSION }, error: null });
  auth.onAuthStateChange.mockImplementation((rappel: (e: AuthChangeEvent, s: Session | null) => void) => {
    abonnes.add(rappel);
    return { data: { subscription: { unsubscribe: vi.fn(() => { abonnes.delete(rappel); }) } as unknown as Subscription } };
  });
  vi.mocked(viderFileCoches).mockResolvedValue(0);
  vi.mocked(supabase.from).mockReturnValue({
    select: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }),
  } as unknown as ReturnType<typeof supabase.from>);
  vi.mocked(appelerCuisine).mockResolvedValue(PLAN);
});

describe('App et file des coches', () => {
  it('la file des coches hors ligne est vidée dès l\'ouverture, sans ouvrir l\'onglet Courses', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: "Aujourd'hui" })).toBeInTheDocument();
    expect(vi.mocked(useVidageFile)).toHaveBeenCalled();
  });

  it.each(['TOKEN_REFRESHED', 'SIGNED_IN'] as const)('session %s (le réseau et la session sont revenus) : la file est vidée une fois', async (evenement) => {
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: "Aujourd'hui" })).toBeInTheDocument();
    expect(viderFileCoches).not.toHaveBeenCalled();
    act(() => emettre(evenement));
    await waitFor(() => expect(viderFileCoches).toHaveBeenCalledTimes(1));
    expect(viderFileCoches).toHaveBeenCalledWith(envoyerCoche);
  });

  it('autres événements de session (INITIAL_SESSION, USER_UPDATED) : rien n\'est relancé', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: "Aujourd'hui" })).toBeInTheDocument();
    act(() => { emettre('INITIAL_SESSION'); emettre('USER_UPDATED'); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(viderFileCoches).not.toHaveBeenCalled();
    expect(vi.mocked(appelerCuisine)).toHaveBeenCalledTimes(1);
  });
});
