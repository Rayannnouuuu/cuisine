/**
 * Ouverture du matin, sans réseau, avec le jeton d'accès expiré dans la nuit (le cas normal sur l'iPhone) : supabase-js
 * essaie alors de rafraîchir la session pendant ~25 s, et `getSession()` attend la fin de ces réessais. Ni l'appli ni
 * l'appel à la fonction ne doivent l'attendre. Ici, le vrai client `appelerCuisine` (seul supabase-js est simulé).
 */
import type { Session, Subscription } from '@supabase/supabase-js';
import { render, screen } from '@testing-library/react';
import { del, get, set } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Nutriments, PlanJour, Recette, RepasPlanifie } from '@cuisine/core';
import type { ReponsePlan } from '../src/api.ts';
import { App } from '../src/App.tsx';
import { chargerReference } from '../src/reference.ts';
import { supabase } from '../src/supabase.ts';
import type { JourStocke } from '../src/types.ts';

vi.mock('idb-keyval', () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }));
vi.mock('../src/reference.ts', () => ({ chargerReference: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({
  supabase: { auth: { getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn(), refreshSession: vi.fn() }, from: vi.fn() },
}));

const auth = vi.mocked(supabase.auth);
const nut = (kcal: number): Nutriments => ({ kcal, proteines: 30, glucides: 60, lipides: 20, sucres: 5, fibres: 10 });
const RECETTE: Recette = {
  id: 'chili', nom: 'Chili de boeuf', creneaux: ['dejeuner'], etapes: ['Mijote.'], lignes: [], tempsPreparationMin: 10,
  tempsCuissonMin: 20, materiel: [], cuisine: 'fr', etiquettes: [], proteinePrincipale: 'boeuf', transportable: true,
  portionsMax: 2, conservationJours: 3, source: 'amorcage',
};
const AUJOURDHUI = '2026-12-08';
const REPAS: RepasPlanifie = {
  date: AUJOURDHUI, creneau: 'dejeuner', recetteId: 'chili', facteur: 1, nutriments: nut(900), coutEur: 2.6, poidsG: 400,
  legumesG: 100, satiete: 60, origine: 'cuisine', statut: 'prevu',
};
const JOUR: JourStocke = {
  date: AUJOURDHUI, ajustements: { desactives: [], mangeAilleurs: {}, passes: {} }, approvisionne: false,
  plan: { date: AUJOURDHUI, cibles: { cibleJourKcal: 2000, cibles: {}, ecartKcal: 0, modifie: false }, repas: [REPAS], relachements: [], avertissements: [] } as PlanJour,
};
const PLAN: ReponsePlan = { jours: [JOUR], avertissements: [], achatsEnPlus: [] };
/** Session gardée par supabase-js dans le stockage local de l'appli : le jeton d'accès a expiré à 7 h 00. */
const SESSION_EXPIREE = {
  access_token: 'A', refresh_token: 'R', token_type: 'bearer', expires_in: 3600,
  expires_at: Math.floor(new Date(2026, 11, 8, 7, 0).getTime() / 1000),
  user: { id: 'u', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' },
};

let fetchSimule: ReturnType<typeof vi.fn<typeof fetch>>;
beforeEach(() => {
  window.history.replaceState({}, '', '/?jour='); // ouvre l'appli sur Aujourd'hui (sans jour choisi)
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 8, 7, 35));
  const magasin = new Map<string, unknown>([['dernier-etat', { le: new Date(2026, 11, 7, 19, 2).getTime(), plan: PLAN }]]);
  vi.mocked(get).mockImplementation(async (k) => magasin.get(String(k)) as never);
  vi.mocked(set).mockImplementation(async (k, v) => void magasin.set(String(k), v));
  vi.mocked(del).mockImplementation(async (k) => void magasin.delete(String(k)));
  vi.mocked(chargerReference).mockResolvedValue({ ingredients: new Map(), recettes: new Map([['chili', RECETTE]]), accompagnements: new Map() });
  // Rafraîchissement hors ligne en cours : getSession() ne répond pas avant la fin des réessais de supabase-js.
  auth.getSession.mockReturnValue(new Promise(() => undefined));
  auth.refreshSession.mockReturnValue(new Promise(() => undefined));
  auth.onAuthStateChange.mockImplementation(() => ({ data: { subscription: { unsubscribe: vi.fn() } as unknown as Subscription } }));
  vi.mocked(supabase.from).mockReturnValue({
    select: () => ({ maybeSingle: () => new Promise(() => undefined) }),
  } as unknown as ReturnType<typeof supabase.from>);
  fetchSimule = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Load failed'));
  vi.stubGlobal('fetch', fetchSimule);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  localStorage.setItem('cuisine-session', JSON.stringify(SESSION_EXPIREE));
});
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

describe('ouverture du matin : jeton expiré, sans réseau', () => {
  it('le plan gardé s\'affiche tout de suite, avec la phrase « Plan enregistré », sans attendre supabase-js', async () => {
    render(<App />);
    expect(await screen.findByRole('article', { name: /Chili de boeuf/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: "Aujourd'hui" })).toBeInTheDocument();
    expect(await screen.findByText(/Plan enregistré sur ton téléphone le lundi 7 décembre à 19 h 02/)).toBeInTheDocument();
    expect(screen.getByText('Hors ligne')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Connexion' })).not.toBeInTheDocument();
    expect(fetchSimule).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});
