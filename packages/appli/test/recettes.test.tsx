import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { get, set } from 'idb-keyval';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Accompagnement, Ingredient, Nutriments, Recette } from '@cuisine/core';
import { appelerCuisine, ErreurApi } from '../src/api.ts';
import type { ReponsePlan } from '../src/api.ts';
import { Recettes } from '../src/ecrans/Recettes.tsx';
import { CLE_ETAT_RECETTES } from '../src/etatRecettes.ts';
import { chargerReference } from '../src/reference.ts';
import type { ReferenceChargee } from '../src/reference.ts';
import { supabase } from '../src/supabase.ts';

vi.mock('../src/api.ts', async (original) => ({ ...(await original<typeof import('../src/api.ts')>()), appelerCuisine: vi.fn() }));
vi.mock('idb-keyval', () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }));
vi.mock('../src/reference.ts', () => ({ chargerReference: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({ supabase: { from: vi.fn() } }));

const appeler = vi.mocked(appelerCuisine);
const from = vi.mocked(supabase.from);

const nut = (kcal: number): Nutriments => ({ kcal, proteines: 10, glucides: 20, lipides: 5, sucres: 3, fibres: 4 });
const ING = (id: string, nom: string): Ingredient => ({
  id, nom, ciqualCode: '0', prix: 4, unitePrix: 'kg', rayon: 'epicerie', placard: false, familles: [], pour100g: nut(200),
});
const recette = (id: string, nom: string, o: Partial<Recette> = {}): Recette => ({
  id, nom, creneaux: ['diner'], etapes: ['Cuire.'],
  lignes: [{ ingredientId: 'boeuf', quantite: 150, unite: 'g', ajustable: true }, { ingredientId: 'haricots', quantite: 200, unite: 'g', ajustable: true }],
  tempsPreparationMin: 15, tempsCuissonMin: 30, materiel: [], cuisine: 'mexicaine', etiquettes: ['sale'], proteinePrincipale: 'boeuf',
  transportable: true, portionsMax: 2, conservationJours: 2, source: 'amorcage', ...o,
});
const RECETTES = [
  recette('chili', 'Chili de bœuf', { creneaux: ['dejeuner', 'diner'] }),
  recette('creme', 'Crème brûlée au skyr', {
    creneaux: ['collation'], tempsPreparationMin: 10, tempsCuissonMin: 0, etiquettes: ['sucre', 'rapide'],
    lignes: [{ ingredientId: 'skyr', quantite: 150, unite: 'g', ajustable: true }],
  }),
  recette('flan', 'Flan pâtissier', { creneaux: ['collation'], etiquettes: ['sucre'] }),
  recette('dahl', 'Dahl de lentilles', { tempsPreparationMin: 10, tempsCuissonMin: 10, etiquettes: ['vegetarien', 'plaisir'] }),
];
const REFERENCE: ReferenceChargee = {
  ingredients: new Map([ING('boeuf', 'Bœuf haché'), ING('haricots', 'Haricots rouges'), ING('skyr', 'Skyr')].map((i) => [i.id, i])),
  recettes: new Map(RECETTES.map((r) => [r.id, r])),
  accompagnements: new Map<string, Accompagnement>(),
};
const PLAN: ReponsePlan = { jours: [], avertissements: [], achatsEnPlus: [] };

let magasin: Map<string, unknown>;
let retoursServeur: { recette_id: string; type: string }[];

let prixServeur: { ingredient_id: string; prix: number }[];

/** `retour` : les retours de goût ; `prix_utilisateur` : les prix corrigés. */
function requeteRetours(table = 'retour') {
  const chaine: Record<string, unknown> = {};
  for (const m of ['select', 'in', 'order']) chaine[m] = () => chaine;
  chaine.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
    Promise.resolve({ data: table === 'prix_utilisateur' ? prixServeur : retoursServeur, error: null }).then(ok, ko);
  return chaine;
}

beforeEach(() => {
  magasin = new Map();
  retoursServeur = [{ recette_id: 'flan', type: 'exclusion' }];
  prixServeur = [];
  vi.mocked(get).mockImplementation(async (k) => structuredClone(magasin.get(String(k))) as never);
  vi.mocked(set).mockImplementation(async (k, v) => void magasin.set(String(k), structuredClone(v)));
  vi.mocked(chargerReference).mockResolvedValue(REFERENCE);
  from.mockImplementation(((table: string) => requeteRetours(table)) as never);
  appeler.mockResolvedValue(PLAN);
});

const afficher = (surPlan = vi.fn()) => {
  render(<Recettes surPlan={surPlan} />);
  return surPlan;
};
const carte = (nom: string) => screen.getByRole('article', { name: nom });
const liste = () => screen.getByRole('list', { name: 'Recettes' });
const nomsAffiches = () => within(liste()).queryAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const titre = (nom: string) => screen.findByRole('heading', { level: 1, name: nom });

async function ouvrir(nom: string) {
  await userEvent.click(await screen.findByRole('button', { name: nom }));
  await titre(nom);
}

describe('Recettes : la bibliothèque', () => {
  it('liste les recettes de la référence par nom, sans les exclues, avec ≈ kcal, ≈ € et le temps', async () => {
    afficher();
    expect(await titre('Recettes')).toBeInTheDocument();
    await screen.findByRole('button', { name: 'Chili de bœuf' });
    expect(nomsAffiches()).toEqual(['Chili de bœuf', 'Crème brûlée au skyr', 'Dahl de lentilles']);
    // 350 g à 200 kcal / 100 g et 4 € / kg
    expect(carte('Chili de bœuf')).toHaveTextContent('≈ 700 kcal · ≈ 1,40 € · 45 min');
    expect(carte('Chili de bœuf')).toHaveTextContent('Déjeuner, dîner');
    expect(within(carte('Chili de bœuf')).getByRole('img', { name: /^Cale/ })).toBeInTheDocument();
    expect(screen.getByText('3 recettes')).toBeInTheDocument();
    expect(from).toHaveBeenCalledWith('retour');
  });

  it('les coûts suivent les prix corrigés de l\'utilisateur', async () => {
    prixServeur = [{ ingredient_id: 'boeuf', prix: 20 }];
    afficher();
    await screen.findByRole('button', { name: 'Chili de bœuf' });
    // 150 g de bœuf à 20 € / kg + 200 g de haricots à 4 € / kg
    await waitFor(() => expect(carte('Chili de bœuf')).toHaveTextContent('≈ 3,80 €'));
    expect(from).toHaveBeenCalledWith('prix_utilisateur');
  });

  it('la recherche ne tient compte ni des accents ni de la casse', async () => {
    afficher();
    await screen.findByRole('button', { name: 'Chili de bœuf' });
    const champ = screen.getByRole('searchbox', { name: 'Chercher une recette' });
    await userEvent.type(champ, 'CREME');
    expect(nomsAffiches()).toEqual(['Crème brûlée au skyr']);
    expect(screen.getByText('1 recette')).toBeInTheDocument();
    await userEvent.clear(champ);
    await userEvent.type(champ, 'lasagnes');
    expect(nomsAffiches()).toEqual([]);
    expect(screen.getByText(/Aucune recette ne correspond/)).toBeInTheDocument();
  });

  it('filtres : type de repas, temps total, étiquette, puis « Effacer les filtres »', async () => {
    afficher();
    await screen.findByRole('button', { name: 'Chili de bœuf' });
    const bouton = screen.getByRole('button', { name: 'Filtres' });
    expect(bouton).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(bouton);
    expect(bouton).toHaveAttribute('aria-expanded', 'true');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Type de repas' }), 'Dîner');
    expect(nomsAffiches()).toEqual(['Chili de bœuf', 'Dahl de lentilles']);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Temps total' }), '20 min au plus');
    expect(nomsAffiches()).toEqual(['Dahl de lentilles']);
    expect(screen.getByRole('button', { name: 'Filtres · 2' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Effacer les filtres' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Étiquette' }), 'Sucré');
    expect(nomsAffiches()).toEqual(['Crème brûlée au skyr']);
    expect(screen.getByRole('option', { name: 'Végétarien' })).toBeInTheDocument();
  });

  it('filtre « Plaisir » ; la puce « Plaisir » apparaît sur la fiche', async () => {
    afficher();
    await userEvent.click(await screen.findByRole('button', { name: /^Filtres/ }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Étiquette' }), 'Plaisir');
    expect(nomsAffiches()).toEqual(['Dahl de lentilles']);
    await ouvrir('Dahl de lentilles');
    expect(await screen.findByText('Plaisir', { selector: '.puce' })).toBeInTheDocument();
  });

  it('toucher une recette ouvre sa fiche à la portion de base, avec « Ajouter aux favoris » à la place des pouces', async () => {
    const surPlan = afficher();
    await ouvrir('Chili de bœuf');
    expect(screen.getByText('Portion de base')).toBeInTheDocument();
    expect(screen.getByText('Déjeuner, dîner')).toBeInTheDocument();
    const ingredients = await screen.findByRole('list', { name: 'Ingrédients' });
    expect(within(ingredients).getByText('Haricots rouges').parentElement).toHaveTextContent('200 g');
    expect(screen.getByText('≈ 700 kcal')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "J'aime" })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Recettes' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Ajouter aux favoris' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'retour', recetteId: 'chili', type: 'favori' });
    expect(await screen.findByRole('button', { name: 'Retirer des favoris' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Ajoutée à tes favoris.');
    expect(surPlan).toHaveBeenCalledWith(PLAN);

    await userEvent.click(screen.getByRole('button', { name: 'Retour' }));
    await titre('Recettes');
    expect(within(carte('Chili de bœuf')).getByText('Favori')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Favoris' }));
    expect(nomsAffiches()).toEqual(['Chili de bœuf']);

    await ouvrir('Chili de bœuf');
    await userEvent.click(screen.getByRole('button', { name: 'Retirer des favoris' }));
    expect(appeler).toHaveBeenLastCalledWith({ action: 'retour', recetteId: 'chili', type: 'retrait_favori' });
    expect(await screen.findByRole('button', { name: 'Ajouter aux favoris' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Retirée de tes favoris.');
  });

  it('« Exclure » demande confirmation, envoie l\'exclusion, et la recette quitte « Toutes »', async () => {
    const surPlan = afficher();
    await ouvrir('Chili de bœuf');
    await userEvent.click(screen.getByRole('button', { name: 'Exclure' }));
    const feuille = screen.getByRole('dialog', { name: 'Exclure cette recette ?' });
    expect(feuille).toHaveTextContent('Elle ne sera plus proposée. Tu pourras revenir en arrière dans « Exclues ».');
    await userEvent.click(within(feuille).getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(appeler).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Exclure' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Exclure' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'retour', recetteId: 'chili', type: 'exclusion' });
    expect(await titre('Recettes')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(surPlan).toHaveBeenCalledWith(PLAN);
    expect(nomsAffiches()).toEqual(['Crème brûlée au skyr', 'Dahl de lentilles']);
    expect(screen.getByText('« Chili de bœuf » ne sera plus proposée. Tu la retrouves dans « Exclues ».')).toBeInTheDocument();
    expect(magasin.get(CLE_ETAT_RECETTES)).toEqual({ favoris: [], exclues: ['flan', 'chili'] });

    await userEvent.click(screen.getByRole('button', { name: 'Exclues' }));
    expect(nomsAffiches()).toEqual(['Chili de bœuf', 'Flan pâtissier']);
  });

  it('exclure une recette d\'un jour où les courses sont faites : achats en plus et avertissements affichés', async () => {
    appeler.mockResolvedValue({
      jours: [], avertissements: ['portions_achetees_perdues:chili@2026-12-09:1'], achatsEnPlus: ['skyr', 'citron_vert'],
    });
    afficher();
    await ouvrir('Chili de bœuf');
    await userEvent.click(screen.getByRole('button', { name: 'Exclure' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Exclure' }));
    expect(await titre('Recettes')).toBeInTheDocument();
    expect(screen.getByText('« Chili de bœuf » ne sera plus proposée. Tu la retrouves dans « Exclues ».')).toBeInTheDocument();
    expect(screen.getByText('À acheter en plus : Skyr, Citron vert.')).toBeInTheDocument();
    expect(screen.getByText("1 portion déjà achetée n'a plus de place dans le plan.")).toBeInTheDocument();
  });

  it('dans « Exclues », « Ne plus exclure » envoie retrait_exclusion : la recette pourra revenir', async () => {
    const surPlan = afficher();
    await screen.findByRole('button', { name: 'Chili de bœuf' });
    await userEvent.click(screen.getByRole('button', { name: 'Exclues' }));
    expect(screen.getByRole('button', { name: 'Exclues' })).toHaveAttribute('aria-pressed', 'true');
    expect(nomsAffiches()).toEqual(['Flan pâtissier']);
    await userEvent.click(screen.getByRole('button', { name: 'Ne plus exclure Flan pâtissier' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'retour', recetteId: 'flan', type: 'retrait_exclusion' });
    expect(await screen.findByText('Elle pourra revenir dans tes prochains repas.')).toBeInTheDocument();
    expect(nomsAffiches()).toEqual([]);
    expect(surPlan).toHaveBeenCalledWith(PLAN);
    await userEvent.click(screen.getByRole('button', { name: 'Toutes' }));
    expect(nomsAffiches()).toContain('Flan pâtissier');
  });

  it('la fiche d\'une recette exclue propose « Ne plus exclure », sans favori ni « Exclure »', async () => {
    afficher();
    await screen.findByRole('button', { name: 'Chili de bœuf' });
    await userEvent.click(screen.getByRole('button', { name: 'Exclues' }));
    await ouvrir('Flan pâtissier');
    expect(screen.queryByRole('button', { name: 'Exclure' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ajouter aux favoris' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ne plus exclure' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'retour', recetteId: 'flan', type: 'retrait_exclusion' });
    expect(await screen.findByText('Elle pourra revenir dans tes prochains repas.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exclure' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ajouter aux favoris' })).toBeInTheDocument();
  });

  it('exclure, ne plus exclure, puis exclure de nouveau : l\'état suit le dernier retour', async () => {
    afficher();
    await ouvrir('Dahl de lentilles');
    await userEvent.click(screen.getByRole('button', { name: 'Exclure' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Exclure' }));
    await titre('Recettes');
    await userEvent.click(screen.getByRole('button', { name: 'Exclues' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ne plus exclure Dahl de lentilles' }));
    await screen.findByText('Elle pourra revenir dans tes prochains repas.');
    await userEvent.click(screen.getByRole('button', { name: 'Toutes' }));
    await ouvrir('Dahl de lentilles');
    await userEvent.click(screen.getByRole('button', { name: 'Exclure' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Exclure' }));
    await titre('Recettes');
    expect(nomsAffiches()).not.toContain('Dahl de lentilles');
    expect(appeler.mock.calls.map(([a]) => (a as { type: string }).type)).toEqual(['exclusion', 'retrait_exclusion', 'exclusion']);
    expect(magasin.get(CLE_ETAT_RECETTES)).toEqual({ favoris: [], exclues: ['flan', 'dahl'] });
  });

  it('hors ligne : la liste reste consultable, les actions sont désactivées avec « Il faut du réseau pour ça. »', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    magasin.set(CLE_ETAT_RECETTES, { favoris: [], exclues: ['creme'] });
    afficher();
    await screen.findByRole('button', { name: 'Chili de bœuf' });
    expect(from).not.toHaveBeenCalled();
    expect(nomsAffiches()).toEqual(['Chili de bœuf', 'Dahl de lentilles', 'Flan pâtissier']);
    await userEvent.click(screen.getByRole('button', { name: 'Exclues' }));
    expect(screen.getByRole('button', { name: 'Ne plus exclure Crème brûlée au skyr' })).toBeDisabled();
    expect(screen.getByText('Il faut du réseau pour ça.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Toutes' }));
    await ouvrir('Chili de bœuf');
    expect(screen.getByRole('button', { name: 'Ajouter aux favoris' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Exclure' })).toBeDisabled();
    expect(screen.getByText('Il faut du réseau pour ça.')).toBeInTheDocument();
    expect(appeler).not.toHaveBeenCalled();
  });

  it('un double tapotement n\'envoie qu\'un retour ; pendant l\'envoi, les actions sont désactivées', async () => {
    let fin: () => void = () => {};
    appeler.mockImplementation(() => new Promise((ok) => { fin = () => ok(PLAN); }));
    afficher();
    await ouvrir('Chili de bœuf');
    const bouton = screen.getByRole('button', { name: 'Ajouter aux favoris' });
    await userEvent.dblClick(bouton);
    expect(appeler).toHaveBeenCalledTimes(1);
    expect(bouton).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Exclure' })).toBeDisabled();
    fin();
    expect(await screen.findByRole('button', { name: 'Retirer des favoris' })).toBeEnabled();
  });

  it('erreur du serveur : un message, l\'état ne change pas', async () => {
    const surPlan = afficher();
    appeler.mockRejectedValue(new ErreurApi(500, 'erreur_interne'));
    await ouvrir('Chili de bœuf');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter aux favoris' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Le serveur ne répond pas comme prévu. Réessaie dans un instant.');
    expect(screen.getByRole('button', { name: 'Ajouter aux favoris' })).toBeEnabled();
    expect(surPlan).not.toHaveBeenCalled();
  });

  it('le réseau tombe pendant l\'exclusion : la feuille reste ouverte avec un message', async () => {
    afficher();
    appeler.mockRejectedValue(new ErreurApi(0, 'hors_ligne'));
    await ouvrir('Chili de bœuf');
    await userEvent.click(screen.getByRole('button', { name: 'Exclure' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Exclure' }));
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('Il faut du réseau pour ça.');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Annuler' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Chili de bœuf' })).toBeInTheDocument();
  });

  it('référence indisponible (hors ligne, sans cache) : un message clair', async () => {
    vi.mocked(chargerReference).mockRejectedValue(new Error('Failed to fetch'));
    afficher();
    expect(await screen.findByText('Les recettes ne sont pas disponibles pour le moment. Réessaie avec du réseau.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Chargement des recettes…')).not.toBeInTheDocument());
  });
});
