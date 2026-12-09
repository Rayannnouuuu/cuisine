import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ingredient } from '@cuisine/core';
import { ErreurApi } from '../src/api.ts';
import { FeuillePrix } from '../src/composants/FeuillePrix.tsx';
import { enregistrerPrix, retablirPrix } from '../src/prix.ts';

vi.mock('../src/supabase.ts', () => ({ supabase: { from: vi.fn() } }));
vi.mock('../src/prix.ts', async (original) => ({
  ...(await original<typeof import('../src/prix.ts')>()),
  chargerPrixUtilisateur: vi.fn(), enregistrerPrix: vi.fn(), retablirPrix: vi.fn(),
}));

const enregistrer = vi.mocked(enregistrerPrix);
const retablir = vi.mocked(retablirPrix);

const RIZ: Ingredient = {
  id: 'riz', nom: 'Riz basmati', ciqualCode: '0', prix: 2.4, unitePrix: 'kg', rayon: 'epicerie', placard: false, familles: [],
  pour100g: { kcal: 350, proteines: 8, glucides: 77, lipides: 1, sucres: 0, fibres: 1 },
};
const OEUF: Ingredient = { ...RIZ, id: 'oeuf', nom: 'Œuf', prix: 0.35, unitePrix: 'unite', poidsUnitaireG: 60 };

beforeEach(() => {
  enregistrer.mockReset().mockResolvedValue(undefined);
  retablir.mockReset().mockResolvedValue(undefined);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const feuille = () => screen.getByRole('dialog', { name: 'Je le paie plutôt…' });
const champ = () => screen.getByLabelText('Prix en €/kg');

describe('FeuillePrix', () => {
  it('titre, ingrédient, prix actuel dans son unité, prix par défaut rappelé, portée de la correction', () => {
    render(<FeuillePrix ingredient={RIZ} prixActuel={2.4} surFini={vi.fn()} />);
    const f = feuille();
    expect(within(f).getByText('Riz basmati')).toBeInTheDocument();
    expect(champ()).toHaveValue('2,40');
    expect(champ()).toHaveAttribute('inputmode', 'decimal');
    expect(f).toHaveTextContent('Prix par défaut : ≈ 2,40 €/kg');
    expect(within(f).getByText('Vaut pour tes listes de courses et tes prochains repas.')).toBeInTheDocument();
    // Prix non corrigé : rien à rétablir.
    expect(within(f).queryByRole('button', { name: 'Revenir au prix par défaut' })).toBeNull();
  });

  it('unité de l\'ingrédient : € par unité pour un œuf', () => {
    render(<FeuillePrix ingredient={OEUF} prixActuel={0.35} surFini={vi.fn()} />);
    expect(screen.getByLabelText('Prix en €/unité')).toHaveValue('0,35');
    expect(feuille()).toHaveTextContent('Prix par défaut : ≈ 0,35 €/unité');
  });

  it.each(['0', 'abc', '1000', ''])('saisie invalide (%j) : un message, aucun envoi', async (saisie) => {
    const u = userEvent.setup();
    const surFini = vi.fn();
    render(<FeuillePrix ingredient={RIZ} prixActuel={2.4} surFini={surFini} />);
    await u.clear(champ());
    if (saisie) await u.type(champ(), saisie);
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Entre un prix entre 0,01 € et 999,99 €.');
    expect(champ()).toHaveAttribute('aria-invalid', 'true');
    expect(enregistrer).not.toHaveBeenCalled();
    expect(surFini).not.toHaveBeenCalled();
  });

  it('saisie valide à la française : enregistrerPrix, puis surFini(true)', async () => {
    const u = userEvent.setup();
    const surFini = vi.fn();
    render(<FeuillePrix ingredient={RIZ} prixActuel={2.4} surFini={surFini} />);
    await u.clear(champ());
    await u.type(champ(), '3,5');
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(enregistrer).toHaveBeenCalledWith('riz', 3.5);
    await vi.waitFor(() => expect(surFini).toHaveBeenCalledWith(true));
  });

  it('Entrée dans le champ enregistre aussi', async () => {
    const u = userEvent.setup();
    const surFini = vi.fn();
    render(<FeuillePrix ingredient={RIZ} prixActuel={2.4} surFini={surFini} />);
    await u.clear(champ());
    await u.type(champ(), '2.75{Enter}');
    expect(enregistrer).toHaveBeenCalledWith('riz', 2.75);
    await vi.waitFor(() => expect(surFini).toHaveBeenCalledWith(true));
  });

  it('un double tapotement n\'envoie qu\'une fois', async () => {
    enregistrer.mockReturnValue(new Promise(() => undefined));
    render(<FeuillePrix ingredient={RIZ} prixActuel={2.4} surFini={vi.fn()} />);
    const bouton = screen.getByRole('button', { name: 'Enregistrer' });
    act(() => { bouton.click(); bouton.click(); });
    expect(enregistrer).toHaveBeenCalledTimes(1);
    expect(bouton).toBeDisabled();
  });

  it('prix corrigé : « Revenir au prix par défaut » appelle retablirPrix, puis surFini(true)', async () => {
    const u = userEvent.setup();
    const surFini = vi.fn();
    render(<FeuillePrix ingredient={RIZ} prixActuel={3.2} surFini={surFini} />);
    expect(champ()).toHaveValue('3,20');
    await u.click(screen.getByRole('button', { name: 'Revenir au prix par défaut' }));
    expect(retablir).toHaveBeenCalledWith('riz');
    expect(enregistrer).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(surFini).toHaveBeenCalledWith(true));
  });

  it('échec du serveur : un message, rien n\'est fermé, on peut réessayer', async () => {
    const u = userEvent.setup();
    const surFini = vi.fn();
    enregistrer.mockRejectedValueOnce(new ErreurApi(500, 'echec_serveur'));
    render(<FeuillePrix ingredient={RIZ} prixActuel={2.4} surFini={surFini} />);
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Le prix n'a pas pu être enregistré. Réessaie dans un instant.");
    expect(surFini).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
  });

  it('réseau perdu pendant l\'envoi : un message qui le dit', async () => {
    const u = userEvent.setup();
    enregistrer.mockRejectedValueOnce(new ErreurApi(0, 'hors_ligne'));
    render(<FeuillePrix ingredient={RIZ} prixActuel={2.4} surFini={vi.fn()} />);
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Pas de réseau : réessaie dès que la connexion revient.');
  });

  it('hors ligne : boutons désactivés et « Il faut du réseau pour ça. »', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<FeuillePrix ingredient={RIZ} prixActuel={3.2} surFini={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Revenir au prix par défaut' })).toBeDisabled();
    expect(feuille()).toHaveTextContent('Il faut du réseau pour ça.');
  });

  it('« Annuler » et Échap ferment sans rien changer : surFini(false)', async () => {
    const u = userEvent.setup();
    const surFini = vi.fn();
    render(<FeuillePrix ingredient={RIZ} prixActuel={2.4} surFini={surFini} />);
    await u.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(surFini).toHaveBeenLastCalledWith(false);
    await u.keyboard('{Escape}');
    expect(surFini).toHaveBeenCalledTimes(2);
    expect(enregistrer).not.toHaveBeenCalled();
  });

  it('le champ a le focus à l\'ouverture et un texte d\'au moins 16 px (classe champ__saisie)', () => {
    render(<FeuillePrix ingredient={RIZ} prixActuel={2.4} surFini={vi.fn()} />);
    expect(champ()).toHaveFocus();
    expect(champ()).toHaveClass('champ__saisie');
  });
});

describe('prix.css : charte Potager', () => {
  const css = readFileSync(resolve(__dirname, '../src/styles/prix.css'), 'utf8');

  it('sans ombre, filet, dégradé, couleur en dur, largeur fixe ni défilement horizontal', () => {
    expect(css).not.toMatch(/box-shadow|text-shadow|drop-shadow|border-bottom|border-top|linear-gradient|overflow-x|white-space:\s*nowrap/);
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
    expect(css).not.toMatch(/(?<!min-|max-)width:\s*\d+px/);
    expect(css).not.toMatch(/font-size:\s*\d+px/);
  });

  it('les ingrédients touchables font au moins 44 px', () => {
    expect(css).toMatch(/\.prix__ingredient\s*\{[^}]*min-height:\s*var\(--cible\)/);
  });

  it('pas de style en ligne dans la feuille', () => {
    const { container } = render(<FeuillePrix ingredient={RIZ} prixActuel={3.2} surFini={vi.fn()} />);
    expect(container.querySelector('[style]')).toBeNull();
  });
});
