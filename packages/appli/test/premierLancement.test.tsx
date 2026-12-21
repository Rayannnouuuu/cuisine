import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appelerCuisine, ErreurApi } from '../src/api.ts';
import type { ReponsePlan } from '../src/api.ts';
import { PremierLancement } from '../src/ecrans/PremierLancement.tsx';
import { chargerIngredients } from '../src/ingredients.ts';
import { activerNotifications, estInstallee } from '../src/notifications.ts';

vi.mock('../src/supabase.ts', () => ({ supabase: { auth: { signOut: vi.fn() }, from: vi.fn(), rpc: vi.fn() } }));
vi.mock('../src/api.ts', async (original) => ({ ...(await original<typeof import('../src/api.ts')>()), appelerCuisine: vi.fn() }));
vi.mock('../src/ingredients.ts', () => ({ chargerIngredients: vi.fn() }));
vi.mock('../src/notifications.ts', () => ({ activerNotifications: vi.fn(), estInstallee: vi.fn() }));

const appeler = vi.mocked(appelerCuisine);
const PLAN: ReponsePlan = { jours: [], avertissements: [], achatsEnPlus: [] };

beforeEach(() => {
  appeler.mockResolvedValue(PLAN);
  vi.mocked(chargerIngredients).mockResolvedValue([{ id: 'riz', nom: 'Riz' }, { id: 'poulet', nom: 'Poulet' }]);
  vi.mocked(estInstallee).mockReturnValue(false);
  vi.mocked(activerNotifications).mockResolvedValue('active');
});

const bouton = (nom: string | RegExp) => screen.getByRole('button', { name: nom });

/** Avertissement accepté, puis « Continuer » jusqu'à l'étape qui porte le bouton final. */
async function jusquAuBout(u: ReturnType<typeof userEvent.setup>) {
  if (screen.queryByRole('button', { name: "J'ai compris" })) await u.click(bouton("J'ai compris"));
  for (let i = 0; i < 10 && !screen.queryByRole('button', { name: "C'est parti" }); i++) await u.click(bouton('Continuer'));
}

describe('PremierLancement', () => {
  it("commence par l'avertissement médical, avant toute saisie", () => {
    render(<PremierLancement surTermine={vi.fn()} />);
    expect(screen.getByText(/n'est pas un dispositif médical/)).toBeInTheDocument();
    expect(screen.getByText(/pathologie, de grossesse ou de trouble du comportement alimentaire/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Âge')).not.toBeInTheDocument();
  });

  it('affiche le besoin calculé du profil par défaut et le met à jour avec l\'objectif', async () => {
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await u.click(bouton("J'ai compris"));
    expect(screen.getByText(/≈ 2 760 kcal/)).toBeInTheDocument();
    await u.selectOptions(screen.getByLabelText('Objectif'), 'perte');
    expect(screen.getByText(/≈ 2 350 kcal/)).toBeInTheDocument();
  });

  it('les valeurs par défaut sont envoyées telles quelles, budget de 70 € par semaine', async () => {
    const u = userEvent.setup();
    const fini = vi.fn();
    render(<PremierLancement surTermine={fini} />);
    await u.click(bouton("J'ai compris"));
    await u.click(bouton('Continuer')); // profil
    expect(screen.getByRole('heading', { level: 1, name: 'Ton budget' })).toBeInTheDocument();
    expect(screen.getByLabelText('Budget courses par semaine (€)')).toHaveValue('70');
    expect(screen.queryByLabelText(/par repas/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Budget du jour/)).not.toBeInTheDocument();
    await jusquAuBout(u);
    await u.click(bouton("C'est parti"));

    expect(appeler).toHaveBeenCalledTimes(1);
    const envoi = appeler.mock.calls[0]?.[0];
    expect(envoi).toMatchObject({
      action: 'reglages',
      profil: {
        sexe: 'homme', age: 30, tailleCm: 180, poidsKg: 80, activite: 'moderee', objectif: 'maintien',
        budgetSemaineEur: 70,
        budgets: { petit_dejeuner: 5, dejeuner: 5, collation: 5, diner: 5 }, // exigés par le serveur, inutilisés avec le budget de la semaine
        repartition: { petit_dejeuner: 25, dejeuner: 35, collation: 10, diner: 30 },
      },
      preferences: {
        regime: 'aucun', famillesExclues: [], ingredientsExclus: [], ingredientsAimes: [], cuisinesPreferees: [],
        tempsMaxMin: {
          semaine: { petit_dejeuner: 10, dejeuner: 20, collation: 5, diner: 30 },
          weekend: { petit_dejeuner: 20, dejeuner: 45, collation: 5, diner: 45 },
        },
        materiel: ['four', 'micro_ondes', 'airfryer', 'mixeur', 'plaques', 'cuiseur_riz'],
        joursDejeunerEmporte: [1, 2, 3, 4, 5],
        restes: { actif: true, portionsParCuisson: 2, conservationMaxJours: 3 },
        varieteJours: 7, varieteJoursFavori: 4,
      },
      reglages: {
        fuseau: 'Europe/Paris', horizonJours: 4, heureNotification: '07:30', notificationsActives: true,
        heuresRepas: { petit_dejeuner: '07:30', dejeuner: '12:30', collation: '16:30', diner: '19:30' },
      },
    });
    expect((envoi as { profil: object }).profil).not.toHaveProperty('cibleManuelleKcal');
    await vi.waitFor(() => expect(fini).toHaveBeenCalledWith(PLAN));
  });

  it('« Passer » sur les goûts envoie des listes vides, même après une saisie', async () => {
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await u.click(bouton("J'ai compris"));
    await u.click(bouton('Continuer')); // profil
    await u.click(bouton('Continuer')); // budgets
    await u.click(screen.getByRole('checkbox', { name: 'Poisson' }));
    await u.click(bouton('Passer'));
    await jusquAuBout(u);
    await u.click(bouton("C'est parti"));
    expect(appeler.mock.calls[0]?.[0]).toMatchObject({
      preferences: { regime: 'aucun', famillesExclues: [], ingredientsExclus: [], ingredientsAimes: [], cuisinesPreferees: [] },
    });
  });

  it('un 400 reglages_invalides affiche le message sous le champ âge', async () => {
    appeler.mockRejectedValue(new ErreurApi(400, 'reglages_invalides', ['profil : age invalide']));
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await jusquAuBout(u);
    await u.click(bouton("C'est parti"));
    const champ = await screen.findByLabelText('Âge');
    const alerte = screen.getByRole('alert');
    expect(alerte).toHaveTextContent('entre 14 et 100 ans');
    expect(champ.getAttribute('aria-describedby')).toBe(alerte.id);
  });

  it("efface l'erreur d'un champ dès qu'on le modifie", async () => {
    appeler.mockRejectedValue(new ErreurApi(400, 'reglages_invalides', ['profil : age invalide']));
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await jusquAuBout(u);
    await u.click(bouton("C'est parti"));
    const champ = await screen.findByLabelText('Âge');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await u.type(champ, '1');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it("Entrée dans la recherche d'aliments n'envoie rien", async () => {
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await u.click(bouton("J'ai compris"));
    await u.click(bouton('Continuer'));
    await u.click(bouton('Continuer'));
    await u.type(screen.getAllByLabelText('Chercher un aliment')[0] as HTMLElement, 'riz{Enter}');
    expect(appeler).not.toHaveBeenCalled();
  });

  it("à chaque changement d'étape, le focus va au titre", async () => {
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await u.click(bouton("J'ai compris"));
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    await u.click(bouton('Continuer'));
    expect(screen.getByRole('heading', { level: 1, name: 'Ton budget' })).toHaveFocus();
  });

  it('budget de la semaine : 9 € et 1 001 € gardent sur l\'étape avec le message sous le champ ; 60 € est envoyé', async () => {
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await u.click(bouton("J'ai compris"));
    await u.click(bouton('Continuer')); // profil
    const budget = screen.getByLabelText('Budget courses par semaine (€)');
    expect(budget).toHaveAttribute('inputMode', 'decimal');
    for (const v of ['9', '1001']) {
      await u.clear(budget);
      await u.type(budget, v);
      await u.click(bouton('Continuer'));
      expect(screen.getByRole('heading', { level: 1, name: 'Ton budget' })).toBeInTheDocument();
      const alerte = screen.getByRole('alert');
      expect(alerte).toHaveTextContent(/entre 10 et 1\s000\s€/);
      expect(budget.getAttribute('aria-describedby')).toBe(alerte.id);
    }
    await u.clear(budget);
    await u.type(budget, '60');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await u.click(bouton('Continuer'));
    expect(screen.getByRole('heading', { level: 1, name: 'Tes goûts' })).toBeInTheDocument();
    await jusquAuBout(u);
    await u.click(bouton("C'est parti"));
    expect(appeler.mock.calls[0]?.[0]).toMatchObject({ profil: { budgetSemaineEur: 60 } });
  });

  it('un refus du serveur sur le budget de la semaine ramène à cette étape', async () => {
    appeler.mockRejectedValue(new ErreurApi(400, 'reglages_invalides', ['budgetSemaineEur doit être entre 10 et 1000']));
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await jusquAuBout(u);
    await u.click(bouton("C'est parti"));
    expect(await screen.findByRole('heading', { level: 1, name: 'Ton budget' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/Le budget courses par semaine/);
  });

  it("un refus sur un réglage absent du premier lancement (répartition) donne un message général, sans changer d'étape", async () => {
    appeler.mockRejectedValue(new ErreurApi(400, 'reglages_invalides', ['répartition : la somme des parts vaut 95, attendu 100']));
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await jusquAuBout(u);
    await u.click(bouton("C'est parti"));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Une valeur n'est pas valide/);
    expect(screen.getByRole('heading', { level: 1, name: "Sur l'écran d'accueil" })).toBeInTheDocument();
  });

  it("une raison sans correspondance s'affiche en liste, en tête", async () => {
    appeler.mockRejectedValue(new ErreurApi(400, 'reglages_invalides', ["quelque chose d'inattendu"]));
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await jusquAuBout(u);
    await u.click(bouton("C'est parti"));
    const liste = await screen.findByRole('alert');
    expect(within(liste).getByText(/Une valeur n'est pas valide/)).toBeInTheDocument();
    expect(liste).not.toHaveTextContent('inattendu');
  });

  it('un seul envoi même après un double tapotement', async () => {
    appeler.mockReturnValue(new Promise(() => undefined));
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await jusquAuBout(u);
    await u.dblClick(bouton("C'est parti"));
    expect(appeler).toHaveBeenCalledTimes(1);
  });

  it("l'étape d'installation explique l'ajout à l'écran d'accueil quand l'appli n'est pas installée", async () => {
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await jusquAuBout(u);
    expect(screen.getByText("Sur l'écran d'accueil", { selector: 'strong' })).toBeInTheDocument();
    expect(bouton('Activer les notifications')).toBeDisabled();
  });

  it('installée : « Activer les notifications » appelle activerNotifications et annonce le résultat', async () => {
    vi.mocked(estInstallee).mockReturnValue(true);
    const u = userEvent.setup();
    render(<PremierLancement surTermine={vi.fn()} />);
    await jusquAuBout(u);
    await u.click(bouton('Activer les notifications'));
    expect(activerNotifications).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('status')).toHaveTextContent('Notifications activées');
  });

  describe('étape « Ton objectif »', () => {
    /** Avertissement accepté, puis profil réglé sur « perdre du poids » (80 kg) ; l'étape suivante est l'objectif. */
    async function enPerte(u: ReturnType<typeof userEvent.setup>) {
      render(<PremierLancement surTermine={vi.fn()} />);
      await u.click(bouton("J'ai compris"));
      await u.selectOptions(screen.getByLabelText('Objectif'), 'perte');
      const poids = screen.getByLabelText('Poids (kg)');
      await u.clear(poids);
      await u.type(poids, '60');
      await u.click(bouton('Continuer'));
    }

    it('avec « perdre du poids » : l\'étape suit le profil, rythmes calculés sur le profil saisi, « Plus tard »', async () => {
      const u = userEvent.setup();
      await enPerte(u);
      expect(screen.getByRole('heading', { level: 1, name: 'Ton objectif' })).toBeInTheDocument();
      expect(screen.getAllByRole('radio')).toHaveLength(3);
      expect(screen.getByRole('radio', { name: /0,5 kg par semaine/ })).toBeChecked();
      expect(screen.getByRole('radio', { name: /0,75 kg par semaine/ })).toBeDisabled(); // 0,75 > 1 % de 60 kg
      await u.click(bouton('Plus tard'));
      expect(screen.getByRole('heading', { level: 1, name: 'Ton budget' })).toBeInTheDocument();
    });

    it('« C\'est parti » envoie reglages puis objectif', async () => {
      const u = userEvent.setup();
      const objectifPlan: ReponsePlan = { ...PLAN, avertissements: ['x'] };
      appeler.mockResolvedValueOnce(PLAN).mockResolvedValueOnce(objectifPlan);
      const fini = vi.fn();
      render(<PremierLancement surTermine={fini} />);
      await u.click(bouton("J'ai compris"));
      await u.selectOptions(screen.getByLabelText('Objectif'), 'perte');
      await u.click(bouton('Continuer'));
      await u.type(screen.getByLabelText(/Poids visé/), '72,5');
      await jusquAuBout(u);
      await u.click(bouton("C'est parti"));
      expect(appeler.mock.calls.map(([a]) => a.action)).toEqual(['reglages', 'objectif']);
      expect(appeler.mock.calls[1]?.[0]).toEqual({ action: 'objectif', poidsViseKg: 72.5, rythmeKgSemaine: 0.5 });
      await vi.waitFor(() => expect(fini).toHaveBeenCalledWith(objectifPlan));
    });

    it('si objectif échoue, le plan des réglages s\'affiche quand même', async () => {
      const u = userEvent.setup();
      appeler.mockResolvedValueOnce(PLAN).mockRejectedValueOnce(new ErreurApi(400, 'requete_invalide'));
      const fini = vi.fn();
      render(<PremierLancement surTermine={fini} />);
      await u.click(bouton("J'ai compris"));
      await u.selectOptions(screen.getByLabelText('Objectif'), 'perte');
      await u.click(bouton('Continuer'));
      await u.type(screen.getByLabelText(/Poids visé/), '72,5');
      await jusquAuBout(u);
      await u.click(bouton("C'est parti"));
      await vi.waitFor(() => expect(fini).toHaveBeenCalledWith(PLAN));
    });

    it('un poids visé au-dessus du poids saisi garde sur l\'étape', async () => {
      const u = userEvent.setup();
      await enPerte(u);
      await u.type(screen.getByLabelText(/Poids visé/), '65');
      await u.click(bouton('Continuer'));
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 1, name: 'Ton objectif' })).toBeInTheDocument();
    });

    it('avec « maintien » : pas d\'étape, un seul envoi', async () => {
      const u = userEvent.setup();
      render(<PremierLancement surTermine={vi.fn()} />);
      await jusquAuBout(u);
      expect(screen.queryByRole('heading', { level: 1, name: 'Ton objectif' })).not.toBeInTheDocument();
      await u.click(bouton("C'est parti"));
      expect(appeler).toHaveBeenCalledTimes(1);
    });
  });
});
