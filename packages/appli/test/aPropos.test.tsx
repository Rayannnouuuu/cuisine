import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APropos } from '../src/ecrans/APropos.tsx';
import { Reglages } from '../src/ecrans/Reglages.tsx';
import { chargerIngredients } from '../src/ingredients.ts';
import { estInstallee } from '../src/notifications.ts';
import { SAISIE_DEFAUT } from '../src/reglages.ts';
import { supabase } from '../src/supabase.ts';

vi.mock('../src/supabase.ts', () => ({ supabase: { auth: { signOut: vi.fn() }, from: vi.fn(), rpc: vi.fn() } }));
vi.mock('../src/ingredients.ts', () => ({ chargerIngredients: vi.fn() }));
vi.mock('../src/notifications.ts', () => ({ activerNotifications: vi.fn(), estInstallee: vi.fn() }));

const VERSION = (JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')) as { version: string }).version;

describe('À propos', () => {
  it('cite la source Ciqual et sa licence', () => {
    render(<APropos surRetour={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 1, name: 'À propos' })).toBeInTheDocument();
    expect(screen.getByText(/Anses\. Table de composition nutritionnelle des aliments Ciqual 2025/)).toBeInTheDocument();
    expect(screen.getByText(/Licence Ouverte.*Etalab/)).toBeInTheDocument();
    expect(screen.getByText(/supermarché français, fin 2026/)).toBeInTheDocument();
  });

  it('explique comment sont calculés les chiffres', () => {
    render(<APropos surRetour={vi.fn()} />);
    const section = screen.getByRole('region', { name: 'Comment sont calculés les chiffres ?' });
    for (const notion of [/Mifflin-St Jeor/, /25 %.*35 %.*10 %.*30 %/, /45 %/, /paquets entiers/, /prorata/, /÷ 7 × 0,75/, /satiété/, /≈/]) {
      expect(section, String(notion)).toHaveTextContent(notion);
    }
  });

  it('affiche l\'avertissement médical et la version de l\'appli', () => {
    render(<APropos surRetour={vi.fn()} />);
    expect(screen.getByText(/n'est pas un dispositif médical/)).toBeInTheDocument();
    expect(screen.getByText(/consulte un professionnel de santé/)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`Version ${VERSION.replace(/\./g, '\\.')}`))).toBeInTheDocument();
  });

  it('« Retour » ramène aux réglages', async () => {
    const u = userEvent.setup();
    const surRetour = vi.fn();
    render(<APropos surRetour={surRetour} />);
    await u.click(screen.getByRole('button', { name: 'Retour' }));
    expect(surRetour).toHaveBeenCalledTimes(1);
  });
});

describe('Réglages : Mes données et À propos, en bas de page', () => {
  beforeEach(() => {
    vi.mocked(chargerIngredients).mockResolvedValue([]);
    vi.mocked(estInstallee).mockReturnValue(true);
    const lecture = {
      maybeSingle: vi.fn().mockResolvedValue({
        data: { profil: SAISIE_DEFAUT.profil, preferences: SAISIE_DEFAUT.preferences, reglages: SAISIE_DEFAUT.reglages }, error: null,
      }),
    };
    vi.mocked(supabase.from).mockReturnValue({ select: () => lecture } as never);
  });

  it('après les réglages et « Enregistrer », avant « Se déconnecter »', async () => {
    render(<Reglages surPlan={vi.fn()} />);
    const enregistrer = await screen.findByRole('button', { name: 'Enregistrer' });
    const donnees = screen.getByRole('heading', { name: 'Mes données' });
    const aPropos = screen.getByRole('button', { name: 'À propos' });
    const deconnexion = screen.getByRole('button', { name: 'Se déconnecter' });
    const suit = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(suit(enregistrer, donnees)).toBe(true);
    expect(suit(donnees, aPropos)).toBe(true);
    expect(suit(aPropos, deconnexion)).toBe(true);
  });

  it('« À propos » ouvre la page ; « Retour » revient aux réglages, saisies gardées, focus sur « À propos »', async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    const age = await screen.findByLabelText('Âge');
    await u.clear(age);
    await u.type(age, '52');
    await u.click(screen.getByRole('button', { name: 'À propos' }));
    expect(screen.getByRole('heading', { level: 1, name: 'À propos' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Réglages' })).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Retour' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Réglages' })).toBeInTheDocument();
    expect(screen.getByLabelText('Âge')).toHaveValue('52');
    expect(screen.getByRole('button', { name: 'À propos' })).toHaveFocus();
  });

  it('profil illisible : Mes données reste accessible', async () => {
    const lecture = { maybeSingle: vi.fn().mockResolvedValue({ data: null, error: { message: 'réseau' } }) };
    vi.mocked(supabase.from).mockReturnValue({ select: () => lecture } as never);
    render(<Reglages surPlan={vi.fn()} />);
    await screen.findByText('Impossible de lire tes réglages pour le moment.');
    expect(screen.getByRole('button', { name: 'Tout supprimer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'À propos' })).toBeInTheDocument();
  });
});
