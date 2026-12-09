import { describe, expect, it } from 'vitest';
import { kcal } from '../src/affichage.ts';
import { classerErreurs, SAISIE_DEFAUT, verifierFormulaire, versFormulaire, versSaisie } from '../src/reglages.ts';
import type { Formulaire } from '../src/reglages.ts';

describe('classerErreurs : tout en français, sans identifiant technique', () => {
  it('cible sous le métabolisme de base', () => {
    const { parCle } = classerErreurs(['cibleManuelleKcal : cible inférieure au métabolisme de base (1780 kcal)']);
    expect(parCle.cible?.[0]).toBe(`Ta cible doit être au moins égale à ton métabolisme de base (${kcal(1780)}).`);
  });
  it('cible sans nombre lisible', () => {
    expect(classerErreurs(['cibleManuelleKcal : cible non numérique']).parCle.cible?.[0])
      .toBe('Indique une cible en kcal, ou laisse le champ vide.');
  });
  it('budget, heure, fuseau', () => {
    expect(classerErreurs(['budgetSemaineEur doit être entre 10 et 1000']).parCle.budgets?.[0])
      .toMatch(/^Le budget courses par semaine doit être compris entre 10 et 1\s000\s€\.$/);
    expect(classerErreurs(['heureNotification doit être au format HH:MM (00:00 à 23:59)']).parCle.heures).toEqual(['Choisis une heure valide.']);
    expect(classerErreurs(['heure du repas diner doit être au format HH:MM']).parCle.heures).toEqual(['Choisis une heure valide.']);
    expect(classerErreurs(['fuseau inconnu : Mars/Olympus (nom IANA attendu)']).parCle.heures).toEqual(['Fuseau horaire inconnu.']);
  });
  it('autres raisons du serveur : aucun nom de champ ni soulignement', () => {
    const brut = [
      'famille exclue inconnue : lait_vache', 'ingrédient exclu inconnu : riz_x', 'régime inconnu : x', 'matériel inconnu : y',
      'temps semaine petit_dejeuner : valeur négative ou absente', 'joursDejeunerEmporte : jours entre 0 et 6',
      'répartition : la somme des parts vaut 90', 'horizonJours doit être entre 1 et 7', 'varieteJours doit être au moins 1',
      'portionsParCuisson doit être entre 2 et 4', 'inconnu_total',
    ];
    const { parCle, autres } = classerErreurs(brut);
    const texte = [...Object.values(parCle).flat(), ...autres].join(' | ');
    expect(texte).not.toMatch(/_|[a-z][A-Z]/);
    expect(autres.length + Object.keys(parCle).length).toBeGreaterThan(0);
  });
});

/** Messages avec leurs espaces insécables (avant « % », « € ») ramenés à des espaces simples. */
const simples = (l: string[] | undefined): string[] | undefined => l?.map((m) => m.replace(/\s/g, ' '));

describe('classerErreurs : réglages complets', () => {
  it('un budget par repas (caché) donne le message général, pas une erreur sous le budget de la semaine', () => {
    const { parCle, autres } = classerErreurs(['budget dejeuner : valeur négative ou absente']);
    expect(parCle.budgets).toBeUndefined();
    expect(autres).toEqual(["Une valeur n'est pas valide. Vérifie tes réglages."]);
  });
  it('répartition : somme, plafond de 45 %, part illisible', () => {
    expect(simples(classerErreurs(['répartition : la somme des parts vaut 95, attendu 100']).parCle.repartition)).toEqual(['La somme doit faire 100 %.']);
    expect(simples(classerErreurs(['répartition : dejeuner dépasse 45 %']).parCle.repartition)).toEqual(['45 % au plus par repas.']);
    expect(classerErreurs(['répartition : part invalide pour diner']).parCle.repartition?.[0]).toMatch(/Indique une part en\s%/);
    expect(classerErreurs(['répartition : la somme des parts vaut 95, attendu 100']).parCle.profil).toBeUndefined();
  });
  it('rythme, restes, variété : chacun sous son champ', () => {
    const { parCle, autres } = classerErreurs([
      'deficitPct doit être entre 5 et 20', 'restes.actif doit être un booléen', 'portionsParCuisson doit être entre 2 et 4',
      'conservationMaxJours doit être entre 1 et 3', 'varieteJours doit être au moins 1', 'varieteJoursFavori doit être au moins 1',
    ]);
    expect(autres).toEqual([]);
    expect(simples(parCle.rythme)).toEqual(['Le rythme de perte doit être compris entre 5 et 20 %.']);
    expect(parCle.restes).toEqual(['Vérifie tes réglages de restes.']);
    expect(parCle.portions).toEqual(['Indique entre 2 et 4 portions par cuisson.']);
    expect(parCle.conservation).toEqual(['Les restes se gardent de 1 à 3 jours.']);
    expect(parCle.varieteJours).toEqual(['Indique au moins 1 jour avant de revoir un plat.']);
    expect(parCle.varieteFavori).toEqual(['Indique au moins 1 jour avant de revoir un favori.']);
  });
});

describe('versFormulaire et versSaisie : réglages complets', () => {
  const ancien = { ...SAISIE_DEFAUT, profil: { ...SAISIE_DEFAUT.profil } };
  delete ancien.profil.budgetSemaineEur;

  it('un profil sans budget de la semaine ni rythme : budget vide, rythme à 15 %', () => {
    const f = versFormulaire(ancien);
    expect(f.budgetSemaine).toBe('');
    expect(f.deficitPct).toBe('15');
    expect(f.repartition).toEqual({ petit_dejeuner: '25', dejeuner: '35', collation: '10', diner: '30' });
    expect(f).toMatchObject({ restesActif: true, portionsParCuisson: '2', conservationMaxJours: '3', varieteJours: '7', varieteJoursFavori: '4' });
  });

  it('la saisie porte le budget de la semaine, le rythme, la répartition, les restes et la variété saisis', () => {
    const f: Formulaire = {
      ...versFormulaire(SAISIE_DEFAUT), objectif: 'perte', budgetSemaine: '62,5', deficitPct: '10',
      repartition: { petit_dejeuner: '0', dejeuner: '40', collation: '20', diner: '40' },
      restesActif: false, portionsParCuisson: '3', conservationMaxJours: '2', varieteJours: '5', varieteJoursFavori: '3',
    };
    const s = versSaisie(f);
    expect(s.profil).toMatchObject({
      objectif: 'perte', budgetSemaineEur: 62.5, deficitPct: 10,
      repartition: { petit_dejeuner: 0, dejeuner: 40, collation: 20, diner: 40 },
      budgets: { petit_dejeuner: 5, dejeuner: 5, collation: 5, diner: 5 }, // gardés tels quels : le serveur les exige
    });
    expect(s.preferences).toMatchObject({
      restes: { actif: false, portionsParCuisson: 3, conservationMaxJours: 2 }, varieteJours: 5, varieteJoursFavori: 3,
    });
    expect(s.reglages).toMatchObject({ fuseau: 'Europe/Paris', horizonJours: 4 });
  });

  it('les budgets par repas enregistrés repartent inchangés', () => {
    const avec = { ...SAISIE_DEFAUT, profil: { ...SAISIE_DEFAUT.profil, budgets: { petit_dejeuner: 0, dejeuner: 9, collation: 3, diner: 8 } } };
    expect(versSaisie(versFormulaire(avec)).profil.budgets).toEqual({ petit_dejeuner: 0, dejeuner: 9, collation: 3, diner: 8 });
  });

  it("hors objectif « perdre », un rythme illisible n'est pas envoyé ; un rythme valable est gardé", () => {
    const f = versFormulaire(SAISIE_DEFAUT);
    expect(versSaisie({ ...f, objectif: 'maintien', deficitPct: '4' }).profil).not.toHaveProperty('deficitPct');
    expect(versSaisie({ ...f, objectif: 'maintien', deficitPct: '12' }).profil.deficitPct).toBe(12);
  });
});

describe('verifierFormulaire : contrôles faits avant tout envoi', () => {
  const base = (): Formulaire => versFormulaire(SAISIE_DEFAUT);
  const avec = (p: Partial<Formulaire>) => verifierFormulaire({ ...base(), ...p });

  it('les valeurs par défaut passent', () => {
    expect(verifierFormulaire(base())).toEqual({});
  });

  it('budget de la semaine : de 10 à 1 000 €, virgule comprise', () => {
    for (const ok of ['10', '1000', '62,5']) expect(avec({ budgetSemaine: ok })).toEqual({});
    for (const ko of ['9', '9,99', '1001', '', 'abc']) expect(avec({ budgetSemaine: ko }).budgets?.[0], ko).toMatch(/entre 10 et 1\s000/);
  });

  it('répartition : somme de 100, 45 % au plus par repas, 0 % accepté', () => {
    const r = (petit_dejeuner: string, dejeuner: string, collation: string, diner: string) => ({ petit_dejeuner, dejeuner, collation, diner });
    expect(simples(avec({ repartition: r('20', '35', '10', '30') }).repartition)).toEqual(['La somme doit faire 100 %.']);
    expect(simples(avec({ repartition: r('10', '50', '10', '30') }).repartition)).toEqual(['45 % au plus par repas.']);
    expect(simples(avec({ repartition: r('10', '50', '10', '20') }).repartition)).toEqual(['45 % au plus par repas.', 'La somme doit faire 100 %.']);
    expect(avec({ repartition: r('0', '45', '10', '45') })).toEqual({});
    expect(avec({ repartition: r('', '45', '10', '45') }).repartition?.[0]).toMatch(/Indique une part en\s%/);
    expect(avec({ repartition: r('-5', '45', '15', '45') }).repartition?.[0]).toMatch(/Indique une part en\s%/);
  });

  it('rythme : de 5 à 20 %, contrôlé seulement si l\'objectif est de perdre', () => {
    expect(simples(avec({ objectif: 'perte', deficitPct: '4' }).rythme)).toEqual(['Le rythme de perte doit être compris entre 5 et 20 %.']);
    expect(avec({ objectif: 'perte', deficitPct: '21' }).rythme).toHaveLength(1);
    expect(avec({ objectif: 'perte', deficitPct: '5' })).toEqual({});
    expect(avec({ objectif: 'maintien', deficitPct: '4' })).toEqual({});
  });

  it('restes : 2 à 4 portions, 1 à 3 jours, en nombres entiers', () => {
    for (const ko of ['1', '5', '2,5', '']) expect(avec({ portionsParCuisson: ko }).portions, ko).toHaveLength(1);
    for (const ko of ['0', '4', '1,5']) expect(avec({ conservationMaxJours: ko }).conservation, ko).toHaveLength(1);
    expect(avec({ portionsParCuisson: '4', conservationMaxJours: '1' })).toEqual({});
  });

  it('variété : au moins 1 jour, pour un plat comme pour un favori', () => {
    expect(avec({ varieteJours: '0' }).varieteJours).toHaveLength(1);
    expect(avec({ varieteJoursFavori: '0' }).varieteFavori).toHaveLength(1);
    expect(avec({ varieteJours: '1', varieteJoursFavori: '1' })).toEqual({});
  });
});
