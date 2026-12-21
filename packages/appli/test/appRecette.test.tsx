import type { Session, Subscription } from '@supabase/supabase-js';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { get, set } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ingredient, Nutriments, PlanJour, Recette, RepasPlanifie } from '@cuisine/core';
import { appelerCuisine } from '../src/api.ts';
import type { ReponsePlan } from '../src/api.ts';
import { App } from '../src/App.tsx';
import { chargerReference } from '../src/reference.ts';
import type { ReferenceChargee } from '../src/reference.ts';
import { supabase } from '../src/supabase.ts';
import type { JourStocke } from '../src/types.ts';

vi.mock('idb-keyval', () => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('../src/reference.ts', () => ({ chargerReference: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({
  supabase: { auth: { getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() }, from: vi.fn() },
}));
vi.mock('../src/api.ts', async (original) => ({ ...(await original<typeof import('../src/api.ts')>()), appelerCuisine: vi.fn() }));

const appeler = vi.mocked(appelerCuisine);
const reference = vi.mocked(chargerReference);
const lireCache = vi.mocked(get);
const ecrireCache = vi.mocked(set);
const auth = vi.mocked(supabase.auth);
const from = vi.mocked(supabase.from);

const nut = (kcal: number): Nutriments => ({ kcal, proteines: 30, glucides: 60, lipides: 20, sucres: 5, fibres: 10 });
const ING = (id: string, nom: string): Ingredient => ({
  id, nom, ciqualCode: '0', prix: 1, unitePrix: 'kg', rayon: 'epicerie', placard: false, familles: [], pour100g: nut(100),
});
const RECETTE: Recette = {
  id: 'chili', nom: 'Chili de boeuf', creneaux: ['dejeuner'], etapes: ['Mijote.'],
  lignes: [{ ingredientId: 'haricots', quantite: 200, unite: 'g', ajustable: true }],
  tempsPreparationMin: 10, tempsCuissonMin: 20, materiel: [], cuisine: 'mex', etiquettes: [], proteinePrincipale: 'boeuf',
  transportable: true, portionsMax: 2, conservationJours: 3, source: 'amorcage',
};
const REFERENCE: ReferenceChargee = {
  ingredients: new Map([[ 'haricots', ING('haricots', 'Haricots rouges') ]]),
  recettes: new Map([[RECETTE.id, RECETTE]]), accompagnements: new Map(),
};

const AUJOURDHUI = '2026-12-08'; // un mardi
const DEMAIN = '2026-12-09';
const repas = (date: string, o: Partial<RepasPlanifie> = {}): RepasPlanifie => ({
  date, creneau: 'dejeuner', recetteId: 'chili', facteur: 1.5, nutriments: nut(900), coutEur: 2.6, poidsG: 400, legumesG: 100,
  satiete: 60, origine: 'cuisine', statut: 'prevu', ...o,
});
const jour = (date: string, rs: RepasPlanifie[]): JourStocke => ({
  date, ajustements: { desactives: [], mangeAilleurs: {}, passes: {} }, approvisionne: false,
  plan: { date, cibles: { cibleJourKcal: 2000, cibles: {}, ecartKcal: 0, modifie: false }, repas: rs, relachements: [], avertissements: [] } as PlanJour,
});
const PLAN: ReponsePlan = {
  jours: [
    jour(AUJOURDHUI, [repas(AUJOURDHUI, { preparationId: 'p1' })]),
    jour(DEMAIN, [repas(DEMAIN, { preparationId: 'p1', origine: 'reste', facteur: 1 })]),
  ],
  avertissements: [], achatsEnPlus: [],
};

const profil = (data: unknown, error: { message: string } | null = null) =>
  from.mockReturnValue({ select: () => ({ maybeSingle: () => Promise.resolve({ data, error }) }) } as never);
const PROFIL = {
  reglages: { heuresRepas: { petit_dejeuner: '08:00', dejeuner: '13:15', collation: '16:30', diner: '20:00' } },
  preferences: { joursDejeunerEmporte: [2] }, // mardi
  profil: { repartition: { petit_dejeuner: 25, dejeuner: 35, collation: 10, diner: 30 } },
};

let u: ReturnType<typeof userEvent.setup>;
beforeEach(() => {
  window.history.replaceState({}, '', '/?jour='); // ouvre l'appli sur Aujourd'hui (sans jour choisi)
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 8, 9, 0));
  u = userEvent.setup();
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'A' } as Session }, error: null });
  auth.onAuthStateChange.mockImplementation(() => ({ data: { subscription: { unsubscribe: vi.fn() } as unknown as Subscription } }));
  appeler.mockResolvedValue(PLAN);
  reference.mockResolvedValue(REFERENCE);
  lireCache.mockResolvedValue(undefined);
  ecrireCache.mockResolvedValue(undefined);
  profil(PROFIL);
});
afterEach(() => {
  vi.useRealTimers();
});

const ouvrirFiche = async () => {
  await u.click(await screen.findByRole('button', { name: /Chili de boeuf/ }));
  await u.click(screen.getByRole('button', { name: 'Voir la recette' }));
};

describe('App : fiche recette', () => {
  it('« Voir la recette » ouvre la fiche du repas, la navigation reste, « Retour » ramène à l\'écran du jour', async () => {
    render(<App />);
    await ouvrirFiche();
    expect(await screen.findByRole('heading', { level: 1, name: 'Chili de boeuf' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: "Aujourd'hui" })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Navigation principale' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Aujourd'hui" })).toHaveAttribute('aria-current', 'page');
    await u.click(screen.getByRole('button', { name: 'Retour' }));
    expect(await screen.findByRole('heading', { level: 1, name: "Aujourd'hui" })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retour' })).not.toBeInTheDocument();
  });

  it('la fiche reçoit le lot du plan : quantité totale et boîtes (portions 1,5 et 1)', async () => {
    render(<App />);
    await ouvrirFiche();
    const encadre = await screen.findByRole('region', { name: 'À cuisiner' });
    expect(encadre).toHaveTextContent('2 boîtes');
    expect(within(encadre).getByText('Haricots rouges').parentElement).toHaveTextContent('500 g'); // 200 × 2,5
  });

  it('l\'onglet « Aujourd\'hui » depuis la fiche ramène aussi à l\'écran du jour ; un autre onglet quitte la fiche', async () => {
    render(<App />);
    await ouvrirFiche();
    await screen.findByRole('heading', { level: 1, name: 'Chili de boeuf' });
    await u.click(screen.getByRole('button', { name: 'Courses' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Courses' })).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: "Aujourd'hui" }));
    expect(await screen.findByRole('heading', { level: 1, name: "Aujourd'hui" })).toBeInTheDocument();
  });

  it('les pouces de la fiche envoient l\'action retour, une seule fois', async () => {
    render(<App />);
    await ouvrirFiche();
    await u.click(await screen.findByRole('button', { name: "Je n'aime pas" }));
    expect(appeler).toHaveBeenCalledWith({ action: 'retour', recetteId: 'chili', type: 'dislike' });
    expect(appeler.mock.calls.filter(([a]) => a.action === 'retour')).toHaveLength(1);
  });
});

describe('App : heures des repas et déjeuner emporté', () => {
  it('lit profil.reglages et preferences : heures réelles, puce « À emporter », mise en cache', async () => {
    render(<App />);
    const module = await screen.findByRole('article', { name: /Chili de boeuf/ });
    expect(await within(module).findByText(/13 h 15/)).toBeInTheDocument();
    expect(within(module).getByText('À emporter')).toBeInTheDocument();
    expect(from).toHaveBeenCalledWith('profil');
    expect(ecrireCache).toHaveBeenCalledWith('affichage-profil', {
      heuresRepas: PROFIL.reglages.heuresRepas, joursDejeunerEmporte: [2], repartition: PROFIL.profil.repartition,
    });
  });

  it('la répartition du profil sert au résumé : un dîner mangé ailleurs sans kcal compte sa part de la cible', async () => {
    const j = jour(AUJOURDHUI, [repas(AUJOURDHUI, { preparationId: undefined }), repas(AUJOURDHUI, { creneau: 'diner', statut: 'mange_ailleurs' })]);
    j.ajustements.mangeAilleurs = { diner: null };
    appeler.mockResolvedValue({ ...PLAN, jours: [j] });
    render(<App />);
    const resume = await screen.findByRole('region', { name: 'Résumé de la journée' });
    // cible 2 000 × 30 % = 600, plus 900 du déjeuner
    expect(await within(resume).findByText(/≈ 1.500/)).toBeInTheDocument();
  });

  it('un nouveau plan arrive (réglages changés) : les heures sont relues sans redémarrer l\'appli', async () => {
    render(<App />);
    const module = await screen.findByRole('article', { name: /Chili de boeuf/ });
    expect(await within(module).findByText(/13 h 15/)).toBeInTheDocument();
    // Un nouveau plan arrive (ici par « Autre chose » ; en vrai aussi après « Enregistrer » dans Réglages).
    profil({ ...PROFIL, reglages: { heuresRepas: { ...PROFIL.reglages.heuresRepas, dejeuner: '12:45' } } });
    appeler.mockResolvedValue({ ...PLAN });
    await u.click(within(module).getByRole('button', { name: /Chili de boeuf/ }));
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Autre chose/ }));
    const apres = await screen.findByRole('article', { name: /Chili de boeuf/ });
    expect(await within(apres).findByText(/12 h 45/)).toBeInTheDocument();
  });

  it('hors ligne : la dernière valeur en cache est utilisée', async () => {
    from.mockImplementation(() => { throw new Error('réseau'); });
    lireCache.mockResolvedValue({ heuresRepas: PROFIL.reglages.heuresRepas, joursDejeunerEmporte: [2] });
    render(<App />);
    const module = await screen.findByRole('article', { name: /Chili de boeuf/ });
    expect(await within(module).findByText(/13 h 15/)).toBeInTheDocument();
    expect(within(module).getByText('À emporter')).toBeInTheDocument();
  });

  it('ni réseau ni cache : heures par défaut, l\'écran n\'est pas bloqué', async () => {
    profil(null, { message: 'hors ligne' });
    render(<App />);
    const module = await screen.findByRole('article', { name: /Chili de boeuf/ });
    expect(within(module).getByText(/12 h 30/)).toBeInTheDocument();
    expect(within(module).queryByText('À emporter')).not.toBeInTheDocument();
  });

  it('données du profil de mauvaise forme : ignorées, heures par défaut', async () => {
    profil({ reglages: { heuresRepas: { dejeuner: 'midi' } }, preferences: { joursDejeunerEmporte: 'lundi' } });
    render(<App />);
    const module = await screen.findByRole('article', { name: /Chili de boeuf/ });
    expect(within(module).getByText(/12 h 30/)).toBeInTheDocument();
  });
});
