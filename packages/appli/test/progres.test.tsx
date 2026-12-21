import { ajouterJours } from '@cuisine/core';
import type { BilanSemaine, Nutriments, Pesee, PlanJour, RepasPlanifie, VueProgres } from '@cuisine/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appelerCuisine, ErreurApi } from '../src/api.ts';
import type { ReponsePlan } from '../src/api.ts';
import { CourbePoids } from '../src/composants/CourbePoids.tsx';
import { Progres } from '../src/ecrans/Progres.tsx';
import { chargerReference } from '../src/reference.ts';
import type { ReferenceChargee } from '../src/reference.ts';
import type { JourStocke } from '../src/types.ts';

vi.mock('../src/api.ts', async (original) => ({ ...(await original<typeof import('../src/api.ts')>()), appelerCuisine: vi.fn() }));
vi.mock('../src/reference.ts', () => ({ chargerReference: vi.fn() }));
vi.mock('../src/supabase.ts', () => ({ supabase: { auth: {} } }));

const appeler = vi.mocked(appelerCuisine);
const AUJOURDHUI = '2026-12-21';
const nut = (kcal: number): Nutriments => ({ kcal, proteines: 30, glucides: 50, lipides: 20, sucres: 5, fibres: 8 });
const repas = (creneau: RepasPlanifie['creneau'], kcal: number, statut: RepasPlanifie['statut'] = 'prevu'): RepasPlanifie => ({
  date: AUJOURDHUI, creneau, recetteId: 'chili', facteur: 1, nutriments: nut(kcal), coutEur: 2, poidsG: 400, legumesG: 100, satiete: 60,
  origine: 'cuisine', statut,
});
const jourPlan: JourStocke = {
  date: AUJOURDHUI, ajustements: { desactives: [], mangeAilleurs: {}, passes: {} }, approvisionne: false,
  plan: {
    date: AUJOURDHUI, cibles: { cibleJourKcal: 1800, cibles: {}, ecartKcal: 0, modifie: false },
    repas: [repas('petit_dejeuner', 500, 'mange'), repas('dejeuner', 700), repas('diner', 650)], relachements: [], avertissements: [],
  } as PlanJour,
};

const bilan = (o: Partial<BilanSemaine> = {}): BilanSemaine => ({
  du: '2026-12-14', au: '2026-12-20', partiel: false, poids: { debutKg: 83, finKg: 82.6, ecartKg: -0.4 },
  repas: { commePrevu: 14, mangesAilleurs: 1, desactives: 0 }, ecarts: { petit: 1, moyen: 0, gros: 0 },
  fringales: { jours: 2, matin: 0, apres_midi: 1, soir: 2 }, proteines: { moyenneG: 118, joursAtteints: 5, jours: 7 },
  fibresMoyenneG: 25, cible: null,
  conseils: [{ code: 'fringales_soir', valeur: 3 }, { code: 'ecarts', valeur: 3 }, { code: 'pesee_ancienne' }], ...o,
});

const OPTIONS: VueProgres['optionsRythme'] = [
  { rythme: 0.25, kcal: 2100, limiteeParMb: false, autorise: true },
  { rythme: 0.5, kcal: 1800, limiteeParMb: false, autorise: true },
  { rythme: 0.75, kcal: 1500, limiteeParMb: true, autorise: false },
];

const progresSans = (o: Partial<VueProgres> = {}): VueProgres => ({
  aujourdhui: AUJOURDHUI, objectif: null, pesees: [], tendance: [], penteKgSemaine: null, cibleKcal: 2000, plancherKcal: 1500,
  ajustements: [], prochainControle: null, objectifProteinesG: 120, poidsActuelKg: 82.6, optionsRythme: OPTIONS,
  bilanPrecedent: null, bilanEnCours: bilan({ partiel: true, du: '2026-12-21', au: '2026-12-27', conseils: [] }), ...o,
});
const OBJECTIF: NonNullable<VueProgres['objectif']> = {
  poidsViseKg: 75, rythmeKgSemaine: 0.5, poidsDepartKg: 85, dateDepart: '2026-11-02', etat: 'actif', poidsActuelKg: 81.4,
  perduKg: 3.6, totalKg: 10, pourcent: 36, arriveeEstimee: '2027-05-15', rythmeEffectifKgSemaine: 0.5,
};
const peseesDe = (dates: string[]): Pesee[] => dates.map((date, i) => ({ date, poidsKg: 82 - i * 0.2 }));
const progresAvec = (o: Partial<VueProgres> = {}): VueProgres => progresSans({
  objectif: OBJECTIF, poidsActuelKg: 81.4, cibleKcal: 1900,
  pesees: peseesDe(['2026-12-01', '2026-12-14', '2026-12-19']), tendance: peseesDe(['2026-12-01', '2026-12-14', '2026-12-19']),
  ajustements: [{ date: '2026-12-14', ancienneKcal: 2000, nouvelleKcal: 1900, raison: 'lente', penteKgSemaine: -0.2, rythmeKgSemaine: 0.5 }],
  prochainControle: '2026-12-28', bilanPrecedent: bilan(), ...o,
});
const planDe = (progres?: VueProgres): ReponsePlan => ({ jours: [jourPlan], avertissements: [], achatsEnPlus: [], progres });

const REFERENCE = { recettes: new Map([['chili', { id: 'chili', nom: 'Chili de boeuf' }]]) } as unknown as ReferenceChargee;

function Hote({ plan, ouvrir = () => {}, surPlan }: { plan: ReponsePlan; ouvrir?: () => void; surPlan?: (p: ReponsePlan) => void }) {
  const [courant, setCourant] = useState(plan);
  return <Progres plan={courant} surPlan={(p) => { surPlan?.(p); setCourant(p); }} ouvrirAujourdhui={ouvrir} />;
}

let u: ReturnType<typeof userEvent.setup>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 21, 10, 0));
  u = userEvent.setup();
  appeler.mockReset();
  vi.mocked(chargerReference).mockResolvedValue(REFERENCE);
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

describe('Progrès', () => {
  it('sans objectif : la carte « Fixe ton objectif », ni barre ni bilan', () => {
    render(<Hote plan={planDe(progresSans())} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Progrès' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Fixe ton objectif' })).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByText(/Semaine en cours/)).not.toBeInTheDocument();
    expect(screen.getByText('Repères généraux, pas un avis médical.')).toBeInTheDocument();
  });

  it('plan gardé avant la mise à jour (sans progrès) : un état d\'attente, rien ne plante', () => {
    render(<Hote plan={planDe(undefined)} />);
    expect(screen.getByRole('heading', { name: 'Fixe ton objectif' })).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Me peser' })).not.toBeInTheDocument();
  });

  it('avec objectif : kg perdus, barre, arrivée, cible, dernier ajustement, mention', () => {
    render(<Hote plan={planDe(progresAvec())} />);
    expect(screen.getByText(/≈\s−3,6\skg sur 10\skg/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '36');
    expect(screen.getByText(/Arrivée estimée\s*≈\smi-mai/)).toBeInTheDocument();
    expect(screen.getByText(/Cible du jour\s*≈\s1\s900\skcal/)).toBeInTheDocument();
    expect(screen.getByText(/Tu perds ≈\s0,2\skg par semaine pour 0,5 prévu : cible baissée de 100\skcal\./)).toBeInTheDocument();
    expect(screen.getByText('Repères généraux, pas un avis médical.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Fixe ton objectif' })).not.toBeInTheDocument();
  });

  it('en tête, le résumé du jour (kcal, prochain repas) ouvre Aujourd\'hui', async () => {
    const ouvrir = vi.fn();
    render(<Hote plan={planDe(progresAvec())} ouvrir={ouvrir} />);
    const bouton = screen.getByRole('button', { name: /Aujourd'hui/ });
    expect(bouton).toHaveTextContent(/≈\s1\s850\skcal/);
    expect(await within(bouton).findByText(/Chili de boeuf/)).toBeInTheDocument();
    await u.click(bouton);
    expect(ouvrir).toHaveBeenCalledTimes(1);
  });

  it('objectif atteint : félicitations et « Passer en maintien » (objectif_fin)', async () => {
    const atteint = { ...OBJECTIF, etat: 'atteint' as const, pourcent: 100, arriveeEstimee: null, poidsActuelKg: 74.8 };
    const suivant = planDe(progresSans());
    appeler.mockResolvedValue(suivant);
    render(<Hote plan={planDe(progresAvec({ objectif: atteint }))} />);
    expect(screen.getByText(/Bravo/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Passer en maintien' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'objectif_fin' });
    expect(await screen.findByRole('heading', { name: 'Fixe ton objectif' })).toBeInTheDocument();
  });

  it('bilan : la semaine écoulée se déplie, la semaine en cours est partielle, deux conseils au plus', async () => {
    render(<Hote plan={planDe(progresAvec())} />);
    expect(screen.getByText(/Semaine en cours/)).toBeInTheDocument();
    expect(screen.getByText(/partielle/)).toBeInTheDocument();
    const resume = screen.getByText(/Semaine écoulée/);
    expect(resume.closest('details')).not.toHaveAttribute('open');
    await u.click(resume);
    expect(resume.closest('details')).toHaveAttribute('open');
    expect(screen.getByText(/Fringales le soir/)).toBeInTheDocument();
    expect(screen.getByText(/3 écarts/)).toBeInTheDocument();
    expect(screen.queryByText(/dernière pesée est ancienne/)).not.toBeInTheDocument();
  });

  it('sans bilan de la semaine écoulée : pas de bloc dépliable', () => {
    render(<Hote plan={planDe(progresAvec({ bilanPrecedent: null }))} />);
    expect(screen.queryByText(/Semaine écoulée/)).not.toBeInTheDocument();
  });
});

describe('Pesée', () => {
  it('« Me peser » : champ décimal, conseil, 29 refusé en local', async () => {
    render(<Hote plan={planDe(progresAvec())} />);
    await u.click(screen.getByRole('button', { name: 'Me peser' }));
    const champ = screen.getByLabelText(/Poids/);
    expect(champ).toHaveAttribute('inputmode', 'decimal');
    expect(screen.getByText('Le matin, à jeun, une fois par semaine suffit.')).toBeInTheDocument();
    await u.type(champ, '29');
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/entre 30 et 300/);
    expect(appeler).not.toHaveBeenCalled();
  });

  it('72,4 (virgule acceptée) envoie la pesée du jour, en deux tapotements après la saisie', async () => {
    const suivant = planDe(progresAvec({ poidsActuelKg: 72.4 }));
    appeler.mockResolvedValue(suivant);
    const surPlan = vi.fn();
    render(<Hote plan={planDe(progresAvec())} surPlan={surPlan} />);
    await u.click(screen.getByRole('button', { name: 'Me peser' }));
    await u.type(screen.getByLabelText(/Poids/), '72,4');
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'pesee', date: AUJOURDHUI, poidsKg: 72.4 });
    expect(surPlan).toHaveBeenCalledWith(suivant);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('hors ligne : « Il faut du réseau pour ça », rien n\'est envoyé', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    render(<Hote plan={planDe(progresAvec())} />);
    await u.click(screen.getByRole('button', { name: 'Me peser' }));
    await u.type(screen.getByLabelText(/Poids/), '72,4');
    expect(screen.getAllByText('Il faut du réseau pour ça').length).toBeGreaterThan(0);
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(appeler).not.toHaveBeenCalled();
  });

  it('une erreur du serveur est dite gentiment', async () => {
    appeler.mockRejectedValue(new ErreurApi(400, 'requete_invalide'));
    render(<Hote plan={planDe(progresAvec())} />);
    await u.click(screen.getByRole('button', { name: 'Me peser' }));
    await u.type(screen.getByLabelText(/Poids/), '72,4');
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('pesées des 7 derniers jours (J−6 à J, comme le serveur) : corriger remplace, supprimer envoie null', async () => {
    appeler.mockResolvedValue(planDe(progresAvec()));
    render(<Hote plan={planDe(progresAvec())} />);
    // 2026-12-19 est dans les 7 jours ; 2026-12-14 (J−7) non, le serveur la refuserait (jour_passe) ; 2026-12-01 non.
    expect(screen.getAllByRole('button', { name: /Corriger la pesée/ })).toHaveLength(1);
    await u.click(screen.getByRole('button', { name: /Corriger la pesée du .*19 décembre/ }));
    const champ = screen.getByLabelText(/Poids/);
    expect(champ).toHaveValue('81,6');
    await u.clear(champ);
    await u.type(champ, '81,2');
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'pesee', date: '2026-12-19', poidsKg: 81.2 });
    await u.click(screen.getByRole('button', { name: /Supprimer la pesée du .*19 décembre/ }));
    expect(appeler).toHaveBeenLastCalledWith({ action: 'pesee', date: '2026-12-19', poidsKg: null });
  });
});

describe('Objectif', () => {
  it('rythmes de optionsRythme, 0,5 par défaut, non autorisé désactivé, mention MB, cible avant/après, envoi', async () => {
    appeler.mockResolvedValue(planDe(progresAvec()));
    render(<Hote plan={planDe(progresSans())} />);
    await u.click(screen.getByRole('button', { name: 'Fixer mon objectif' }));
    const dialogue = screen.getByRole('dialog');
    const radios = within(dialogue).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(within(dialogue).getByRole('radio', { name: /0,5 kg par semaine/ })).toBeChecked();
    expect(within(dialogue).getByRole('radio', { name: /0,75 kg par semaine/ })).toBeDisabled();
    expect(within(dialogue).getByText(/limité par ton métabolisme de base/)).toBeInTheDocument();
    expect(within(dialogue).getByText('Repères généraux, pas un avis médical.')).toBeInTheDocument();
    expect(within(dialogue).getByText(/Cible actuelle\s*≈\s2\s000\skcal/)).toBeInTheDocument();
    expect(within(dialogue).getByText(/Cible proposée\s*≈\s1\s800\skcal/)).toBeInTheDocument();
    await u.click(within(dialogue).getByRole('radio', { name: /0,25 kg par semaine/ }));
    expect(within(dialogue).getByText(/Cible proposée\s*≈\s2\s100\skcal/)).toBeInTheDocument();
    await u.type(within(dialogue).getByLabelText(/Poids visé/), '75,5');
    await u.click(within(dialogue).getByRole('button', { name: 'Enregistrer' }));
    expect(appeler).toHaveBeenCalledWith({ action: 'objectif', poidsViseKg: 75.5, rythmeKgSemaine: 0.25 });
  });

  it('poids visé refusé en local : pas un nombre, deux décimales, hors 30–300, pas sous le poids actuel', async () => {
    render(<Hote plan={planDe(progresSans())} />);
    await u.click(screen.getByRole('button', { name: 'Fixer mon objectif' }));
    const champ = screen.getByLabelText(/Poids visé/);
    for (const saisie of ['abc', '75,55', '20', '310', '83', '82,6']) {
      await u.clear(champ);
      await u.type(champ, saisie);
      await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
      expect(screen.getByRole('alert'), saisie).toBeInTheDocument();
    }
    expect(appeler).not.toHaveBeenCalled();
  });

  it('refus du serveur : message aimable, la feuille reste ouverte', async () => {
    appeler.mockRejectedValue(new ErreurApi(400, 'requete_invalide'));
    render(<Hote plan={planDe(progresSans())} />);
    await u.click(screen.getByRole('button', { name: 'Fixer mon objectif' }));
    await u.type(screen.getByLabelText(/Poids visé/), '75');
    await u.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/objectif/i);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('« Changer mon objectif » reprend l\'objectif en cours', async () => {
    render(<Hote plan={planDe(progresAvec())} />);
    await u.click(screen.getByRole('button', { name: 'Changer mon objectif' }));
    expect(screen.getByLabelText(/Poids visé/)).toHaveValue('75');
    expect(screen.getByRole('radio', { name: /0,5 kg par semaine/ })).toBeChecked();
  });
});

describe('CourbePoids', () => {
  const dates = Array.from({ length: 15 }, (_, i) => ajouterJours('2026-09-14', 7 * i));
  const pesees = peseesDe(dates);
  const courbe = (o: Partial<Parameters<typeof CourbePoids>[0]> = {}) => (
    <CourbePoids pesees={pesees} tendance={pesees} objectif={OBJECTIF} aujourdhui={AUJOURDHUI} {...o} />
  );

  it('8 semaines par défaut : un point par pesée, la tendance, le rythme prévu en pointillés', () => {
    const { container } = render(courbe());
    expect(container.querySelectorAll('.courbe__point')).toHaveLength(9);
    expect(container.querySelectorAll('.courbe__tendance')).toHaveLength(1);
    const prevu = container.querySelector('.courbe__prevu');
    expect(prevu).not.toBeNull();
    expect(prevu).toHaveAttribute('stroke-dasharray');
    expect(screen.getByRole('img')).toHaveAccessibleName(/poids/i);
  });

  it('« Tout » affiche toute la période', async () => {
    const { container } = render(courbe());
    await u.click(screen.getByRole('button', { name: 'Tout' }));
    expect(container.querySelectorAll('.courbe__point')).toHaveLength(15);
    expect(screen.getByRole('button', { name: 'Tout' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('sans objectif, pas de ligne prévue', () => {
    const { container } = render(courbe({ objectif: null }));
    expect(container.querySelector('.courbe__prevu')).toBeNull();
  });

  it('aucune pesée : pas de SVG', () => {
    const { container } = render(courbe({ pesees: [], tendance: [] }));
    expect(container.querySelector('svg')).toBeNull();
  });
});
