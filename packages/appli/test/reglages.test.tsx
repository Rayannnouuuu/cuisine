import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appelerCuisine } from '../src/api.ts';
import type { ReponsePlan } from '../src/api.ts';
import { Reglages } from '../src/ecrans/Reglages.tsx';
import { chargerIngredients } from '../src/ingredients.ts';
import { estInstallee } from '../src/notifications.ts';
import { SAISIE_DEFAUT } from '../src/reglages.ts';
import { supabase } from '../src/supabase.ts';

vi.mock('../src/supabase.ts', () => ({ supabase: { auth: { signOut: vi.fn() }, from: vi.fn(), rpc: vi.fn() } }));
vi.mock('../src/api.ts', async (original) => ({ ...(await original<typeof import('../src/api.ts')>()), appelerCuisine: vi.fn() }));
vi.mock('../src/ingredients.ts', () => ({ chargerIngredients: vi.fn() }));
vi.mock('../src/notifications.ts', () => ({ activerNotifications: vi.fn(), estInstallee: vi.fn() }));

const PLAN: ReponsePlan = { jours: [], avertissements: [], achatsEnPlus: [] };

beforeEach(() => {
  vi.mocked(chargerIngredients).mockResolvedValue([]);
  vi.mocked(estInstallee).mockReturnValue(true);
  const enregistre = { ...SAISIE_DEFAUT.profil, age: 41, cibleManuelleKcal: 2500 };
  const lecture = {
    maybeSingle: vi.fn().mockResolvedValue({
      data: { profil: enregistre, preferences: SAISIE_DEFAUT.preferences, reglages: SAISIE_DEFAUT.reglages }, error: null,
    }),
  };
  vi.mocked(supabase.from).mockReturnValue({ select: () => lecture } as never);
  vi.mocked(appelerCuisine).mockResolvedValue(PLAN);
  vi.mocked(supabase.auth.signOut).mockResolvedValue({ error: null });
});

describe('Réglages', () => {
  it("préremplit depuis la table profil, enregistre par l'action reglages et rend le plan", async () => {
    const u = userEvent.setup();
    const surPlan = vi.fn();
    render(<Reglages surPlan={surPlan} />);
    const age = await screen.findByLabelText('Âge');
    expect(age).toHaveValue('41');
    expect(screen.getByLabelText(/Ta propre cible/)).toHaveValue('2500');
    await u.clear(age);
    await u.type(age, '42');
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(appelerCuisine).toHaveBeenCalledWith(expect.objectContaining({
      action: 'reglages', profil: expect.objectContaining({ age: 42, cibleManuelleKcal: 2500 }),
    }));
    await vi.waitFor(() => expect(surPlan).toHaveBeenCalledWith(PLAN));
    expect(await screen.findByRole('status')).toHaveTextContent('Réglages enregistrés');
  });

  it('vider la cible personnelle l\'omet de la saisie (le serveur remplace le profil en entier)', async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    await u.clear(await screen.findByLabelText(/Ta propre cible/));
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const envoi = vi.mocked(appelerCuisine).mock.calls[0]?.[0] as { profil: object };
    expect(envoi.profil).not.toHaveProperty('cibleManuelleKcal');
  });

  it("Entrée dans la recherche d'aliments ou dans un champ n'envoie rien", async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    const champs = await screen.findAllByLabelText('Chercher un aliment');
    await u.type(champs[0] as HTMLElement, 'riz{Enter}');
    await u.type(screen.getByLabelText('Âge'), '{Enter}');
    expect(appelerCuisine).not.toHaveBeenCalled();
  });

  it("« Se déconnecter » retire la session de l'appareil", async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    await u.click(await screen.findByRole('button', { name: 'Se déconnecter' }));
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
});
