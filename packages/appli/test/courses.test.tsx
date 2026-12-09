import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { del, get, set } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LigneCourses } from '@cuisine/core';
import { appelerCuisine, ErreurApi } from '../src/api.ts';
import type { ReponseCourses } from '../src/api.ts';
import { lireFile } from '../src/cache.ts';
import { Courses } from '../src/ecrans/Courses.tsx';
import { chargerPrixUtilisateur, enregistrerPrix } from '../src/prix.ts';
import { chargerReference } from '../src/reference.ts';
import { supabase } from '../src/supabase.ts';

vi.mock('../src/api.ts', async (original) => ({ ...(await original<typeof import('../src/api.ts')>()), appelerCuisine: vi.fn() }));
vi.mock('idb-keyval', () => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }));
vi.mock('../src/reference.ts', () => ({ chargerReference: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({ supabase: { from: vi.fn() } }));
vi.mock('../src/prix.ts', async (original) => ({
  ...(await original<typeof import('../src/prix.ts')>()),
  chargerPrixUtilisateur: vi.fn(async () => ({})), enregistrerPrix: vi.fn(async () => undefined), retablirPrix: vi.fn(async () => undefined),
}));

const appeler = vi.mocked(appelerCuisine);
const from = vi.mocked(supabase.from);

const ligne = (id: string, nom: string, rayon: LigneCourses['rayon'], o: Partial<LigneCourses> = {}): LigneCourses => ({
  ingredientId: id, nom, rayon, grammes: 300, conditionnements: null, coutEstimeEur: 1.5, placard: false, ...o,
});
const REPONSE: ReponseCourses = {
  listeId: 'L1',
  liste: {
    du: '2026-12-08', au: '2026-12-14', totalEur: 41.2, totalPortionsEur: 30,
    lignes: [
      ligne('riz', 'Riz basmati', 'epicerie', { grammes: 750, conditionnements: 2, coutEstimeEur: 3 }),
      ligne('poulet', 'Poulet', 'boucherie', { grammes: 1200, coutEstimeEur: 9 }),
      ligne('carotte', 'Carottes', 'fruits_legumes', { grammes: 600 }),
      ligne('lait', 'Lait', 'frais', { grammes: 1000, conditionnements: 1, coutEstimeEur: 1.1 }),
      ligne('pain', 'Pain complet', 'boulangerie', { grammes: 400 }),
      ligne('petits_pois', 'Petits pois', 'surgeles', { grammes: 500 }),
      ligne('sel', 'Sel', 'epicerie', { placard: true, grammes: 20, conditionnements: 1, coutEstimeEur: 0.5 }),
      ligne('pates', 'Pâtes', 'epicerie', { grammes: 500, conditionnements: 1, coutEstimeEur: 1.2 }),
    ],
  },
};
const FAIT = { jours: [], avertissements: [], achatsEnPlus: [] };

let magasin: Map<string, unknown>;
let cochesServeur: string[];
const operations: string[] = [];
let echecEnvoi = false;

function construireFrom() {
  return (table: string) => {
    if (table !== 'article_coche') throw new Error(`table inattendue ${table}`);
    const resultat = () => ({ error: echecEnvoi ? { message: 'x', code: '500' } : null });
    return {
      select: () => ({ eq: async () => ({ data: cochesServeur.map((ingredient_id) => ({ ingredient_id })), error: null }) }),
      upsert: async (v: { ingredient_id: string }) => {
        operations.push(`+${v.ingredient_id}`);
        return resultat();
      },
      delete: () => ({
        eq: () => ({
          eq: async (_c: string, id: string) => {
            operations.push(`-${id}`);
            return resultat();
          },
        }),
      }),
    };
  };
}

beforeEach(() => {
  magasin = new Map();
  cochesServeur = [];
  operations.length = 0;
  echecEnvoi = false;
  vi.mocked(get).mockImplementation(async (k) => magasin.get(String(k)) as never);
  vi.mocked(set).mockImplementation(async (k, v) => void magasin.set(String(k), structuredClone(v)));
  vi.mocked(del).mockImplementation(async (k) => void magasin.delete(String(k)));
  from.mockImplementation(construireFrom() as never);
  vi.mocked(chargerReference).mockResolvedValue({
    ingredients: new Map([['riz', { id: 'riz', conditionnement: { quantite: 500, unite: 'g' }, unitePrix: 'kg' }]]),
    recettes: new Map(), accompagnements: new Map(),
  } as never);
  appeler.mockImplementation((async (a: { action: string }) => {
    if (a.action === 'courses') return REPONSE;
    if (a.action === 'courses_faites') return FAIT;
    throw new Error('inattendu');
  }) as never);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const ligneDe = (nom: string) => screen.getByText(nom).closest('li') as HTMLElement;
const titresRayons = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const appelsFaites = () => appeler.mock.calls.filter(([a]) => a.action === 'courses_faites').length;

describe('Courses', () => {
  it('regroupe par rayon, dans l\'ordre, avec des titres en français', async () => {
    render(<Courses />);
    await screen.findByText('Riz basmati');
    expect(titresRayons()).toEqual(['Fruits et légumes', 'Boucherie', 'Frais', 'Boulangerie', 'Épicerie', 'Surgelés']);
    const epicerie = screen.getByRole('region', { name: 'Épicerie' });
    expect(within(epicerie).getByText('Riz basmati')).toBeInTheDocument();
    expect(within(epicerie).getByText('Pâtes')).toBeInTheDocument();
  });

  it('quantités lisibles : g, kg ou conditionnements ; chaque ligne avec « ≈ € »', async () => {
    render(<Courses />);
    await screen.findByText('Riz basmati');
    const riz = ligneDe('Riz basmati');
    expect(riz).toHaveTextContent('2 paquets de 500 g');
    expect(riz).toHaveTextContent(/≈\s*3,00\s*€/);
    expect(ligneDe('Carottes')).toHaveTextContent('600 g');
    expect(ligneDe('Poulet')).toHaveTextContent('1,2 kg');
  });

  it('masque le placard, puis l\'affiche à la demande', async () => {
    const u = userEvent.setup();
    render(<Courses />);
    await screen.findByText('Riz basmati');
    expect(screen.queryByText('Sel')).not.toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Afficher le placard' }));
    expect(screen.getByText('Sel')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Masquer le placard' }));
    expect(screen.queryByText('Sel')).not.toBeInTheDocument();
  });

  it('total estimé précédé de « ≈ », avec l\'explication des paquets entiers', async () => {
    render(<Courses />);
    await screen.findByText('Riz basmati');
    expect(screen.getByText(/Total estimé/)).toBeInTheDocument();
    expect(screen.getByText(/≈\s*41,20\s*€/)).toBeInTheDocument();
    expect(screen.getByText(/on achète des paquets entiers/i)).toBeInTheDocument();
  });

  it('plage : celle du serveur par défaut, deux sélecteurs de date pour la changer', async () => {
    render(<Courses />);
    await screen.findByText('Riz basmati');
    expect(appeler).toHaveBeenCalledWith({ action: 'courses' });
    const du = screen.getByLabelText('Du');
    const au = screen.getByLabelText('Au');
    expect(du).toHaveValue('2026-12-08');
    expect(au).toHaveValue('2026-12-14');
    appeler.mockClear();
    act(() => {
      // un sélecteur de date change d'un coup : on simule la valeur choisie
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      set?.call(au, '2026-12-10');
      au.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await waitFor(() => expect(appeler).toHaveBeenCalledWith({ action: 'courses', du: '2026-12-08', au: '2026-12-10' }));
  });

  it('coche optimiste : l\'état change tout de suite, l\'upsert part, la décoche supprime', async () => {
    const u = userEvent.setup();
    render(<Courses />);
    await screen.findByText('Riz basmati');
    const c = screen.getByRole('checkbox', { name: /Carottes/ });
    expect(c).not.toBeChecked();
    await u.click(c);
    expect(c).toBeChecked();
    await waitFor(() => expect(operations).toEqual(['+carotte']));
    await u.click(c);
    expect(c).not.toBeChecked();
    await waitFor(() => expect(operations).toEqual(['+carotte', '-carotte']));
  });

  it('les coches du serveur sont lues à l\'ouverture', async () => {
    cochesServeur = ['lait'];
    render(<Courses />);
    await screen.findByText('Riz basmati');
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /Lait/ })).toBeChecked());
  });

  it('envoi en échec : la coche reste dans la file et à l\'écran', async () => {
    echecEnvoi = true;
    const u = userEvent.setup();
    render(<Courses />);
    await screen.findByText('Riz basmati');
    await u.click(screen.getByRole('checkbox', { name: /Carottes/ }));
    await waitFor(() => expect(operations).toEqual(['+carotte']));
    expect(screen.getByRole('checkbox', { name: /Carottes/ })).toBeChecked();
    await waitFor(async () => expect(await lireFile()).toEqual([expect.objectContaining({ ingredientId: 'carotte', coche: true })]));
  });

  it('à l\'événement online, la file est vidée', async () => {
    echecEnvoi = true;
    const u = userEvent.setup();
    render(<Courses />);
    await screen.findByText('Riz basmati');
    await u.click(screen.getByRole('checkbox', { name: /Carottes/ }));
    await waitFor(() => expect(operations).toHaveLength(1));
    echecEnvoi = false;
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(operations).toEqual(['+carotte', '+carotte']));
    await waitFor(async () => expect(await lireFile()).toEqual([]));
  });

  it('sans réseau : la liste et les coches du cache s\'affichent, avec une mention', async () => {
    const u = userEvent.setup();
    const premier = render(<Courses />);
    await screen.findByText('Riz basmati');
    await u.click(screen.getByRole('checkbox', { name: /Carottes/ }));
    premier.unmount();
    appeler.mockRejectedValue(new ErreurApi(0, 'hors_ligne'));
    from.mockImplementation((() => { throw new Error('hors ligne'); }) as never);
    render(<Courses />);
    await screen.findByText('Riz basmati');
    expect(screen.getByText(/enregistrée sur ton téléphone/i)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Carottes/ })).toBeChecked();
  });

  it('sans réseau et sans cache : un message et « Réessayer », jamais un écran vide', async () => {
    appeler.mockRejectedValue(new ErreurApi(0, 'hors_ligne'));
    render(<Courses />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
  });

  describe('budget de la semaine', () => {
    const avecBudget = (totalEur: number, budgetSemaineEur: number | null, plage = { du: '2026-12-08', au: '2026-12-14' }) => {
      const reponse: ReponseCourses = { ...REPONSE, budgetSemaineEur, liste: { ...REPONSE.liste, ...plage, totalEur } };
      appeler.mockImplementation((async () => reponse) as never);
    };
    const budgetSemaine = () => screen.getByRole('region', { name: 'Budget de la semaine' });
    const PHRASE = "Cette semaine dépasse ton budget : les paquets entiers coûtent plus que les portions. Tu peux augmenter le budget ou cuisiner 3 portions d'un coup (Réglages › Restes).";

    it('en-tête « ≈ 58 € · budget 60 € », sans phrase de dépassement', async () => {
      avecBudget(58.4, 60);
      render(<Courses />);
      await screen.findByText('Riz basmati');
      expect(budgetSemaine()).toHaveTextContent('≈ 58 € · budget 60 €');
      expect(screen.queryByText(/dépasse ton budget/)).not.toBeInTheDocument();
    });

    it('70 € pour 60 € (plus de 10 %) : la phrase explique et propose', async () => {
      avecBudget(70, 60);
      render(<Courses />);
      await screen.findByText('Riz basmati');
      expect(budgetSemaine()).toHaveTextContent('≈ 70 € · budget 60 €');
      expect(screen.getByText(PHRASE)).toBeInTheDocument();
    });

    it("10 % pile au-dessus du budget : pas encore de phrase", async () => {
      avecBudget(66, 60);
      render(<Courses />);
      await screen.findByText('Riz basmati');
      expect(budgetSemaine()).toHaveTextContent('≈ 66 € · budget 60 €');
      expect(screen.queryByText(/dépasse ton budget/)).not.toBeInTheDocument();
    });

    it('un budget avec des centimes garde ses centimes', async () => {
      avecBudget(41.2, 62.5);
      render(<Courses />);
      await screen.findByText('Riz basmati');
      expect(budgetSemaine()).toHaveTextContent('≈ 41 € · budget 62,50 €');
    });

    it("sans budget de la semaine (null, ou réponse d'avant) : pas d'en-tête de budget", async () => {
      avecBudget(70, null);
      const premier = render(<Courses />);
      await screen.findByText('Riz basmati');
      expect(screen.queryByText(/budget/i)).not.toBeInTheDocument();
      premier.unmount();
      appeler.mockImplementation((async () => REPONSE) as never); // sans le champ
      render(<Courses />);
      await screen.findByText('Riz basmati');
      expect(screen.queryByText(/budget/i)).not.toBeInTheDocument();
    });

    it("une plage choisie qui ne fait pas 7 jours : pas de comparaison au budget de la semaine", async () => {
      avecBudget(30, 60, { du: '2026-12-08', au: '2026-12-10' });
      render(<Courses />);
      await screen.findByText('Riz basmati');
      expect(screen.queryByText(/budget/i)).not.toBeInTheDocument();
    });

    it('la liste gardée sur le téléphone garde son budget', async () => {
      avecBudget(70, 60);
      const premier = render(<Courses />);
      await screen.findByText('Riz basmati');
      premier.unmount();
      appeler.mockRejectedValue(new ErreurApi(0, 'hors_ligne'));
      from.mockImplementation((() => { throw new Error('hors ligne'); }) as never);
      render(<Courses />);
      await screen.findByText(/enregistrée sur ton téléphone/i);
      expect(budgetSemaine()).toHaveTextContent('≈ 70 € · budget 60 €');
    });
  });

  describe('Courses faites', () => {
    it('confirmation, puis un seul appel même en double tapotement, puis le message', async () => {
      const u = userEvent.setup();
      render(<Courses />);
      await screen.findByText('Riz basmati');
      await u.click(screen.getByRole('button', { name: 'Courses faites' }));
      expect(appelsFaites()).toBe(0); // confirmation d'abord
      let fin!: () => void;
      appeler.mockImplementation((async (a: { action: string }) => {
        if (a.action === 'courses_faites') await new Promise<void>((r) => { fin = r; });
        return FAIT;
      }) as never);
      await u.dblClick(screen.getByRole('button', { name: 'Oui, courses faites' }));
      expect(appelsFaites()).toBe(1);
      await act(async () => fin());
      expect(await screen.findByText(/Jours approvisionnés : du 8 décembre au 14 décembre/)).toBeInTheDocument();
      expect(appelsFaites()).toBe(1);
    });

    it('deux événements avant le rendu ne partent qu\'une fois (drapeau synchrone)', async () => {
      const u = userEvent.setup();
      render(<Courses />);
      await screen.findByText('Riz basmati');
      await u.click(screen.getByRole('button', { name: 'Courses faites' }));
      appeler.mockImplementation(() => new Promise(() => undefined));
      const confirmer = screen.getByRole('button', { name: 'Oui, courses faites' });
      act(() => { confirmer.click(); confirmer.click(); });
      expect(appelsFaites()).toBe(1);
    });

    it('hors ligne : désactivé', async () => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      render(<Courses />);
      await screen.findByText('Riz basmati');
      expect(screen.getByRole('button', { name: 'Courses faites' })).toBeDisabled();
    });

    it('réponse perdue puis nouvel essai (409 liste_absente) : « Ces courses sont déjà validées. », la liste et le plan sont relus', async () => {
      const surPlan = vi.fn();
      const u = userEvent.setup();
      render(<Courses surPlan={surPlan} />);
      await screen.findByText('Riz basmati');
      await u.click(screen.getByRole('button', { name: 'Courses faites' }));
      const APPROVISIONNE = { jours: [], avertissements: [], achatsEnPlus: ['lait'] };
      const SUIVANTE: ReponseCourses = {
        listeId: 'L2',
        liste: { du: '2026-12-15', au: '2026-12-21', totalEur: 3, totalPortionsEur: 2, lignes: [ligne('lentilles', 'Lentilles vertes', 'epicerie')] },
      };
      appeler.mockImplementation((async (a: { action: string }) => {
        if (a.action === 'courses_faites') throw new ErreurApi(409, 'liste_absente');
        if (a.action === 'assurer') return APPROVISIONNE;
        if (a.action === 'courses') return SUIVANTE;
        throw new Error('inattendu');
      }) as never);
      await u.click(screen.getByRole('button', { name: 'Oui, courses faites' }));
      expect(await screen.findByText('Ces courses sont déjà validées.')).toBeInTheDocument();
      expect(screen.queryByText(/Réessaie/)).not.toBeInTheDocument();
      expect(await screen.findByText('Lentilles vertes')).toBeInTheDocument();
      expect(screen.queryByText('Riz basmati')).not.toBeInTheDocument();
      await waitFor(() => expect(surPlan).toHaveBeenCalledWith(APPROVISIONNE));
      expect(screen.getByText('Ces courses sont déjà validées.')).toBeInTheDocument();
      expect(appelsFaites()).toBe(1);
      expect(magasin.get('courses-liste')).toEqual(expect.objectContaining({ reponse: SUIVANTE }));
    });

    it('échec du serveur : un message, le bouton redevient actif', async () => {
      const u = userEvent.setup();
      render(<Courses />);
      await screen.findByText('Riz basmati');
      await u.click(screen.getByRole('button', { name: 'Courses faites' }));
      appeler.mockRejectedValue(new ErreurApi(500, 'erreur_interne'));
      await u.click(screen.getByRole('button', { name: 'Oui, courses faites' }));
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Oui, courses faites' })).toBeEnabled();
    });
  });
});

describe('Courses : 320 px / 200 %', () => {
  const css = readFileSync(resolve(__dirname, '../src/styles.css'), 'utf8');
  const section = css.slice(css.indexOf('Task 7'));

  it('la section Task 7 existe, sans ombre, filet, largeur fixe ni défilement horizontal', () => {
    expect(section.length).toBeGreaterThan(50);
    expect(section).not.toMatch(/box-shadow|border-bottom|overflow-x|white-space:\s*nowrap|linear-gradient/);
    expect(section).not.toMatch(/(?<!min-|max-)width:\s*\d+px/);
  });

  it('les cibles tactiles font au moins 44 px', () => {
    expect(section).toMatch(/min-height:\s*var\(--cible\)/);
  });

  it('pas de style en ligne', async () => {
    const { container } = render(<Courses />);
    await screen.findByText('Riz basmati');
    expect(container.querySelector('[style]')).toBeNull();
  });
});

describe('Courses : correction des prix', () => {
  const RIZ = {
    id: 'riz', nom: 'Riz basmati', ciqualCode: '0', prix: 2.4, unitePrix: 'kg', rayon: 'epicerie', placard: false, familles: [],
    conditionnement: { quantite: 500, unite: 'g' }, pour100g: { kcal: 350, proteines: 8, glucides: 77, lipides: 1, sucres: 0, fibres: 1 },
  };
  beforeEach(() => {
    vi.mocked(chargerReference).mockResolvedValue({ ingredients: new Map([['riz', RIZ]]), recettes: new Map(), accompagnements: new Map() } as never);
    vi.mocked(chargerPrixUtilisateur).mockResolvedValue({ riz: 3.1 });
    vi.mocked(enregistrerPrix).mockClear();
  });

  it('toucher le prix d\'un article ouvre « Je le paie plutôt… », au prix corrigé, dans l\'unité de l\'ingrédient', async () => {
    const u = userEvent.setup();
    render(<Courses />);
    await screen.findByText('Riz basmati');
    await u.click(await screen.findByRole('button', { name: /corriger le prix de Riz basmati/ }));
    const feuille = screen.getByRole('dialog', { name: 'Je le paie plutôt…' });
    expect(within(feuille).getByText('Riz basmati')).toBeInTheDocument();
    await waitFor(() => expect(within(feuille).getByLabelText('Prix en €/kg')).toHaveValue('3,10'));
    expect(feuille).toHaveTextContent('Prix par défaut : ≈ 2,40 €/kg');
  });

  it('après enregistrement : la liste est redemandée et affichée à jour, les coches restent', async () => {
    const u = userEvent.setup();
    render(<Courses />);
    await screen.findByText('Riz basmati');
    await u.click(screen.getByRole('checkbox', { name: /Carottes/ }));
    await waitFor(() => expect(operations).toEqual(['+carotte']));
    cochesServeur = ['carotte'];
    const PLUS_CHER: ReponseCourses = {
      ...REPONSE,
      liste: { ...REPONSE.liste, totalEur: 43.2, lignes: REPONSE.liste.lignes.map((l) => (l.ingredientId === 'riz' ? { ...l, coutEstimeEur: 5 } : l)) },
    };
    const appelsCourses = () => appeler.mock.calls.filter(([a]) => a.action === 'courses').length;
    expect(appelsCourses()).toBe(1);
    appeler.mockImplementation((async (a: { action: string }) => (a.action === 'courses' ? PLUS_CHER : FAIT)) as never);

    await u.click(await screen.findByRole('button', { name: /corriger le prix de Riz basmati/ }));
    const champ = screen.getByLabelText('Prix en €/kg');
    await u.clear(champ);
    await u.type(champ, '5');
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(enregistrerPrix).toHaveBeenCalledWith('riz', 5);

    await waitFor(() => expect(appelsCourses()).toBe(2));
    expect(appeler).toHaveBeenLastCalledWith({ action: 'courses' });
    await waitFor(() => expect(ligneDe('Riz basmati')).toHaveTextContent(/≈\s*5,00\s*€/));
    expect(screen.getByText(/≈\s*43,20\s*€/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Prix enregistré : ta liste est recalculée.');
    expect(screen.getByRole('checkbox', { name: /Carottes/ })).toBeChecked();
  });

  it('fermer la feuille sans rien changer ne redemande pas la liste', async () => {
    const u = userEvent.setup();
    render(<Courses />);
    await screen.findByText('Riz basmati');
    await u.click(await screen.findByRole('button', { name: /corriger le prix de Riz basmati/ }));
    await u.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(appeler.mock.calls.filter(([a]) => a.action === 'courses')).toHaveLength(1);
  });

  it('un article dont l\'ingrédient est inconnu garde son prix sans bouton', async () => {
    render(<Courses />);
    await screen.findByText('Riz basmati');
    await screen.findByRole('button', { name: /corriger le prix de Riz basmati/ });
    expect(screen.queryByRole('button', { name: /corriger le prix de Carottes/ })).toBeNull();
    expect(ligneDe('Carottes')).toHaveTextContent(/≈\s*1,50\s*€/);
  });
});
