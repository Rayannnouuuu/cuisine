import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';
import type { AuthResponse, AuthTokenResponsePassword } from '@supabase/supabase-js';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Connexion } from '../src/ecrans/Connexion.tsx';
import { supabase } from '../src/supabase.ts';

vi.mock('../src/supabase.ts', () => ({
  supabase: { auth: { signInWithPassword: vi.fn(), signUp: vi.fn() } },
}));

const auth = vi.mocked(supabase.auth);
const refus = (e: Error): AuthTokenResponsePassword => ({ data: { user: null, session: null }, error: e } as AuthTokenResponsePassword);

async function remplir() {
  const u = userEvent.setup();
  render(<Connexion />);
  await u.type(screen.getByLabelText('E-mail'), 'moi@exemple.fr');
  await u.type(screen.getByLabelText('Mot de passe'), 'secret-123');
  return u;
}

beforeEach(() => {
  auth.signInWithPassword.mockResolvedValue(refus(new AuthApiError('Invalid login credentials', 400, 'invalid_credentials')));
});

describe('Connexion', () => {
  it('saisie puis « Se connecter » appelle signInWithPassword, et l\'erreur s\'affiche en français', async () => {
    const u = await remplir();
    await u.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'moi@exemple.fr', password: 'secret-123' });
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou mot de passe incorrect.');
  });

  it('adresse pas encore confirmée : le dit en français', async () => {
    auth.signInWithPassword.mockResolvedValue(refus(new AuthApiError('Email not confirmed', 400, 'email_not_confirmed')));
    const u = await remplir();
    await u.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Confirme d\'abord ton adresse');
  });

  it('pas de réseau : le dit en français', async () => {
    auth.signInWithPassword.mockResolvedValue(refus(new AuthRetryableFetchError('Failed to fetch', 0)));
    const u = await remplir();
    await u.click(screen.getByRole('button', { name: 'Se connecter' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Pas de réseau');
  });

  it('« Créer mon compte » inscrit puis invite à confirmer l\'adresse', async () => {
    auth.signUp.mockResolvedValue({ data: { user: null, session: null }, error: null } as AuthResponse);
    const u = await remplir();
    await u.click(screen.getByRole('button', { name: 'Créer mon compte' }));
    expect(auth.signUp).toHaveBeenCalledWith(expect.objectContaining({ email: 'moi@exemple.fr', password: 'secret-123' }));
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent('confirme ton adresse dans l\'e-mail reçu, puis connecte-toi');
  });

  it('adresse déjà inscrite (succès sans identité, anti-énumération) : invite à se connecter', async () => {
    auth.signUp.mockResolvedValue({
      data: { user: { id: 'u1', identities: [] }, session: null }, error: null,
    } as unknown as AuthResponse);
    const u = await remplir();
    await u.click(screen.getByRole('button', { name: 'Créer mon compte' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Un compte existe déjà avec cette adresse');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('second compte refusé par la base : message clair', async () => {
    auth.signUp.mockResolvedValue({
      data: { user: null, session: null }, error: new AuthApiError('Database error saving new user', 500, 'unexpected_failure'),
    } as AuthResponse);
    const u = await remplir();
    await u.click(screen.getByRole('button', { name: 'Créer mon compte' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('un seul compte');
  });

  it('pendant l\'appel, les boutons sont désactivés : un double tapotement n\'envoie qu\'une demande', async () => {
    let terminer: (r: AuthTokenResponsePassword) => void = () => {};
    auth.signInWithPassword.mockReturnValue(new Promise((r) => { terminer = r; }));
    const u = await remplir();
    const bouton = screen.getByRole('button', { name: 'Se connecter' });
    await u.click(bouton);
    await u.click(bouton);
    expect(bouton).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Créer mon compte' })).toBeDisabled();
    expect(auth.signInWithPassword).toHaveBeenCalledTimes(1);
    terminer(refus(new AuthApiError('Invalid login credentials', 400, 'invalid_credentials')));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(bouton).toBeEnabled();
  });
});
