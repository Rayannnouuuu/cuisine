import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ingredient } from '@cuisine/core';
import { ErreurApi } from '../src/api.ts';
import { SectionPrix } from '../src/composants/SectionPrix.tsx';
import { Reglages } from '../src/ecrans/Reglages.tsx';
import { chargerIngredients } from '../src/ingredients.ts';
import { estInstallee } from '../src/notifications.ts';
import { chargerPrixUtilisateur, retablirPrix } from '../src/prix.ts';
import { chargerReference } from '../src/reference.ts';
import { SAISIE_DEFAUT } from '../src/reglages.ts';
import { supabase } from '../src/supabase.ts';

vi.mock('../src/supabase.ts', () => ({ supabase: { auth: { signOut: vi.fn() }, from: vi.fn(), rpc: vi.fn() } }));
vi.mock('../src/prix.ts', async (original) => ({
  ...(await original<typeof import('../src/prix.ts')>()),
  chargerPrixUtilisateur: vi.fn(), enregistrerPrix: vi.fn(), retablirPrix: vi.fn(),
}));
vi.mock('../src/reference.ts', () => ({ chargerReference: vi.fn() }));
vi.mock('../src/ingredients.ts', () => ({ chargerIngredients: vi.fn() }));
vi.mock('../src/notifications.ts', () => ({ activerNotifications: vi.fn(), estInstallee: vi.fn() }));

const charger = vi.mocked(chargerPrixUtilisateur);
const retablir = vi.mocked(retablirPrix);

const ING = (id: string, nom: string, prix: number, unitePrix: Ingredient['unitePrix']): Ingredient => ({
  id, nom, ciqualCode: '0', prix, unitePrix, rayon: 'epicerie', placard: false, familles: [],
  pour100g: { kcal: 100, proteines: 1, glucides: 1, lipides: 1, sucres: 0, fibres: 0 },
});
const INGREDIENTS = [ING('riz', 'Riz basmati', 2.4, 'kg'), ING('lait', 'Lait demi-écrémé', 1.05, 'L'), ING('oeuf', 'Œuf', 0.35, 'unite')];

beforeEach(() => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  charger.mockReset().mockResolvedValue({ riz: 3.2, oeuf: 0.4 });
  retablir.mockReset().mockResolvedValue(undefined);
  vi.mocked(chargerReference).mockResolvedValue({
    ingredients: new Map(INGREDIENTS.map((i) => [i.id, i])), recettes: new Map(), accompagnements: new Map(),
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const section = () => screen.getByRole('region', { name: 'Prix corrigés' });
const ligne = (nom: string) => within(section()).getByText(nom).closest('li') as HTMLElement;

describe('Réglages › Prix corrigés', () => {
  it('liste chaque prix corrigé, par nom : prix corrigé et prix par défaut dans l\'unité de l\'ingrédient', async () => {
    render(<SectionPrix />);
    await within(section()).findByText('Riz basmati');
    const noms = within(section()).getAllByRole('listitem').map((li) => li.querySelector('.prix__nom')?.textContent);
    expect(noms).toEqual(['Œuf', 'Riz basmati']);
    expect(ligne('Riz basmati')).toHaveTextContent('≈ 3,20 €/kg');
    expect(ligne('Riz basmati')).toHaveTextContent('par défaut ≈ 2,40 €/kg');
    expect(ligne('Œuf')).toHaveTextContent('≈ 0,40 €/unité');
    expect(ligne('Œuf')).toHaveTextContent('par défaut ≈ 0,35 €/unité');
    expect(within(section()).queryByText('Lait demi-écrémé')).toBeNull();
  });

  it('« Revenir au prix par défaut » rétablit le prix et retire la ligne', async () => {
    const u = userEvent.setup();
    render(<SectionPrix />);
    await within(section()).findByText('Riz basmati');
    await u.click(screen.getByRole('button', { name: 'Revenir au prix par défaut : Riz basmati' }));
    expect(retablir).toHaveBeenCalledWith('riz');
    await vi.waitFor(() => expect(within(section()).queryByText('Riz basmati')).toBeNull());
    expect(within(section()).getByText('Œuf')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Prix par défaut rétabli pour Riz basmati.');
  });

  it('retour en échec : la ligne reste, un message le dit', async () => {
    const u = userEvent.setup();
    retablir.mockRejectedValueOnce(new ErreurApi(500, 'echec_serveur'));
    render(<SectionPrix />);
    await within(section()).findByText('Riz basmati');
    await u.click(screen.getByRole('button', { name: 'Revenir au prix par défaut : Riz basmati' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Le prix n'a pas pu être rétabli. Réessaie dans un instant.");
    expect(within(section()).getByText('Riz basmati')).toBeInTheDocument();
  });

  it('aucun prix corrigé : une phrase dit comment en corriger un', async () => {
    charger.mockResolvedValue({});
    render(<SectionPrix />);
    expect(await within(section()).findByText(/Aucun prix corrigé/)).toHaveTextContent(
      'Aucun prix corrigé. Pour en corriger un, touche un ingrédient dans une recette ou un prix dans ta liste de courses.',
    );
    expect(within(section()).queryByRole('list')).toBeNull();
  });

  it('hors ligne : la liste n\'est pas lue, la section le dit', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<SectionPrix />);
    expect(await within(section()).findByText('Il faut du réseau pour voir et rétablir tes prix corrigés.')).toBeInTheDocument();
    expect(charger).not.toHaveBeenCalled();
  });

  it('lecture en échec : un message et « Réessayer »', async () => {
    const u = userEvent.setup();
    charger.mockRejectedValueOnce(new ErreurApi(500, 'echec_serveur'));
    render(<SectionPrix />);
    expect(await within(section()).findByText('Impossible de lire tes prix corrigés pour le moment.')).toBeInTheDocument();
    await u.click(within(section()).getByRole('button', { name: 'Réessayer' }));
    expect(await within(section()).findByText('Riz basmati')).toBeInTheDocument();
  });

  it('dans Réglages : après « Enregistrer », juste avant « Mes données »', async () => {
    vi.mocked(chargerIngredients).mockResolvedValue([]);
    vi.mocked(estInstallee).mockReturnValue(true);
    const lecture = {
      maybeSingle: vi.fn().mockResolvedValue({
        data: { profil: SAISIE_DEFAUT.profil, preferences: SAISIE_DEFAUT.preferences, reglages: SAISIE_DEFAUT.reglages }, error: null,
      }),
    };
    vi.mocked(supabase.from).mockReturnValue({ select: () => lecture } as never);
    render(<Reglages surPlan={vi.fn()} />);
    const enregistrer = await screen.findByRole('button', { name: 'Enregistrer' });
    const prix = screen.getByRole('heading', { name: 'Prix corrigés' });
    const donnees = screen.getByRole('heading', { name: 'Mes données' });
    const suit = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(suit(enregistrer, prix)).toBe(true);
    expect(suit(prix, donnees)).toBe(true);
    expect(await within(section()).findByText('Riz basmati')).toBeInTheDocument();
  });
});
