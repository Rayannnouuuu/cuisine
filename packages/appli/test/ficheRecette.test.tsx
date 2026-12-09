import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Accompagnement, Ingredient, Nutriments, Recette, RepasPlanifie } from '@cuisine/core';
import { appelerCuisine, ErreurApi } from '../src/api.ts';
import { FicheRecette } from '../src/ecrans/FicheRecette.tsx';
import { lotDe } from '../src/lots.ts';
import { chargerPrixUtilisateur, enregistrerPrix } from '../src/prix.ts';
import { chargerReference } from '../src/reference.ts';
import type { ReferenceChargee } from '../src/reference.ts';
import type { JourStocke } from '../src/types.ts';

vi.mock('../src/api.ts', async (original) => ({ ...(await original<typeof import('../src/api.ts')>()), appelerCuisine: vi.fn() }));
vi.mock('../src/reference.ts', () => ({ chargerReference: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({ supabase: { auth: {} } }));
vi.mock('../src/prix.ts', async (original) => ({
  ...(await original<typeof import('../src/prix.ts')>()),
  chargerPrixUtilisateur: vi.fn(async () => ({})), enregistrerPrix: vi.fn(async () => undefined), retablirPrix: vi.fn(async () => undefined),
}));

const appeler = vi.mocked(appelerCuisine);
const reference = vi.mocked(chargerReference);

const nut = (kcal: number): Nutriments => ({ kcal, proteines: 52, glucides: 90, lipides: 20, sucres: 5, fibres: 16 });
const ING = (id: string, nom: string): Ingredient => ({
  id, nom, ciqualCode: '0', prix: 1, unitePrix: 'kg', rayon: 'epicerie', placard: false, familles: [], pour100g: nut(100),
});
const RECETTE: Recette = {
  id: 'bolo', nom: 'Bolognaise de soja', creneaux: ['diner'], etapes: ['Fais revenir les carottes.', 'Ajoute le coulis.'],
  lignes: [
    { ingredientId: 'pst', quantite: 100, unite: 'g', ajustable: true },
    { ingredientId: 'pates', quantite: 200, unite: 'g', ajustable: true },
    { ingredientId: 'bouillon', quantite: 250, unite: 'ml', ajustable: false },
  ],
  tempsPreparationMin: 10, tempsCuissonMin: 15, materiel: ['four'], cuisine: 'italienne', etiquettes: ['vegetarien'],
  proteinePrincipale: 'soja', transportable: true, portionsMax: 2, conservationJours: 3, source: 'amorcage',
};
const REFERENCE: ReferenceChargee = {
  ingredients: new Map([ING('pst', 'Protéines de soja texturées'), ING('pates', 'Pâtes complètes'), ING('bouillon', 'Bouillon'), ING('pain_complet', 'Pain complet')].map((i) => [i.id, i])),
  recettes: new Map([[RECETTE.id, RECETTE]]),
  accompagnements: new Map<string, Accompagnement>(),
};
const REPAS: RepasPlanifie = {
  date: '2026-12-08', creneau: 'diner', recetteId: 'bolo', facteur: 1.5, nutriments: nut(828), coutEur: 2.4, poidsG: 500,
  legumesG: 100, satiete: 80, origine: 'cuisine', statut: 'prevu',
};
const REPONSE = { jours: [], avertissements: [], achatsEnPlus: [] };

beforeEach(() => {
  reference.mockResolvedValue(REFERENCE);
  appeler.mockResolvedValue(REPONSE);
});

const afficher = (repas = REPAS, extra: Partial<Parameters<typeof FicheRecette>[0]> = {}) =>
  render(<FicheRecette repas={repas} heureRepas="19:30" surRetour={vi.fn()} {...extra} />);

describe('FicheRecette', () => {
  it('en-tête : nom, créneau, heure et portion', async () => {
    afficher();
    expect(await screen.findByRole('heading', { level: 1, name: 'Bolognaise de soja' })).toBeInTheDocument();
    expect(screen.getByText(/Dîner · 19 h 30/)).toBeInTheDocument();
    expect(screen.getByText('Portion × 1,5')).toBeInTheDocument();
  });

  it('au facteur 1,5 : une ligne ajustable de 200 g affiche 300 g, une ligne non ajustable reste telle quelle', async () => {
    afficher();
    const liste = await screen.findByRole('list', { name: 'Ingrédients' });
    expect(within(liste).getByText('Pâtes complètes').parentElement).toHaveTextContent('300 g');
    expect(within(liste).getByText('Bouillon').parentElement).toHaveTextContent('250 ml');
  });

  it('protéines de soja à 100 g : ≈ 40 g sec à côté', async () => {
    afficher({ ...REPAS, facteur: 1 });
    expect(await screen.findByText('≈ 40 g sec')).toBeInTheDocument();
  });

  it('un lot de facteurs [1, 1.2] : quantité totale (2,2 fois) et 2 boîtes', async () => {
    afficher({ ...REPAS, facteur: 1 }, { lot: { facteurs: [1, 1.2], poidsG: 1100 } });
    const encadre = await screen.findByRole('region', { name: 'À cuisiner' });
    expect(within(encadre).getByText('Pâtes complètes').parentElement).toHaveTextContent('440 g');
    expect(within(encadre).getByText('Bouillon').parentElement).toHaveTextContent('250 ml');
    expect(encadre).toHaveTextContent("2 boîtes d'environ 550 g");
  });

  it("sans lot : pas d'encadré « À cuisiner »", async () => {
    afficher();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('region', { name: 'À cuisiner' })).not.toBeInTheDocument();
  });

  it("un accompagnement s'affiche en dernière ligne avec sa dose", async () => {
    afficher({ ...REPAS, accompagnement: { id: 'pain', ingredientId: 'pain_complet', quantite: 2, unite: 'unite', nutriments: nut(150), coutEur: 0.3, poidsG: 60 } });
    const liste = await screen.findByRole('list', { name: 'Ingrédients' });
    const lignes = within(liste).getAllByRole('listitem');
    expect(lignes.at(-1)).toHaveTextContent('Pain complet');
    expect(lignes.at(-1)).toHaveTextContent('2 tranches de pain complet');
  });

  it('étapes numérotées, infos, kcal précédées de ≈, coût, étiquettes, recette de base', async () => {
    afficher();
    const etapes = await screen.findByRole('list', { name: 'Étapes' });
    expect(within(etapes).getAllByRole('listitem')).toHaveLength(2);
    expect(etapes.tagName).toBe('OL');
    expect(screen.getByText('≈ 828 kcal')).toBeInTheDocument();
    expect(screen.getByText('52 g')).toBeInTheDocument();
    expect(screen.getByText('≈ 2,40 €')).toBeInTheDocument();
    expect(screen.getByText('10 min de préparation')).toBeInTheDocument();
    expect(screen.getByText('15 min de cuisson')).toBeInTheDocument();
    expect(screen.getByText('four')).toBeInTheDocument();
    expect(screen.getByText('vegetarien')).toBeInTheDocument();
    expect(screen.getByText('Recette de base')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Cale très bien' })).toBeInTheDocument();
  });

  it('Retour appelle surRetour', async () => {
    const surRetour = vi.fn();
    afficher(REPAS, { surRetour });
    await userEvent.click(await screen.findByRole('button', { name: 'Retour' }));
    expect(surRetour).toHaveBeenCalled();
  });

  it('depuis la bibliothèque : types de repas en surtitre, « Portion de base », ses actions à la place des pouces', async () => {
    render(
      <FicheRecette
        repas={{ ...REPAS, facteur: 1 }} surRetour={vi.fn()}
        actionsBibliotheque={<button type="button">Ajouter aux favoris</button>}
      />,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Bolognaise de soja' })).toBeInTheDocument();
    expect(screen.getByText('Dîner')).toBeInTheDocument();
    expect(screen.getByText('Portion de base')).toBeInTheDocument();
    expect(within(await screen.findByRole('list', { name: 'Ingrédients' })).getByText('Pâtes complètes').parentElement).toHaveTextContent('200 g');
    expect(screen.getByRole('button', { name: 'Ajouter aux favoris' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "J'aime" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Je n'aime pas" })).not.toBeInTheDocument();
  });

  it('pouce : un seul appel retour même en cas de double tapotement', async () => {
    let fin: () => void = () => {};
    appeler.mockImplementation(() => new Promise((r) => { fin = () => r(REPONSE); }));
    afficher();
    const bouton = await screen.findByRole('button', { name: "J'aime" });
    await userEvent.dblClick(bouton);
    expect(appeler).toHaveBeenCalledTimes(1);
    expect(appeler).toHaveBeenCalledWith({ action: 'retour', recetteId: 'bolo', type: 'like' });
    expect(bouton).toBeDisabled();
    fin();
    expect(await screen.findByText("Merci, c'est noté.")).toBeInTheDocument();
  });

  it('après un pouce réussi : les deux pouces restent désactivés, aucun second retour', async () => {
    appeler.mockResolvedValue(REPONSE);
    afficher();
    await userEvent.click(await screen.findByRole('button', { name: "J'aime" }));
    expect(await screen.findByText("Merci, c'est noté.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "J'aime" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "J'aime" })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: "Je n'aime pas" })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: "Je n'aime pas" }));
    expect(appeler).toHaveBeenCalledTimes(1);
  });

  it('pouce bas, puis erreur : message, bouton de nouveau actif', async () => {
    appeler.mockRejectedValue(new ErreurApi(0, 'hors_ligne'));
    afficher();
    await userEvent.click(await screen.findByRole('button', { name: "Je n'aime pas" }));
    expect(appeler).toHaveBeenCalledWith({ action: 'retour', recetteId: 'bolo', type: 'dislike' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Il faut du réseau pour ça');
    expect(screen.getByRole('button', { name: "Je n'aime pas" })).toBeEnabled();
  });

  it('référence indisponible : un message et le bouton Retour', async () => {
    reference.mockRejectedValue(new Error('x'));
    afficher();
    expect(await screen.findByText(/pas disponibles/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retour' })).toBeInTheDocument();
  });
});

describe('FicheRecette : correction des prix', () => {
  beforeEach(() => {
    vi.mocked(chargerPrixUtilisateur).mockResolvedValue({ pates: 2.2 });
    vi.mocked(enregistrerPrix).mockClear();
  });

  it('toucher un ingrédient ouvre « Je le paie plutôt… », au prix corrigé de cet ingrédient', async () => {
    const u = userEvent.setup();
    afficher();
    const liste = await screen.findByRole('list', { name: 'Ingrédients' });
    expect(screen.getByText('Touche un ingrédient pour corriger son prix.')).toBeInTheDocument();
    await u.click(within(liste).getByRole('button', { name: /Pâtes complètes/ }));
    const feuille = screen.getByRole('dialog', { name: 'Je le paie plutôt…' });
    expect(within(feuille).getByText('Pâtes complètes')).toBeInTheDocument();
    expect(within(feuille).getByLabelText('Prix en €/kg')).toHaveValue('2,20');
    expect(feuille).toHaveTextContent('Prix par défaut : ≈ 1,00 €/kg');
  });

  it('un ingrédient sans prix corrigé s\'ouvre au prix par défaut ; l\'accompagnement se corrige aussi', async () => {
    const u = userEvent.setup();
    afficher({ ...REPAS, accompagnement: { id: 'pain', ingredientId: 'pain_complet', quantite: 2, unite: 'unite', nutriments: nut(150), coutEur: 0.3, poidsG: 60 } });
    const liste = await screen.findByRole('list', { name: 'Ingrédients' });
    await u.click(within(liste).getByRole('button', { name: /Pain complet/ }));
    expect(within(screen.getByRole('dialog')).getByText('Pain complet')).toBeInTheDocument();
    expect(screen.getByLabelText('Prix en €/kg')).toHaveValue('1,00');
  });

  it('après enregistrement : la feuille se ferme et une phrase dit que les repas déjà prévus gardent leur coût', async () => {
    const u = userEvent.setup();
    afficher();
    const liste = await screen.findByRole('list', { name: 'Ingrédients' });
    await u.click(within(liste).getByRole('button', { name: /Bouillon/ }));
    const champ = screen.getByLabelText('Prix en €/kg');
    await u.clear(champ);
    await u.type(champ, '4,5');
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(enregistrerPrix).toHaveBeenCalledWith('bouillon', 4.5);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Prix enregistré. Il vaut pour tes listes de courses et tes prochains repas : les repas déjà prévus gardent leur coût estimé.',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('≈ 2,40 €')).toBeInTheDocument(); // le coût de ce repas ne change pas
  });

  it('les quantités totales de l\'encadré « À cuisiner » ne sont pas des boutons', async () => {
    afficher({ ...REPAS, facteur: 1 }, { lot: { facteurs: [1, 1.2], poidsG: 1100 } });
    const encadre = await screen.findByRole('region', { name: 'À cuisiner' });
    expect(within(encadre).queryByRole('button')).toBeNull();
  });
});

describe('lotDe', () => {
  const jour = (date: string, rs: RepasPlanifie[]): JourStocke => ({
    date, approvisionne: false, ajustements: { desactives: [], mangeAilleurs: {}, passes: {} },
    plan: { date, cibles: { cibleJourKcal: 2000, cibles: {}, ecartKcal: 0, modifie: false }, repas: rs, relachements: [], avertissements: [] },
  });
  it("rassemble les portions d'une cuisson, accompagnement exclu du poids", () => {
    const a = { ...REPAS, preparationId: 'p1', facteur: 1, poidsG: 500, accompagnement: { id: 'x', ingredientId: 'y', quantite: 1, unite: 'g' as const, nutriments: nut(1), coutEur: 0, poidsG: 60 } };
    const b = { ...REPAS, date: '2026-12-10', preparationId: 'p1', origine: 'reste' as const, facteur: 1.2, poidsG: 600 };
    const autre = { ...REPAS, date: '2026-12-09', preparationId: 'p2' };
    const lot = lotDe([jour('2026-12-08', [a]), jour('2026-12-09', [autre]), jour('2026-12-10', [b])], a);
    expect(lot).toEqual({ facteurs: [1, 1.2], poidsG: 1040, dateCuisson: '2026-12-08' });
  });
  it('une seule portion ou pas de préparation : undefined', () => {
    expect(lotDe([jour('2026-12-08', [REPAS])], REPAS)).toBeUndefined();
    const seul = { ...REPAS, preparationId: 'p1' };
    expect(lotDe([jour('2026-12-08', [seul])], seul)).toBeUndefined();
  });
});
