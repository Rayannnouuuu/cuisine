import type { AuthChangeEvent, Session, Subscription } from '@supabase/supabase-js';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { del, get, set } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ingredient, Nutriments, PlanJour, Recette, RepasPlanifie } from '@cuisine/core';
import { appelerCuisine, ErreurApi } from '../src/api.ts';
import type { ActionCuisine, ReponsePlan } from '../src/api.ts';
import { App } from '../src/App.tsx';
import { chargerReference } from '../src/reference.ts';
import type { ReferenceChargee } from '../src/reference.ts';
import { supabase } from '../src/supabase.ts';
import type { JourStocke } from '../src/types.ts';

vi.mock('idb-keyval', () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }));
vi.mock('../src/reference.ts', () => ({ chargerReference: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({
  supabase: { auth: { getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }, from: vi.fn() },
}));
vi.mock('../src/api.ts', async (original) => ({ ...(await original<typeof import('../src/api.ts')>()), appelerCuisine: vi.fn() }));

const appeler = vi.mocked(appelerCuisine);
const auth = vi.mocked(supabase.auth);

const nut = (kcal: number): Nutriments => ({ kcal, proteines: 30, glucides: 60, lipides: 20, sucres: 5, fibres: 10 });
const RECETTE = (id: string, nom: string): Recette => ({
  id, nom, creneaux: ['dejeuner'], etapes: ['Mijote.'], lignes: [], tempsPreparationMin: 10, tempsCuissonMin: 20,
  materiel: [], cuisine: 'fr', etiquettes: [], proteinePrincipale: 'boeuf', transportable: true, portionsMax: 2,
  conservationJours: 3, source: 'amorcage',
});
const REFERENCE: ReferenceChargee = {
  ingredients: new Map<string, Ingredient>(),
  recettes: new Map([['chili', RECETTE('chili', 'Chili de boeuf')], ['soupe', RECETTE('soupe', 'Soupe de lentilles')]]),
  accompagnements: new Map(),
};

const AUJOURDHUI = '2026-12-08'; // un mardi
const repas = (recetteId: string): RepasPlanifie => ({
  date: AUJOURDHUI, creneau: 'dejeuner', recetteId, facteur: 1, nutriments: nut(900), coutEur: 2.6, poidsG: 400,
  legumesG: 100, satiete: 60, origine: 'cuisine', statut: 'prevu',
});
const jour = (r: RepasPlanifie): JourStocke => ({
  date: AUJOURDHUI, ajustements: { desactives: [], mangeAilleurs: {}, passes: {} }, approvisionne: false,
  plan: { date: AUJOURDHUI, cibles: { cibleJourKcal: 2000, cibles: {}, ecartKcal: 0, modifie: false }, repas: [r], relachements: [], avertissements: [] } as PlanJour,
});
const PLAN_GARDE: ReponsePlan = { jours: [jour(repas('chili'))], avertissements: [], achatsEnPlus: [] };
const PLAN_FRAIS: ReponsePlan = { jours: [jour(repas('soupe'))], avertissements: [], achatsEnPlus: [] };
const ENREGISTRE_LE = new Date(2026, 11, 8, 7, 31).getTime();

/** Abonnés à onAuthStateChange (App, puis l'espace connecté) : un événement est remis à chacun, comme supabase-js. */
const abonnes = new Set<(e: AuthChangeEvent, s: Session | null) => void>();
const emettre = (e: AuthChangeEvent): void => { for (const rappel of [...abonnes]) void rappel(e, { access_token: 'B' } as Session); };

/** IndexedDB simulé : un dictionnaire en mémoire (le vrai cache.ts s'en sert). */
let magasin: Map<string, unknown>;
let u: ReturnType<typeof userEvent.setup>;
beforeEach(() => {
  window.history.replaceState({}, '', '/?jour='); // ouvre l'appli sur Aujourd'hui (sans jour choisi)
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 8, 9, 0));
  u = userEvent.setup();
  magasin = new Map();
  vi.mocked(get).mockImplementation(async (k) => magasin.get(String(k)) as never);
  vi.mocked(set).mockImplementation(async (k, v) => void magasin.set(String(k), structuredClone(v)));
  vi.mocked(del).mockImplementation(async (k) => void magasin.delete(String(k)));
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'A' } as Session }, error: null });
  abonnes.clear();
  auth.onAuthStateChange.mockImplementation((rappel) => {
    abonnes.add(rappel);
    return { data: { subscription: { unsubscribe: vi.fn(() => { abonnes.delete(rappel); }) } as unknown as Subscription } };
  });
  vi.mocked(supabase.from).mockReturnValue({
    select: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: { message: 'hors ligne' } }) }),
  } as unknown as ReturnType<typeof supabase.from>);
  vi.mocked(chargerReference).mockResolvedValue(REFERENCE);
});
afterEach(() => {
  vi.useRealTimers();
});

const garder = (plan: ReponsePlan) => magasin.set('dernier-etat', { le: ENREGISTRE_LE, plan });
const module = (nom: RegExp) => screen.findByRole('article', { name: nom });

describe('App : dernier état et hors connexion (Review Focus 1)', () => {
  it('ouverture sans réseau avec un plan gardé : le plan s\'affiche, avec la bannière, jamais « Réessayer »', async () => {
    garder(PLAN_GARDE);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    appeler.mockRejectedValue(new ErreurApi(0, 'hors_ligne'));
    render(<App />);
    expect(await module(/Chili de boeuf/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: "Aujourd'hui" })).toBeInTheDocument();
    expect(screen.getByText('Hors ligne')).toBeInTheDocument();
    expect(await screen.findByText(/Plan enregistré sur ton téléphone le mardi 8 décembre à 7 h 31/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Navigation principale' })).toBeInTheDocument();
  });

  it('le plan gardé s\'affiche aussitôt, puis celui du serveur le remplace et est gardé à son tour', async () => {
    garder(PLAN_GARDE);
    let repondre: (p: ReponsePlan) => void = () => {};
    appeler.mockImplementation(() => new Promise((r) => { repondre = r as (p: ReponsePlan) => void; }));
    render(<App />);
    expect(await module(/Chili de boeuf/)).toBeInTheDocument();
    expect(appeler).toHaveBeenCalledWith({ action: 'assurer' });
    expect(screen.queryByText(/Plan enregistré/)).not.toBeInTheDocument();
    act(() => repondre(PLAN_FRAIS));
    expect(await module(/Soupe de lentilles/)).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: /Chili de boeuf/ })).not.toBeInTheDocument();
    expect(magasin.get('dernier-etat')).toEqual({ le: new Date(2026, 11, 8, 9, 0).getTime(), plan: PLAN_FRAIS });
  });

  it('un plan gardé lu après la réponse du serveur ne la remplace jamais', async () => {
    let livrer: () => void = () => {};
    vi.mocked(get).mockImplementation((k) => (String(k) === 'dernier-etat'
      ? new Promise((r) => { livrer = () => r({ le: ENREGISTRE_LE, plan: PLAN_GARDE } as never); })
      : Promise.resolve(magasin.get(String(k)) as never)));
    appeler.mockResolvedValue(PLAN_FRAIS);
    render(<App />);
    expect(await module(/Soupe de lentilles/)).toBeInTheDocument();
    await act(async () => { livrer(); await Promise.resolve(); });
    expect(screen.getByRole('article', { name: /Soupe de lentilles/ })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: /Chili de boeuf/ })).not.toBeInTheDocument();
  });

  it('chaque réponse de plan est gardée : celle d\'assurer, puis celle d\'une action', async () => {
    appeler.mockImplementation(async (a: ActionCuisine) => (a.action === 'assurer' ? PLAN_GARDE : PLAN_FRAIS));
    render(<App />);
    expect(await module(/Chili de boeuf/)).toBeInTheDocument();
    expect(magasin.get('dernier-etat')).toEqual({ le: new Date(2026, 11, 8, 9, 0).getTime(), plan: PLAN_GARDE });
    vi.setSystemTime(new Date(2026, 11, 8, 9, 5));
    await u.click(screen.getByRole('button', { name: 'Autre chose pour le déjeuner' }));
    expect(await module(/Soupe de lentilles/)).toBeInTheDocument();
    expect(appeler).toHaveBeenCalledWith({ action: 'autre_chose', date: AUJOURDHUI, creneau: 'dejeuner' });
    expect(magasin.get('dernier-etat')).toEqual({ le: new Date(2026, 11, 8, 9, 5).getTime(), plan: PLAN_FRAIS });
  });

  it('serveur en panne, réseau présent : le plan gardé, avec une phrase qui le dit', async () => {
    garder(PLAN_GARDE);
    appeler.mockRejectedValue(new ErreurApi(502, 'reponse_invalide'));
    render(<App />);
    expect(await module(/Chili de boeuf/)).toBeInTheDocument();
    expect(await screen.findByText(/Le serveur ne répond pas : voici ton plan enregistré le mardi 8 décembre à 7 h 31/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument();
  });

  it('profil absent sur le serveur : le premier lancement, et le plan gardé est oublié', async () => {
    garder(PLAN_GARDE);
    appeler.mockRejectedValue(new ErreurApi(409, 'profil_absent'));
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Bienvenue' })).toBeInTheDocument();
    expect(magasin.has('dernier-etat')).toBe(false);
  });

  it('retour du réseau : le plan gardé est remis à jour sans tapotement, la phrase disparaît', async () => {
    garder(PLAN_GARDE);
    const enLigne = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    appeler.mockRejectedValueOnce(new ErreurApi(0, 'hors_ligne')).mockResolvedValueOnce(PLAN_FRAIS);
    render(<App />);
    expect(await screen.findByText(/Plan enregistré sur ton téléphone/)).toBeInTheDocument();
    enLigne.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event('online')); });
    expect(await module(/Soupe de lentilles/)).toBeInTheDocument();
    expect(screen.queryByText(/Plan enregistré/)).not.toBeInTheDocument();
    expect(appeler).toHaveBeenCalledTimes(2);
  });

  it('réseau annoncé mais serveur injoignable : assurer n\'est pas relancé en boucle', async () => {
    appeler.mockRejectedValue(new ErreurApi(0, 'hors_ligne'));
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(appeler).toHaveBeenCalledTimes(1);
  });

  it.each(['TOKEN_REFRESHED', 'SIGNED_IN'] as const)(
    'retour du réseau raté (échec de rafraîchissement gardé par supabase-js), puis %s : le plan est redemandé, la phrase disparaît',
    async (evenement) => {
      garder(PLAN_GARDE);
      const enLigne = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      appeler
        .mockRejectedValueOnce(new ErreurApi(0, 'hors_ligne')) // ouverture sans réseau
        .mockRejectedValueOnce(new ErreurApi(0, 'hors_ligne')) // retour du réseau : supabase-js renvoie l'échec gardé 60 s
        .mockResolvedValueOnce(PLAN_FRAIS);
      render(<App />);
      expect(await screen.findByText(/Plan enregistré sur ton téléphone/)).toBeInTheDocument();
      enLigne.mockReturnValue(true);
      await act(async () => { window.dispatchEvent(new Event('online')); });
      expect(appeler).toHaveBeenCalledTimes(2);
      expect(screen.getByText(/Plan enregistré sur ton téléphone/)).toBeInTheDocument();
      act(() => emettre(evenement));
      expect(await module(/Soupe de lentilles/)).toBeInTheDocument();
      expect(screen.queryByText(/Plan enregistré/)).not.toBeInTheDocument();
      expect(appeler).toHaveBeenCalledTimes(3);
    },
  );

  it('session rafraîchie alors que le plan est à jour : rien n\'est redemandé (pas de boucle)', async () => {
    appeler.mockResolvedValue(PLAN_GARDE);
    render(<App />);
    expect(await module(/Chili de boeuf/)).toBeInTheDocument();
    act(() => { emettre('TOKEN_REFRESHED'); emettre('SIGNED_IN'); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    act(() => emettre('TOKEN_REFRESHED'));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(appeler).toHaveBeenCalledTimes(1);
  });

  it('session rafraîchie pendant un chargement en cours : pas de second appel ; s\'il échoue hors ligne, une seule relance', async () => {
    garder(PLAN_GARDE);
    const enLigne = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    let echouer: (e: unknown) => void = () => {};
    appeler
      .mockRejectedValueOnce(new ErreurApi(0, 'hors_ligne'))
      .mockImplementationOnce(() => new Promise((_, ko) => { echouer = ko; }))
      .mockResolvedValueOnce(PLAN_FRAIS);
    render(<App />);
    expect(await screen.findByText(/Plan enregistré sur ton téléphone/)).toBeInTheDocument();
    enLigne.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event('online')); });
    expect(appeler).toHaveBeenCalledTimes(2);
    act(() => { emettre('TOKEN_REFRESHED'); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(appeler).toHaveBeenCalledTimes(2); // le chargement en cours prendra la nouvelle session
    await act(async () => { echouer(new ErreurApi(0, 'hors_ligne')); });
    expect(await module(/Soupe de lentilles/)).toBeInTheDocument();
    expect(appeler).toHaveBeenCalledTimes(3);
    act(() => emettre('TOKEN_REFRESHED'));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(appeler).toHaveBeenCalledTimes(3);
  });

  it('démontage : les abonnements à la session sont retirés', async () => {
    appeler.mockResolvedValue(PLAN_GARDE);
    const vue = render(<App />);
    expect(await module(/Chili de boeuf/)).toBeInTheDocument();
    expect(abonnes.size).toBeGreaterThanOrEqual(2); // App et l'espace connecté
    vue.unmount();
    expect(abonnes.size).toBe(0);
  });

  it('un essai raté ne repousse pas le rafraîchissement au retour au premier plan (seul un plan reçu le fait)', async () => {
    appeler.mockResolvedValueOnce(PLAN_GARDE).mockRejectedValueOnce(new ErreurApi(0, 'hors_ligne')).mockResolvedValueOnce(PLAN_FRAIS);
    render(<App />);
    expect(await module(/Chili de boeuf/)).toBeInTheDocument();
    vi.setSystemTime(new Date(2026, 11, 8, 9, 16));
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(appeler).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/Plan enregistré sur ton téléphone le mardi 8 décembre à 9 h\./)).toBeInTheDocument();
    vi.setSystemTime(new Date(2026, 11, 8, 9, 17));
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(await module(/Soupe de lentilles/)).toBeInTheDocument();
    expect(appeler).toHaveBeenCalledTimes(3);
  });

  it('retour au premier plan plus de 15 min après le dernier plan (iOS rouvre l\'appli sans la relancer) : assurer est relancé', async () => {
    appeler.mockResolvedValueOnce(PLAN_GARDE).mockResolvedValueOnce(PLAN_FRAIS);
    render(<App />);
    expect(await module(/Chili de boeuf/)).toBeInTheDocument();
    vi.setSystemTime(new Date(2026, 11, 8, 9, 10));
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(appeler).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date(2026, 11, 8, 9, 16));
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(await module(/Soupe de lentilles/)).toBeInTheDocument();
    expect(appeler).toHaveBeenCalledTimes(2);
  });
});
