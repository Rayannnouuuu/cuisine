import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ErreurApi } from '../src/api.ts';
import { SectionDonnees } from '../src/composants/SectionDonnees.tsx';
import { exporterDonnees, partagerExport, supprimerToutesMesDonnees } from '../src/donnees.ts';

vi.mock('../src/supabase.ts', () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), auth: { signOut: vi.fn() } } }));
vi.mock('../src/donnees.ts', () => ({ exporterDonnees: vi.fn(), partagerExport: vi.fn(), supprimerToutesMesDonnees: vi.fn() }));

const BLOB = new Blob(['{}'], { type: 'application/json' });

beforeEach(() => {
  vi.mocked(exporterDonnees).mockResolvedValue(BLOB);
  vi.mocked(partagerExport).mockResolvedValue('partage');
  vi.mocked(supprimerToutesMesDonnees).mockResolvedValue(undefined);
});

async function jusquALaSaisie() {
  const u = userEvent.setup();
  render(<SectionDonnees />);
  await u.click(screen.getByRole('button', { name: 'Tout supprimer' }));
  await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Continuer' }));
  return u;
}

describe('Mes données', () => {
  it('« Exporter mes données » : export puis feuille de partage, fichier daté du jour', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 9, 20, 15));
    try {
      const u = userEvent.setup();
      render(<SectionDonnees />);
      expect(screen.getByRole('heading', { name: 'Mes données' })).toBeInTheDocument();
      await u.click(screen.getByRole('button', { name: 'Exporter mes données' }));
      expect(exporterDonnees).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => expect(partagerExport).toHaveBeenCalledWith(BLOB, '2026-12-09'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('export téléchargé : le nom du fichier est annoncé', async () => {
    vi.mocked(partagerExport).mockResolvedValue('telechargement');
    const u = userEvent.setup();
    render(<SectionDonnees />);
    await u.click(screen.getByRole('button', { name: 'Exporter mes données' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/cuisine-donnees-\d{4}-\d{2}-\d{2}\.json/);
  });

  it('export en échec : message clair, le bouton redevient utilisable', async () => {
    vi.mocked(exporterDonnees).mockRejectedValue(new ErreurApi(500, 'echec_serveur'));
    const u = userEvent.setup();
    render(<SectionDonnees />);
    const bouton = screen.getByRole('button', { name: 'Exporter mes données' });
    await u.click(bouton);
    expect(await screen.findByRole('alert')).toHaveTextContent("L'export n'a pas abouti");
    expect(bouton).toBeEnabled();
    expect(partagerExport).not.toHaveBeenCalled();
  });

  it('pendant l\'export, un second tapotement n\'envoie rien de plus', async () => {
    let finir: (b: Blob) => void = () => {};
    vi.mocked(exporterDonnees).mockReturnValue(new Promise((ok) => { finir = ok; }));
    const u = userEvent.setup();
    render(<SectionDonnees />);
    const bouton = screen.getByRole('button', { name: 'Exporter mes données' });
    await u.click(bouton);
    await u.click(bouton);
    expect(bouton).toBeDisabled();
    expect(exporterDonnees).toHaveBeenCalledTimes(1);
    await act(async () => { finir(BLOB); });
    expect(bouton).toBeEnabled();
  });

  it('« Tout supprimer » ouvre un premier écran, « Annuler » le ferme sans rien supprimer', async () => {
    const u = userEvent.setup();
    render(<SectionDonnees />);
    await u.click(screen.getByRole('button', { name: 'Tout supprimer' }));
    const feuille = screen.getByRole('dialog', { name: 'Tout supprimer ?' });
    expect(feuille).toHaveTextContent(/exporte d'abord tes données/);
    await u.click(within(feuille).getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(supprimerToutesMesDonnees).not.toHaveBeenCalled();
  });

  it('second écran : le compte est supprimé, le bouton reste désactivé tant que le champ ne vaut pas exactement SUPPRIMER', async () => {
    const u = await jusquALaSaisie();
    const feuille = screen.getByRole('dialog');
    expect(feuille).toHaveTextContent(
      'Ton compte sera supprimé. Si les inscriptions sont fermées, il faudra les rouvrir dans Supabase pour en recréer un.',
    );
    const champ = within(feuille).getByLabelText(/tape SUPPRIMER/);
    const bouton = within(feuille).getByRole('button', { name: 'Supprimer définitivement' });
    expect(champ).toHaveFocus();
    expect(bouton).toBeDisabled();
    for (const essai of ['supprimer', 'SUPPRIME', 'SUPPRIMER ', ' SUPPRIMER', 'Supprimer']) {
      await u.clear(champ);
      await u.type(champ, essai);
      expect(bouton, essai).toBeDisabled();
    }
    await u.clear(champ);
    await u.type(champ, 'SUPPRIMER');
    expect(bouton).toBeEnabled();
    await u.click(bouton);
    expect(supprimerToutesMesDonnees).toHaveBeenCalledTimes(1);
  });

  it('suppression hors ligne : message clair, la feuille reste ouverte', async () => {
    vi.mocked(supprimerToutesMesDonnees).mockRejectedValue(new ErreurApi(0, 'hors_ligne'));
    const u = await jusquALaSaisie();
    await u.type(screen.getByLabelText(/tape SUPPRIMER/), 'SUPPRIMER');
    await u.click(screen.getByRole('button', { name: 'Supprimer définitivement' }));
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('Pas de réseau : rien n\'a été supprimé');
    expect(screen.getByRole('button', { name: 'Supprimer définitivement' })).toBeEnabled();
  });

  it('suppression en échec : message clair', async () => {
    vi.mocked(supprimerToutesMesDonnees).mockRejectedValue(new ErreurApi(500, 'echec_serveur'));
    const u = await jusquALaSaisie();
    await u.type(screen.getByLabelText(/tape SUPPRIMER/), 'SUPPRIMER');
    await u.click(screen.getByRole('button', { name: 'Supprimer définitivement' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("La suppression n'a pas abouti");
  });

  it('pendant la suppression, tout est désactivé et un second tapotement n\'envoie rien', async () => {
    vi.mocked(supprimerToutesMesDonnees).mockReturnValue(new Promise(() => undefined));
    const u = await jusquALaSaisie();
    await u.type(screen.getByLabelText(/tape SUPPRIMER/), 'SUPPRIMER');
    const bouton = screen.getByRole('button', { name: 'Supprimer définitivement' });
    await u.click(bouton);
    await u.click(bouton);
    expect(bouton).toBeDisabled();
    expect(supprimerToutesMesDonnees).toHaveBeenCalledTimes(1);
  });

  it('hors ligne : export et suppression désactivés, avec l\'explication', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(<SectionDonnees />);
    expect(screen.getByRole('button', { name: 'Exporter mes données' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tout supprimer' })).toBeDisabled();
    expect(screen.getByText('Il faut du réseau pour ça.')).toBeInTheDocument();
  });
});
