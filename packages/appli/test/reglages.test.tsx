import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appelerCuisine, ErreurApi } from '../src/api.ts';
import type { VueProgres } from '@cuisine/core';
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

/** Profil lu dans la table `profil` (RLS : seulement le sien). */
function profilEnregistre(profil: object) {
  const lecture = {
    maybeSingle: vi.fn().mockResolvedValue({
      data: { profil, preferences: SAISIE_DEFAUT.preferences, reglages: SAISIE_DEFAUT.reglages }, error: null,
    }),
  };
  vi.mocked(supabase.from).mockReturnValue({ select: () => lecture } as never);
}

beforeEach(() => {
  vi.mocked(chargerIngredients).mockResolvedValue([]);
  vi.mocked(estInstallee).mockReturnValue(true);
  profilEnregistre({ ...SAISIE_DEFAUT.profil, age: 41, cibleManuelleKcal: 2500, budgetSemaineEur: 60 });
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

type Utilisateur = ReturnType<typeof userEvent.setup>;
/** Premier envoi de l'action `reglages`. */
const envoi = () => {
  const a = vi.mocked(appelerCuisine).mock.calls[0]?.[0];
  if (a?.action !== 'reglages') throw new Error('aucune action reglages envoyée');
  return a;
};
async function remplacer(u: Utilisateur, champ: HTMLElement, valeur: string) {
  await u.clear(champ);
  if (valeur !== '') await u.type(champ, valeur);
}
async function enregistrer(u: Utilisateur) {
  await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
}
/** Message d'erreur d'un champ, relié par aria-describedby ('' s'il n'y en a pas), espaces insécables ramenées. */
function messageDe(champ: HTMLElement): string {
  const id = champ.getAttribute('aria-describedby');
  return ((id && document.getElementById(id)?.textContent) || '').replace(/\s/g, ' ');
}

describe('Réglages : budget de la semaine', () => {
  it('un seul champ « Budget courses par semaine », plus aucun budget par repas', async () => {
    render(<Reglages surPlan={vi.fn()} />);
    const budget = await screen.findByLabelText('Budget courses par semaine (€)');
    expect(budget).toHaveValue('60');
    expect(budget).toHaveAttribute('inputMode', 'decimal');
    expect(screen.queryByLabelText(/par repas/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Budget du jour/)).not.toBeInTheDocument();
  });

  it('9 € et 1 001 € sont refusés sans rien envoyer', async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    const budget = await screen.findByLabelText('Budget courses par semaine (€)');
    for (const v of ['9', '1001']) {
      await remplacer(u, budget, v);
      await enregistrer(u);
      expect(messageDe(budget)).toMatch(/entre 10 et 1\s000\s€/);
      expect(budget).toHaveAttribute('aria-invalid', 'true');
    }
    expect(appelerCuisine).not.toHaveBeenCalled();
    expect(screen.getByText(/corrige-les puis enregistre/)).toBeInTheDocument();
  });

  it('le budget saisi part en budgetSemaineEur, les budgets par repas enregistrés restent tels quels', async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    await remplacer(u, await screen.findByLabelText('Budget courses par semaine (€)'), '62,5');
    await enregistrer(u);
    expect(envoi().profil).toMatchObject({ budgetSemaineEur: 62.5, budgets: { petit_dejeuner: 5, dejeuner: 5, collation: 5, diner: 5 } });
  });

  it("ancien profil sans budget de la semaine : le champ est vide et le budget est demandé avant d'enregistrer", async () => {
    const { budgetSemaineEur: _sans, ...ancien } = SAISIE_DEFAUT.profil;
    profilEnregistre(ancien);
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    const budget = await screen.findByLabelText('Budget courses par semaine (€)');
    expect(budget).toHaveValue('');
    await enregistrer(u);
    expect(appelerCuisine).not.toHaveBeenCalled();
    expect(messageDe(budget)).toMatch(/Le budget courses par semaine/);
    await u.type(budget, '70');
    expect(budget).not.toHaveAttribute('aria-invalid'); // l'erreur s'efface dès qu'on corrige
    await enregistrer(u);
    expect(envoi().profil).toMatchObject({ budgetSemaineEur: 70 });
  });
});

describe('Réglages : répartition entre les repas', () => {
  it("la somme s'affiche en direct", async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    const petit = await screen.findByLabelText('Petit-déjeuner (%)');
    expect(petit).toHaveValue('25');
    expect(petit).toHaveAttribute('inputMode', 'numeric');
    expect(screen.getByText('Total : 100 %')).toBeInTheDocument();
    await remplacer(u, petit, '20');
    expect(screen.getByText(/Total : 95 %/)).toBeInTheDocument();
    expect(screen.queryByText('Total : 100 %')).not.toBeInTheDocument();
  });

  it("95 % : « La somme doit faire 100 % » et rien n'est envoyé", async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    const petit = await screen.findByLabelText('Petit-déjeuner (%)');
    await remplacer(u, petit, '20');
    await enregistrer(u);
    expect(appelerCuisine).not.toHaveBeenCalled();
    expect(messageDe(petit)).toBe('La somme doit faire 100 %.');
  });

  it('50 % sur un repas : « 45 % au plus par repas »', async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    await remplacer(u, await screen.findByLabelText('Petit-déjeuner (%)'), '10');
    const dejeuner = screen.getByLabelText('Déjeuner (%)');
    await remplacer(u, dejeuner, '50');
    expect(screen.getByText('Total : 100 %')).toBeInTheDocument();
    await enregistrer(u);
    expect(appelerCuisine).not.toHaveBeenCalled();
    expect(messageDe(dejeuner)).toBe('45 % au plus par repas.');
  });

  it('un repas à 0 % est marqué « désactivé », et la répartition part telle quelle', async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    const collation = await screen.findByLabelText('Collation (%)');
    expect(screen.queryByText(/désactivé/i)).not.toBeInTheDocument();
    await remplacer(u, collation, '0');
    await remplacer(u, screen.getByLabelText('Dîner (%)'), '40');
    expect(screen.getByText(/désactivé/i)).toBeInTheDocument();
    await enregistrer(u);
    expect(envoi().profil.repartition).toEqual({ petit_dejeuner: 25, dejeuner: 35, collation: 0, diner: 40 });
  });
});

describe('Réglages : rythme de perte', () => {
  it("visible seulement si l'objectif est de perdre, 15 % par défaut", async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    await screen.findByLabelText('Âge');
    expect(screen.queryByLabelText('Rythme de perte (%)')).not.toBeInTheDocument();
    await u.selectOptions(screen.getByLabelText('Objectif'), 'perte');
    expect(screen.getByLabelText('Rythme de perte (%)')).toHaveValue('15');
    await enregistrer(u);
    expect(envoi().profil).toMatchObject({ objectif: 'perte', deficitPct: 15 });
  });

  it('4 % et 21 % sont refusés ; 10 % est envoyé', async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    await u.selectOptions(await screen.findByLabelText('Objectif'), 'perte');
    const rythme = screen.getByLabelText('Rythme de perte (%)');
    for (const v of ['4', '21']) {
      await remplacer(u, rythme, v);
      await enregistrer(u);
      expect(messageDe(rythme)).toBe('Le rythme de perte doit être compris entre 5 et 20 %.');
    }
    expect(appelerCuisine).not.toHaveBeenCalled();
    await remplacer(u, rythme, '10');
    await enregistrer(u);
    expect(envoi().profil).toMatchObject({ deficitPct: 10 });
  });
});

describe('Réglages : restes et variété', () => {
  it('interrupteur des restes, portions et conservation envoyés', async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    const interrupteur = await screen.findByRole('checkbox', { name: /restes/i });
    expect(interrupteur).toBeChecked();
    await u.click(interrupteur);
    expect(interrupteur).not.toBeChecked();
    await remplacer(u, screen.getByLabelText('Portions par cuisson'), '3');
    await remplacer(u, screen.getByLabelText('Conservation des restes (jours)'), '2');
    await enregistrer(u);
    expect(envoi().preferences).toMatchObject({ restes: { actif: false, portionsParCuisson: 3, conservationMaxJours: 2 } });
  });

  it('l\'aide de la conservation dit qu\'un reste ne revient jamais le lendemain', async () => {
    render(<Reglages surPlan={vi.fn()} />);
    await screen.findByLabelText('Conservation des restes (jours)');
    expect(screen.getByText('De 1 à 3 jours au réfrigérateur. Un reste ne revient jamais le lendemain, '
      + 'au plus tôt le surlendemain : avec 1 jour, il n\'y a pas de restes.')).toBeInTheDocument();
  });

  it('portions hors de 2 à 4 et conservation hors de 1 à 3 jours : refusées', async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    const portions = await screen.findByLabelText('Portions par cuisson');
    const conservation = screen.getByLabelText('Conservation des restes (jours)');
    await remplacer(u, portions, '5');
    await remplacer(u, conservation, '4');
    await enregistrer(u);
    expect(appelerCuisine).not.toHaveBeenCalled();
    expect(messageDe(portions)).toBe('Indique entre 2 et 4 portions par cuisson.');
    expect(messageDe(conservation)).toBe('Les restes se gardent de 1 à 3 jours.');
    await remplacer(u, portions, '1');
    await remplacer(u, conservation, '0');
    await enregistrer(u);
    expect(appelerCuisine).not.toHaveBeenCalled();
    expect(messageDe(portions)).toBe('Indique entre 2 et 4 portions par cuisson.');
  });

  it('variété : au moins 1 jour, pour un plat comme pour un favori', async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    const plat = await screen.findByLabelText('Jours avant de revoir un plat');
    const favori = screen.getByLabelText('Jours avant de revoir un favori');
    expect(plat).toHaveValue('7');
    expect(favori).toHaveValue('4');
    await remplacer(u, plat, '0');
    await remplacer(u, favori, '0');
    await enregistrer(u);
    expect(appelerCuisine).not.toHaveBeenCalled();
    expect(messageDe(plat)).toBe('Indique au moins 1 jour avant de revoir un plat.');
    expect(messageDe(favori)).toBe('Indique au moins 1 jour avant de revoir un favori.');
    await remplacer(u, plat, '5');
    await remplacer(u, favori, '2');
    await enregistrer(u);
    expect(envoi().preferences).toMatchObject({ varieteJours: 5, varieteJoursFavori: 2 });
  });

  it("une raison du serveur sur un de ces réglages s'affiche sous le bon champ", async () => {
    vi.mocked(appelerCuisine).mockRejectedValue(new ErreurApi(400, 'reglages_invalides', ['conservationMaxJours doit être entre 1 et 3']));
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} />);
    const conservation = await screen.findByLabelText('Conservation des restes (jours)');
    await enregistrer(u);
    await vi.waitFor(() => expect(messageDe(conservation)).toBe('Les restes se gardent de 1 à 3 jours.'));
  });

  it('feuille de style propre aux réglages complets : ni ombre, ni filet, ni dégradé, ni largeur fixe ; aucun style en ligne', async () => {
    const css = readFileSync(resolve(__dirname, '../src/styles/reglages-complets.css'), 'utf8');
    expect(css.length).toBeGreaterThan(50);
    expect(css).not.toMatch(/box-shadow|text-shadow|drop-shadow|border-bottom|border-top|overflow-x|white-space:\s*nowrap|linear-gradient|#[0-9a-f]{3,6}\b/i);
    expect(css).not.toMatch(/(?<!min-|max-)width:\s*\d+px/);
    expect(css).not.toMatch(/font-size:\s*\d/); // tailles par jetons --t-…
    const { container } = render(<Reglages surPlan={vi.fn()} />);
    await screen.findByLabelText('Âge');
    expect(container.querySelector('[style]')).toBeNull();
  });

  it("les sections dans l'ordre, Notifications en dernier", async () => {
    render(<Reglages surPlan={vi.fn()} />);
    await screen.findByLabelText('Âge');
    const formulaire = screen.getByRole('button', { name: 'Enregistrer' }).closest('form') as HTMLElement;
    const titres = within(formulaire).getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titres).toEqual([
      'Profil', 'Répartition entre les repas', 'Budget', 'Goûts', 'Temps', 'Matériel', 'Restes', 'Variété', 'Heures', 'Notifications',
    ]);
  });
});

describe('Réglages : objectif', () => {
  const progres = (objectif: VueProgres['objectif']): VueProgres => ({
    aujourdhui: '2026-12-21', objectif, pesees: [], tendance: [], penteKgSemaine: null, cibleKcal: 2000, plancherKcal: 1500,
    ajustements: [], prochainControle: null, objectifProteinesG: 120, poidsActuelKg: 82,
    optionsRythme: [
      { rythme: 0.25, kcal: 2100, limiteeParMb: false, autorise: true }, { rythme: 0.5, kcal: 1800, limiteeParMb: false, autorise: true },
      { rythme: 0.75, kcal: 1500, limiteeParMb: true, autorise: false },
    ],
    bilanPrecedent: null, bilanEnCours: {} as never,
  });
  const OBJECTIF = {
    poidsViseKg: 75, rythmeKgSemaine: 0.5 as const, poidsDepartKg: 85, dateDepart: '2026-11-02', etat: 'actif' as const,
    poidsActuelKg: 82, perduKg: 3, totalKg: 10, pourcent: 30, arriveeEstimee: null, rythmeEffectifKgSemaine: 0.5,
  };

  it('avec objectif : visé, rythme, départ, et « Modifier » ouvre la feuille d\'objectif', async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} progres={progres(OBJECTIF)} />);
    const section = screen.getByRole('region', { name: 'Objectif' });
    expect(within(section).getByText(/Poids visé : 75,0 kg · rythme : 0,5 kg par semaine/)).toBeInTheDocument();
    expect(within(section).getByText(/Départ : 85,0 kg/)).toBeInTheDocument();
    await u.click(within(section).getByRole('button', { name: 'Modifier' }));
    expect(screen.getByRole('dialog', { name: 'Mon objectif' })).toBeInTheDocument();
  });

  it('sans objectif : « Fixer un objectif »', async () => {
    const u = userEvent.setup();
    render(<Reglages surPlan={vi.fn()} progres={progres(null)} />);
    await u.click(screen.getByRole('button', { name: 'Fixer un objectif' }));
    expect(screen.getByRole('dialog', { name: 'Mon objectif' })).toBeInTheDocument();
  });

  it('sans progrès (plan d\'avant) : pas de section Objectif', () => {
    render(<Reglages surPlan={vi.fn()} />);
    expect(screen.queryByRole('region', { name: 'Objectif' })).not.toBeInTheDocument();
  });

  it('enregistrer les réglages n\'envoie jamais objectifPoids', async () => {
    const u = userEvent.setup();
    profilEnregistre({ ...SAISIE_DEFAUT.profil, objectifPoids: { poidsViseKg: 75, rythmeKgSemaine: 0.5, poidsDepartKg: 85, dateDepart: '2026-11-02' } });
    render(<Reglages surPlan={vi.fn()} progres={progres(OBJECTIF)} />);
    await screen.findByLabelText('Âge');
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const envoye = vi.mocked(appelerCuisine).mock.calls.at(-1)?.[0] as { profil: object };
    expect(envoye.profil).not.toHaveProperty('objectifPoids');
  });
});
