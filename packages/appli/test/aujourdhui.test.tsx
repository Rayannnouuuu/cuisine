import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Accompagnement, Creneau, Ingredient, Nutriments, PlanJour, Recette, RepasPlanifie } from '@cuisine/core';
import { appelerCuisine, ErreurApi } from '../src/api.ts';
import type { ReponsePlan } from '../src/api.ts';
import { Aujourdhui } from '../src/ecrans/Aujourdhui.tsx';
import { chargerReference } from '../src/reference.ts';
import type { ReferenceChargee } from '../src/reference.ts';
import type { JourStocke } from '../src/types.ts';

vi.mock('../src/api.ts', async (original) => ({ ...(await original<typeof import('../src/api.ts')>()), appelerCuisine: vi.fn() }));
vi.mock('../src/reference.ts', () => ({ chargerReference: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({ supabase: { auth: {} } }));

const appeler = vi.mocked(appelerCuisine);
const reference = vi.mocked(chargerReference);

const nut = (kcal: number): Nutriments => ({ kcal, proteines: kcal / 20, glucides: kcal / 10, lipides: kcal / 30, sucres: 5, fibres: kcal / 80 });
const ING = (id: string, nom: string): Ingredient => ({
  id, nom, ciqualCode: '0', prix: 1, unitePrix: 'kg', rayon: 'epicerie', placard: false, familles: [], pour100g: nut(100),
});
const REC = (id: string, nom: string, creneaux: Recette['creneaux']): Recette => ({
  id, nom, creneaux, lignes: [], etapes: [], tempsPreparationMin: 10, tempsCuissonMin: 15, materiel: [], cuisine: 'fr',
  etiquettes: [], proteinePrincipale: 'x', transportable: true, portionsMax: 1, conservationJours: 1, source: 'amorcage',
});
const REFERENCE: ReferenceChargee = {
  ingredients: new Map([ING('pain_complet', 'Pain complet'), ING('lait', 'Lait')].map((i) => [i.id, i])),
  recettes: new Map([
    REC('porridge', "Porridge d'avoine", ['petit_dejeuner']), REC('chili', 'Chili de boeuf', ['dejeuner']),
    REC('pomme', 'Pomme et amandes', ['collation']), REC('bolo', 'Bolognaise de soja', ['diner']),
    REC('curry', 'Curry de pois chiches', ['dejeuner', 'diner']),
  ].map((r) => [r.id, r])),
  accompagnements: new Map<string, Accompagnement>([
    ['pain', { id: 'pain', nom: 'Pain complet', ingredientId: 'pain_complet', unite: 'unite', pas: 1, pasMin: 1, pasMax: 4, creneaux: ['dejeuner'] }],
  ]),
};

const AUJOURDHUI = '2026-12-08';
const DEMAIN = '2026-12-09';
const repas = (date: string, creneau: RepasPlanifie['creneau'], recetteId: string, kcal: number, o: Partial<RepasPlanifie> = {}): RepasPlanifie => ({
  date, creneau, recetteId, facteur: 1, nutriments: nut(kcal), coutEur: 2.6, poidsG: 400, legumesG: 100, satiete: 60,
  origine: 'cuisine', statut: 'prevu', ...o,
});
const jour = (date: string, rs: RepasPlanifie[], cible = 2760): JourStocke => ({
  date, ajustements: { desactives: rs.filter((r) => r.statut === 'desactive').map((r) => r.creneau), mangeAilleurs: {}, passes: {} },
  approvisionne: false,
  plan: { date, cibles: { cibleJourKcal: cible, cibles: {}, ecartKcal: 0, modifie: false }, repas: rs, relachements: [], avertissements: [] } as PlanJour,
});
const PLAN: ReponsePlan = {
  jours: [
    jour(AUJOURDHUI, [
      repas(AUJOURDHUI, 'petit_dejeuner', 'porridge', 600, { statut: 'mange' }),
      repas(AUJOURDHUI, 'dejeuner', 'chili', 966, {
        accompagnement: { id: 'pain', ingredientId: 'pain_complet', quantite: 2, unite: 'unite', nutriments: nut(150), coutEur: 0.3, poidsG: 60 },
      }),
      repas(AUJOURDHUI, 'collation', 'pomme', 276, { statut: 'desactive' }),
      repas(AUJOURDHUI, 'diner', 'bolo', 828),
    ]),
    jour(DEMAIN, [repas(DEMAIN, 'dejeuner', 'curry', 700), repas(DEMAIN, 'diner', 'bolo', 800, { statut: 'desactive' })]),
  ],
  avertissements: [], achatsEnPlus: [],
};

/** Parent qui garde le plan, comme App : chaque réponse d'action remplace le plan. */
function Hote({ plan, surPlan, repartition }: { plan: ReponsePlan; surPlan?: (p: ReponsePlan) => void; repartition?: Record<Creneau, number> }) {
  const [courant, setCourant] = useState(plan);
  return <Aujourdhui plan={courant} surPlan={(p) => { surPlan?.(p); setCourant(p); }} ouvrirRecette={() => {}} repartition={repartition} />;
}
const module = (nom: RegExp | string) => screen.getByRole('article', { name: nom });
const ouvrir = async (u: ReturnType<typeof userEvent.setup>, recette: string) => {
  await u.click(screen.getByRole('button', { name: new RegExp(recette) }));
  return screen.getByRole('dialog');
};

let u: ReturnType<typeof userEvent.setup>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 8, 10, 0)); // 10 h, heure locale
  u = userEvent.setup();
  reference.mockResolvedValue(REFERENCE);
  appeler.mockResolvedValue(PLAN);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Aujourdhui : mise en page', () => {
  it('affiche les 4 repas avec leurs kcal en « ≈ », et le déjeuner (prochain repas à 10 h) en grand module', async () => {
    render(<Hote plan={PLAN} />);
    expect(await screen.findByText('Chili de boeuf')).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(4);
    const grand = module(/Chili de boeuf/);
    expect(grand).toHaveClass('module--grand');
    expect(within(grand).getByText(/Prochain repas/)).toBeInTheDocument();
    expect(within(grand).getByText(/≈ 966 kcal/)).toBeInTheDocument();
    expect(within(grand).getByText(/≈ 2,60 €/)).toBeInTheDocument();
    expect(within(grand).getByText(/25 min/)).toBeInTheDocument();
    expect(within(grand).getByText('Cale bien')).toBeInTheDocument();
    expect(within(grand).getByText('+ 2 tranches de pain complet')).toBeInTheDocument();
    expect(module(/Bolognaise/)).not.toHaveClass('module--grand');
    expect(within(module(/Bolognaise/)).getByText(/≈ 828 kcal/)).toBeInTheDocument();
    expect(within(module(/Porridge/)).getByText('Mangé')).toBeInTheDocument();
    expect(within(module(/Pomme/)).getByText('Désactivé')).toBeInTheDocument();
  });

  it('résumé du jour : kcal, ≈ €, protéines, fibres, et l\'écart à la cible au-delà de 5 %', async () => {
    render(<Hote plan={PLAN} />);
    const resume = await screen.findByRole('region', { name: 'Résumé de la journée' });
    // 600 + 966 + 828 (le repas désactivé ne compte pas) = 2 394 ; cible 2 760 : 366 en dessous (13 %)
    expect(within(resume).getByText(/≈ 2.394/)).toBeInTheDocument();
    expect(within(resume).getByText('kcal')).toBeInTheDocument();
    expect(within(resume).getByText(/≈ 7,80 €/)).toBeInTheDocument();
    expect(within(resume).getByText('protéines')).toBeInTheDocument();
    expect(within(resume).getByText('fibres')).toBeInTheDocument();
    expect(within(resume).getByText(/≈ 366 kcal en dessous de ta cible/)).toBeInTheDocument();
  });

  it('pas d\'écart affiché sous 5 %', async () => {
    const plan: ReponsePlan = { ...PLAN, jours: [jour(AUJOURDHUI, [repas(AUJOURDHUI, 'dejeuner', 'chili', 2700)]), ...PLAN.jours.slice(1)] };
    render(<Hote plan={plan} />);
    const resume = await screen.findByRole('region', { name: 'Résumé de la journée' });
    expect(within(resume).queryByText(/de ta cible/)).not.toBeInTheDocument();
  });

  it('badges : « Reste · k/n » et « À emporter »', async () => {
    const plan: ReponsePlan = {
      ...PLAN,
      jours: [jour(AUJOURDHUI, [
        repas(AUJOURDHUI, 'dejeuner', 'chili', 900, { origine: 'reste', preparationId: 'p1' }),
        repas(AUJOURDHUI, 'diner', 'bolo', 800, { origine: 'reste', preparationId: 'p1' }),
      ]), ...PLAN.jours.slice(1)],
    };
    render(<Hote plan={plan} />);
    await screen.findByText('Chili de boeuf');
    expect(within(module(/Chili/)).getByText('Reste · 1/2')).toBeInTheDocument();
    expect(within(module(/Bolognaise/)).getByText('Reste · 2/2')).toBeInTheDocument();
  });

  it('« À emporter » : le déjeuner d\'un jour d\'emport (2026-12-08 est un mardi, 2)', async () => {
    render(<Aujourdhui plan={PLAN} surPlan={() => {}} joursDejeunerEmporte={[2]} />);
    await screen.findByText('Chili de boeuf');
    expect(within(module(/Chili/)).getByText('À emporter')).toBeInTheDocument();
    expect(within(module(/Bolognaise/)).queryByText('À emporter')).not.toBeInTheDocument();
  });

  it('jours suivants : choisir un jour affiche ses repas ; ?jour= ouvre ce jour', async () => {
    const { unmount } = render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    const jours = screen.getByRole('navigation', { name: 'Jours suivants' });
    await u.click(within(jours).getByRole('button', { name: /mer\.? 9/ }));
    expect(await screen.findByText('Curry de pois chiches')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Mercredi 9 décembre' })).toBeInTheDocument();
    unmount();
    window.history.pushState({}, '', `/?jour=${DEMAIN}`);
    render(<Hote plan={PLAN} />);
    expect(await screen.findByText('Curry de pois chiches')).toBeInTheDocument();
    window.history.pushState({}, '', '/');
  });

  it('sans aucun jour : un message, pas de plantage', () => {
    render(<Hote plan={{ jours: [], avertissements: [], achatsEnPlus: [] }} />);
    expect(screen.getByRole('heading', { level: 1, name: "Aujourd'hui" })).toBeInTheDocument();
  });
});

describe('Aujourdhui : actions', () => {
  it('« Autre chose » : un seul appel même avec deux clics rapides, le bouton est désactivé pendant l\'appel, le nouveau nom s\'affiche', async () => {
    let finir: (p: ReponsePlan) => void = () => {};
    appeler.mockReturnValue(new Promise((r) => { finir = r; }));
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    const bouton = within(module(/Chili/)).getByRole('button', { name: /Autre chose/ });
    await u.click(bouton);
    await u.click(bouton);
    expect(appeler).toHaveBeenCalledTimes(1);
    expect(appeler).toHaveBeenCalledWith({ action: 'autre_chose', date: AUJOURDHUI, creneau: 'dejeuner' });
    expect(bouton).toBeDisabled();
    expect(screen.getAllByRole('button', { name: /Autre chose/ }).every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    const neuf: ReponsePlan = { ...PLAN, jours: [jour(AUJOURDHUI, [repas(AUJOURDHUI, 'dejeuner', 'curry', 900)]), ...PLAN.jours.slice(1)] };
    await act(async () => { finir(neuf); });
    expect(await screen.findByText('Curry de pois chiches')).toBeInTheDocument();
    expect(screen.queryByText('Chili de boeuf')).not.toBeInTheDocument();
    expect(within(module(/Curry/)).getByRole('button', { name: /Autre chose/ })).toBeEnabled();
  });

  it('double tapotement sur « Autre chose » de la feuille : un seul appel', async () => {
    appeler.mockReturnValue(new Promise(() => {}));
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    const feuille = await ouvrir(u, 'Chili');
    const bouton = within(feuille).getByRole('button', { name: 'Autre chose' });
    await u.dblClick(bouton);
    expect(appeler).toHaveBeenCalledTimes(1);
  });

  it('« Mangé » envoie le statut mange', async () => {
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    const feuille = await ouvrir(u, 'Chili');
    await u.click(within(feuille).getByRole('button', { name: 'Mangé' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'statut', date: AUJOURDHUI, creneau: 'dejeuner', statut: 'mange' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('« Mangé ailleurs » avec 900 envoie statut mange_ailleurs kcal 900 ; sans valeur, kcal null', async () => {
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    let feuille = await ouvrir(u, 'Chili');
    await u.type(within(feuille).getByLabelText(/Calories/), '900');
    await u.click(within(feuille).getByRole('button', { name: 'Mangé ailleurs' }));
    expect(appeler).toHaveBeenLastCalledWith({ action: 'statut', date: AUJOURDHUI, creneau: 'dejeuner', statut: 'mange_ailleurs', kcal: 900 });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    feuille = await ouvrir(u, 'Bolognaise');
    await u.click(within(feuille).getByRole('button', { name: 'Mangé ailleurs' }));
    expect(appeler).toHaveBeenLastCalledWith({ action: 'statut', date: AUJOURDHUI, creneau: 'diner', statut: 'mange_ailleurs', kcal: null });
  });

  it('« Désactiver aujourd\'hui » envoie le statut desactive', async () => {
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    const feuille = await ouvrir(u, 'Chili');
    await u.click(within(feuille).getByRole('button', { name: "Désactiver aujourd'hui" }));
    expect(appeler).toHaveBeenCalledWith({ action: 'statut', date: AUJOURDHUI, creneau: 'dejeuner', statut: 'desactive' });
  });

  it('« Réactiver » n\'apparaît que pour un repas non prévu dont l\'heure n\'est pas passée, et envoie prevu', async () => {
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    // prévu : pas de Réactiver
    let feuille = await ouvrir(u, 'Chili');
    expect(within(feuille).queryByRole('button', { name: 'Réactiver' })).not.toBeInTheDocument();
    await u.click(within(feuille).getByRole('button', { name: 'Annuler' }));
    // mangé, 7 h 30 + 60 min < 10 h : passé, pas de Réactiver
    feuille = await ouvrir(u, 'Porridge');
    expect(within(feuille).queryByRole('button', { name: 'Réactiver' })).not.toBeInTheDocument();
    await u.click(within(feuille).getByRole('button', { name: 'Annuler' }));
    // désactivé à 16 h 30 : à venir
    feuille = await ouvrir(u, 'Pomme');
    expect(within(feuille).queryByRole('button', { name: 'Autre chose' })).not.toBeInTheDocument();
    await u.click(within(feuille).getByRole('button', { name: 'Réactiver' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'statut', date: AUJOURDHUI, creneau: 'collation', statut: 'prevu' });
  });

  it('« Réactiver » est refusé une fois l\'heure + 60 min passée', async () => {
    vi.setSystemTime(new Date(2026, 11, 8, 17, 45)); // 16 h 30 + 60 min = 17 h 30 : passé
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    const feuille = await ouvrir(u, 'Pomme');
    expect(within(feuille).queryByRole('button', { name: 'Réactiver' })).not.toBeInTheDocument();
  });

  it('« Réactiver » sur un jour à venir', async () => {
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    await u.click(within(screen.getByRole('navigation', { name: 'Jours suivants' })).getByRole('button', { name: /mer\.? 9/ }));
    const feuille = await ouvrir(u, 'Bolognaise');
    await u.click(within(feuille).getByRole('button', { name: 'Réactiver' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'statut', date: DEMAIN, creneau: 'diner', statut: 'prevu' });
  });

  it('pouces : « J\'aime » et « Je n\'aime pas » envoient le retour sur la recette', async () => {
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    const feuille = await ouvrir(u, 'Chili');
    await u.click(within(feuille).getByRole('button', { name: "J'aime" }));
    expect(appeler).toHaveBeenLastCalledWith({ action: 'retour', recetteId: 'chili', type: 'like' });
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Annuler' }));
    const autre = await ouvrir(u, 'Bolognaise');
    await u.click(within(autre).getByRole('button', { name: "Je n'aime pas" }));
    expect(appeler).toHaveBeenLastCalledWith({ action: 'retour', recetteId: 'bolo', type: 'dislike' });
  });

  it('pouces : un avis envoyé l\'est une fois ; les pouces restent désactivés, celui choisi est enfoncé', async () => {
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    const feuille = await ouvrir(u, 'Chili');
    const jaime = within(feuille).getByRole('button', { name: "J'aime" });
    expect(jaime).toHaveAttribute('aria-pressed', 'false');
    await u.click(jaime);
    expect(await within(screen.getByRole('dialog')).findByText("Merci, c'est noté.")).toBeInTheDocument();
    const pouce = (nom: string) => within(screen.getByRole('dialog')).getByRole('button', { name: nom });
    expect(pouce("J'aime")).toBeDisabled();
    expect(pouce("Je n'aime pas")).toBeDisabled();
    expect(pouce("J'aime")).toHaveAttribute('aria-pressed', 'true');
    expect(pouce("Je n'aime pas")).toHaveAttribute('aria-pressed', 'false');
    await u.click(pouce("J'aime"));
    await u.click(pouce("Je n'aime pas"));
    // Feuille refermée puis rouverte sur la même recette : l'avis est toujours là, rien ne repart.
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Annuler' }));
    await ouvrir(u, 'Chili');
    expect(pouce("J'aime")).toBeDisabled();
    expect(pouce("J'aime")).toHaveAttribute('aria-pressed', 'true');
    expect(appeler.mock.calls.filter(([a]) => a.action === 'retour')).toHaveLength(1);
  });

  it('pouces : un envoi raté laisse les pouces actifs, pour réessayer', async () => {
    appeler.mockRejectedValueOnce(new ErreurApi(500, 'erreur_interne'));
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    const feuille = await ouvrir(u, 'Chili');
    await u.click(within(feuille).getByRole('button', { name: "J'aime" }));
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toBeInTheDocument();
    const jaime = within(screen.getByRole('dialog')).getByRole('button', { name: "J'aime" });
    expect(jaime).toBeEnabled();
    expect(jaime).toHaveAttribute('aria-pressed', 'false');
    await u.click(jaime);
    expect(appeler.mock.calls.filter(([a]) => a.action === 'retour')).toHaveLength(2);
    expect(await within(screen.getByRole('dialog')).findByText("Merci, c'est noté.")).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: "J'aime" })).toBeDisabled();
  });

  it('« Voir la recette » appelle ouvrirRecette avec la date et le créneau', async () => {
    const ouvrirRecette = vi.fn();
    render(<Aujourdhui plan={PLAN} surPlan={() => {}} ouvrirRecette={ouvrirRecette} />);
    await screen.findByText('Chili de boeuf');
    const feuille = await ouvrir(u, 'Chili');
    await u.click(within(feuille).getByRole('button', { name: 'Voir la recette' }));
    expect(ouvrirRecette).toHaveBeenCalledWith(AUJOURDHUI, 'dejeuner');
  });

  it('les avertissements du serveur s\'affichent en phrases', async () => {
    appeler.mockResolvedValue({ ...PLAN, avertissements: ['journee_allegee:120'] });
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    await u.click(within(module(/Chili/)).getByRole('button', { name: /Autre chose/ }));
    expect(await screen.findByText(/Journée allégée de ≈ 120 kcal/)).toBeInTheDocument();
  });

  it('achatsEnPlus : « À acheter en plus : Pain complet »', async () => {
    appeler.mockResolvedValue({ ...PLAN, achatsEnPlus: ['pain_complet'] });
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    await u.click(within(module(/Chili/)).getByRole('button', { name: /Autre chose/ }));
    expect(await screen.findByText(/À acheter en plus : Pain complet/)).toBeInTheDocument();
  });

  it('« Régénérer la journée » : confirmation, puis un seul appel', async () => {
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    await u.click(screen.getByRole('button', { name: 'Régénérer la journée' }));
    const feuille = screen.getByRole('dialog');
    await u.dblClick(within(feuille).getByRole('button', { name: 'Régénérer' }));
    expect(appeler).toHaveBeenCalledTimes(1);
    expect(appeler).toHaveBeenCalledWith({ action: 'regenerer', date: AUJOURDHUI });
  });
});

describe('Aujourdhui : erreurs et hors ligne', () => {
  it.each([
    ['jour_passe', /jour est passé/],
    ['jour_hors_horizon', /au-delà/],
  ])('409 %s : un message clair, la feuille reste utilisable', async (code, motif) => {
    appeler.mockRejectedValue(new ErreurApi(409, code));
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    await u.click(within(module(/Chili/)).getByRole('button', { name: /Autre chose/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(motif);
    expect(within(module(/Chili/)).getByRole('button', { name: /Autre chose/ })).toBeEnabled();
  });

  it('hors ligne : « Autre chose » est désactivé, avec le message', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    expect(within(module(/Chili/)).getByRole('button', { name: /Autre chose/ })).toBeDisabled();
    expect(screen.getByText('Il faut du réseau pour ça')).toBeInTheDocument();
    const feuille = await ouvrir(u, 'Chili');
    expect(within(feuille).getByRole('button', { name: 'Autre chose' })).toBeDisabled();
    expect(within(feuille).getByRole('button', { name: 'Mangé' })).toBeDisabled();
    expect(within(feuille).getByRole('button', { name: 'Voir la recette' })).toBeEnabled();
  });

  it('référence indisponible : les repas s\'affichent quand même', async () => {
    reference.mockRejectedValue(new Error('hors ligne'));
    render(<Hote plan={PLAN} />);
    expect(await screen.findAllByRole('article')).toHaveLength(4);
    expect(await screen.findByText(/détails des recettes/)).toBeInTheDocument();
  });
});

describe('Aujourdhui : 320 px et texte à 200 %', () => {
  // jsdom ne fait aucune mise en page : on vérifie ici que les règles qui garantissent l'absence de défilement
  // horizontal sont posées (les mesures réelles à 320 px sont dans le rapport, et au bout en bout à la Task 8).
  const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
  const regle = (selecteur: string): string => {
    const m = new RegExp(`(?:^|\\n)${selecteur.replaceAll('.', '\\.').replaceAll('[', '\\[').replaceAll(']', '\\]')}\\s*\\{([^}]*)\\}`).exec(css);
    return m?.[1] ?? '';
  };

  it('pied de module, jours et résumé passent à la ligne au lieu de déborder', () => {
    expect(regle('.module__pied')).toMatch(/flex-wrap:\s*wrap/);
    expect(regle('.jours')).toMatch(/flex-wrap:\s*wrap/);
    expect(regle('.resume')).toMatch(/auto-fit/);
    // Deux colonnes au plus, une seule quand le texte grossit (la colonne minimale est en em) ; les grands modules
    // couvrent toute la ligne quel que soit le nombre de colonnes.
    expect(regle('.grille-repas')).toMatch(/repeat\(auto-fit,\s*minmax\(min\(100%,\s*max\(\d+(\.\d+)?em,/);
    expect(regle('.grille-repas > .module--grand,\n.grille-repas > .module--large')).toMatch(/grid-column:\s*1\s*\/\s*-1/);
    expect(regle('.module__nom')).toMatch(/overflow-wrap:\s*anywhere/);
  });

  it('aucune largeur fixe en px ni défilement horizontal dans les classes ajoutées', () => {
    const ajout = css.slice(css.indexOf('Task 5 : écran du jour'));
    expect(ajout).not.toMatch(/(?:^|[^-])width:\s*\d+px/);
    expect(ajout).not.toMatch(/overflow-x:\s*(?:auto|scroll)/);
    expect(ajout).not.toMatch(/white-space:\s*nowrap/);
    expect(ajout).not.toMatch(/box-shadow|linear-gradient|border:\s*1px/);
  });

  it('les cibles tactiles gardent 44 px : pilule et nom du repas', () => {
    expect(regle('.pilule')).toMatch(/min-height:\s*var\(--cible\)/);
    expect(regle('.module__nom')).toMatch(/min-height:\s*var\(--cible\)/);
  });

  it('aucun style en ligne dans le rendu', async () => {
    const { container } = render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    expect(container.querySelector('[style]')).toBeNull();
  });
});

describe('Fix round 1', () => {
  /** Jour avec un dîner mangé ailleurs sans kcal précisées. */
  const jourAilleursSansKcal = (cibleCreneau?: number): ReponsePlan => {
    const j = jour(AUJOURDHUI, [repas(AUJOURDHUI, 'dejeuner', 'chili', 966), repas(AUJOURDHUI, 'diner', 'bolo', 828, { statut: 'mange_ailleurs' })], 1800);
    j.ajustements.mangeAilleurs = { diner: null };
    if (cibleCreneau !== undefined) j.plan.cibles.cibles = { diner: cibleCreneau };
    return { ...PLAN, jours: [j] };
  };

  it('mangé ailleurs sans kcal : le résumé compte la cible du créneau (pas 0)', async () => {
    render(<Hote plan={jourAilleursSansKcal(834)} />);
    const resume = await screen.findByRole('region', { name: 'Résumé de la journée' });
    expect(within(resume).getByText(/≈ 1.800/)).toBeInTheDocument();
    expect(within(resume).queryByText(/de ta cible/)).not.toBeInTheDocument();
  });

  it('mangé ailleurs sans kcal : la répartition (%) de la cible du jour passe avant la cible du créneau', async () => {
    // cible du jour 1 800 × 30 % = 540 ; 966 + 540 = 1 506 (la cible de créneau 834 est ignorée)
    render(<Hote plan={jourAilleursSansKcal(834)} repartition={{ petit_dejeuner: 25, dejeuner: 35, collation: 10, diner: 30 }} />);
    const resume = await screen.findByRole('region', { name: 'Résumé de la journée' });
    expect(within(resume).getByText(/≈ 1.506/)).toBeInTheDocument();
    expect(within(resume).queryByText(/kcal non précisées/)).not.toBeInTheDocument();
  });

  it('mangé ailleurs avec kcal déclarées : la répartition n\'intervient pas', async () => {
    const plan = jourAilleursSansKcal();
    plan.jours[0]!.ajustements.mangeAilleurs = { diner: 700 };
    render(<Hote plan={plan} repartition={{ petit_dejeuner: 25, dejeuner: 35, collation: 10, diner: 30 }} />);
    const resume = await screen.findByRole('region', { name: 'Résumé de la journée' });
    expect(within(resume).getByText(/≈ 1.666/)).toBeInTheDocument();
  });

  it('mangé ailleurs sans kcal et sans cible de créneau : pas d\'écart, « kcal non précisées »', async () => {
    render(<Hote plan={jourAilleursSansKcal()} />);
    const resume = await screen.findByRole('region', { name: 'Résumé de la journée' });
    expect(within(resume).queryByText(/de ta cible/)).not.toBeInTheDocument();
    expect(within(resume).getByText(/kcal non précisées/)).toBeInTheDocument();
  });

  async function feuilleChili() {
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    return ouvrir(u, 'Chili');
  }
  it.each([['1 200', 1200], ['1 200', 1200], ['12,5', 13], ['900', 900]])('saisie « %s » : envoyée comme %i kcal', async (saisie, attendu) => {
    const feuille = await feuilleChili();
    await u.type(within(feuille).getByLabelText(/Calories/), saisie);
    await u.click(within(feuille).getByRole('button', { name: 'Mangé ailleurs' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'statut', date: AUJOURDHUI, creneau: 'dejeuner', statut: 'mange_ailleurs', kcal: attendu });
  });

  it.each(['900 kcal', 'abc', '0', '12345', '-5'])('saisie invalide « %s » : message, bouton désactivé, aucun appel', async (saisie) => {
    const feuille = await feuilleChili();
    const champ = within(feuille).getByLabelText(/Calories/);
    await u.type(champ, saisie);
    const bouton = within(feuille).getByRole('button', { name: 'Mangé ailleurs' });
    expect(bouton).toBeDisabled();
    expect(champ).toHaveAttribute('aria-invalid', 'true');
    const erreur = within(feuille).getByText(/entre 1 et 9.999/i);
    expect(champ.getAttribute('aria-describedby')).toContain(erreur.id);
    await u.click(bouton);
    expect(appeler).not.toHaveBeenCalled();
  });

  it.each([
    ['conflit', /plan a changé/],
    ['requete_invalide', /n'a pas été comprise/],
    ['profil_absent', /profil/],
  ])('erreur %s : message français', async (code, motif) => {
    appeler.mockRejectedValue(new ErreurApi(code === 'requete_invalide' ? 400 : 409, code));
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    await u.click(within(module(/Chili/)).getByRole('button', { name: /Autre chose/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(motif);
  });

  it('repas_absent : le plan est réellement rechargé (assurer) puis remplacé', async () => {
    const neuf: ReponsePlan = { ...PLAN, jours: [jour(AUJOURDHUI, [repas(AUJOURDHUI, 'dejeuner', 'curry', 900)])] };
    appeler.mockRejectedValueOnce(new ErreurApi(409, 'repas_absent')).mockResolvedValueOnce(neuf);
    const surPlan = vi.fn();
    render(<Hote plan={PLAN} surPlan={surPlan} />);
    await screen.findByText('Chili de boeuf');
    await u.click(within(module(/Chili/)).getByRole('button', { name: /Autre chose/ }));
    expect(await screen.findByText('Curry de pois chiches')).toBeInTheDocument();
    expect(appeler).toHaveBeenLastCalledWith({ action: 'assurer' });
    expect(surPlan).toHaveBeenCalledWith(neuf);
    expect(screen.getByRole('alert')).toHaveTextContent(/n'existe plus/);
  });

  it('horloge vivante : à la minute et au retour au premier plan, le prochain repas suit l\'heure', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(2026, 11, 8, 10, 0));
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    expect(module(/Chili/)).toHaveClass('module--grand');
    vi.setSystemTime(new Date(2026, 11, 8, 13, 45)); // 12 h 30 + 60 min passé
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(module(/Bolognaise/)).toHaveClass('module--grand');
    expect(module(/Chili/)).not.toHaveClass('module--grand');
    vi.setSystemTime(new Date(2026, 11, 8, 8, 0));
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(module(/Chili/)).toHaveClass('module--grand');
  });

  it('feuille ouverte : le reste de l\'écran est inerte, et redevient actif à la fermeture', async () => {
    const { container } = render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    expect(container.querySelector('[inert]')).toBeNull();
    const feuille = await ouvrir(u, 'Chili');
    const inerte = container.querySelector('[inert]');
    expect(inerte).not.toBeNull();
    expect(inerte).toContainElement(screen.getByRole('region', { name: 'Résumé de la journée' }));
    expect(inerte).not.toContainElement(feuille);
    await u.click(within(feuille).getByRole('button', { name: 'Annuler' }));
    expect(container.querySelector('[inert]')).toBeNull();
  });

  it('le focus reste dans la feuille quand le bouton focalisé devient désactivé pendant l\'appel', async () => {
    appeler.mockReturnValue(new Promise(() => {}));
    render(<Hote plan={PLAN} />);
    await screen.findByText('Chili de boeuf');
    const feuille = await ouvrir(u, 'Chili');
    await u.click(within(feuille).getByRole('button', { name: 'Mangé' }));
    expect(within(feuille).getByRole('button', { name: 'Mangé' })).toBeDisabled();
    expect(document.activeElement).toBe(feuille);
  });
});

describe('Aujourdhui : suivi du jour', () => {
  const HIER = '2026-12-07';
  const suivi = (o: Partial<NonNullable<ReponsePlan['suivi']>> = {}): NonNullable<ReponsePlan['suivi']> => (
    { aujourdhui: AUJOURDHUI, fringales: [], ecarts: [], objectifProteinesG: 144, ...o });
  const avec = (s?: NonNullable<ReponsePlan['suivi']>): ReponsePlan => ({ ...PLAN, suivi: s });
  const apresLeDiner = () => vi.setSystemTime(new Date(2026, 11, 8, 20, 0));

  it('résumé : protéines ≈ atteint / objectif ; sans suivi, l\'affichage actuel', async () => {
    const { unmount } = render(<Hote plan={avec(suivi())} />);
    const resume = await screen.findByRole('region', { name: 'Résumé de la journée' });
    // 600/20 + 966/20 + 828/20 = 30 + 48,3 + 41,4 = 119,7 → 120
    expect(within(resume).getByText(/≈ 120 \/ 144 g/)).toBeInTheDocument();
    expect(within(resume).getByLabelText(/Protéines ≈ 120 \/ 144 g/)).toBeInTheDocument();
    unmount();
    render(<Hote plan={avec()} />);
    expect(within(await screen.findByRole('region', { name: 'Résumé de la journée' })).getByText(/^120 g$/)).toBeInTheDocument();
  });

  it('avant le dîner : la question d\'hier si elle n\'a pas de réponse ; pas de question si hier est répondu', async () => {
    const { unmount } = render(<Hote plan={avec(suivi())} />);
    expect(await screen.findByRole('heading', { name: 'Fringale hier ?' })).toBeInTheDocument();
    unmount();
    render(<Hote plan={avec(suivi({ fringales: [{ date: HIER, moments: ['soir'] }] }))} />);
    await screen.findByText('Chili de boeuf');
    expect(screen.queryByRole('heading', { name: /Fringale/ })).not.toBeInTheDocument();
  });

  it('à partir de l\'heure du dîner : « Fringale aujourd\'hui ? » ; plusieurs moments cochés puis envoyés', async () => {
    apresLeDiner();
    appeler.mockResolvedValue(avec(suivi({ fringales: [{ date: AUJOURDHUI, moments: ['apres_midi', 'soir'] }] })));
    render(<Hote plan={avec(suivi())} />);
    expect(await screen.findByRole('heading', { name: "Fringale aujourd'hui ?" })).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Après-midi' }));
    await u.click(screen.getByRole('button', { name: 'Soir' }));
    expect(screen.getByRole('button', { name: 'Soir' })).toHaveAttribute('aria-pressed', 'true');
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'fringale', date: AUJOURDHUI, moments: ['apres_midi', 'soir'] });
    // Une fois répondue : une ligne avec « Modifier ».
    expect(await screen.findByText("Fringale aujourd'hui : après-midi, soir.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Modifier' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Fringale/ })).not.toBeInTheDocument();
  });

  it('« Non » envoie des moments vides', async () => {
    apresLeDiner();
    render(<Hote plan={avec(suivi())} />);
    await u.click(await screen.findByRole('button', { name: 'Non' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'fringale', date: AUJOURDHUI, moments: [] });
  });

  it('« Modifier » rouvre la question avec la réponse donnée', async () => {
    apresLeDiner();
    render(<Hote plan={avec(suivi({ fringales: [{ date: AUJOURDHUI, moments: ['soir'] }] }))} />);
    await u.click(await screen.findByRole('button', { name: 'Modifier' }));
    expect(screen.getByRole('button', { name: 'Soir' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('« J\'ai craqué » : trois tailles avec exemple, un tapotement envoie l\'écart, message sans reproche', async () => {
    appeler.mockResolvedValue(avec(suivi({ ecarts: [{ id: 'e1', date: AUJOURDHUI, taille: 'moyen' }] })));
    render(<Hote plan={avec(suivi())} />);
    await u.click(await screen.findByRole('button', { name: "J'ai craqué" }));
    const feuille = screen.getByRole('dialog');
    expect(within(feuille).getByText(/Petit · ≈ 200 kcal/)).toBeInTheDocument();
    expect(within(feuille).getByText(/Moyen · ≈ 500 kcal/)).toBeInTheDocument();
    expect(within(feuille).getByText(/Gros · ≈ 1.000 kcal/)).toBeInTheDocument();
    expect(within(feuille).getByText('une viennoiserie')).toBeInTheDocument();
    expect(within(feuille).getByText('un burger')).toBeInTheDocument();
    expect(within(feuille).getByText('une pizza entière, apéritif compris')).toBeInTheDocument();
    await u.click(within(feuille).getByRole('button', { name: /Moyen/ }));
    expect(appeler).toHaveBeenCalledWith({ action: 'ecart', taille: 'moyen' });
    expect(await screen.findByText('Pas de souci : on reprend au prochain repas, rien à compenser.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('un double tapotement n\'envoie l\'écart qu\'une fois', async () => {
    appeler.mockReturnValue(new Promise(() => {}));
    render(<Hote plan={avec(suivi())} />);
    await u.click(await screen.findByRole('button', { name: "J'ai craqué" }));
    const petit = within(screen.getByRole('dialog')).getByRole('button', { name: /Petit/ });
    await u.dblClick(petit);
    expect(appeler.mock.calls.filter(([a]) => a.action === 'ecart')).toHaveLength(1);
  });

  it('les kcal des écarts du jour s\'ajoutent au total ; « Annuler » envoie ecart_annuler', async () => {
    render(<Hote plan={avec(suivi({ ecarts: [{ id: 'e1', date: AUJOURDHUI, taille: 'moyen' }] }))} />);
    const resume = await screen.findByRole('region', { name: 'Résumé de la journée' });
    expect(within(resume).getByText(/≈ 2.894/)).toBeInTheDocument(); // 2 394 + 500
    await u.click(screen.getByRole('button', { name: "Annuler l'écart moyen" }));
    expect(appeler).toHaveBeenCalledWith({ action: 'ecart_annuler', id: 'e1' });
  });

  it('hors ligne : « Il faut du réseau pour ça », rien n\'est envoyé', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    try {
      render(<Hote plan={avec(suivi())} />);
      expect((await screen.findAllByText('Il faut du réseau pour ça')).length).toBeGreaterThan(0);
      expect(screen.getByRole('button', { name: "J'ai craqué" })).toBeDisabled();
      expect(appeler).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    }
  });
});
