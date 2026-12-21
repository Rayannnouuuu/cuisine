import { creerRng, REPARTITION_DEFAUT, verifierHorizon } from '@cuisine/core';
import { describe, expect, it } from 'vitest';
import { assurerHorizon, changerStatut, horizonEtHistorique } from '../src/cas-plan.ts';
import { appliquerReglages, changements, enregistrerRetour, validerSaisie } from '../src/cas-reglages.ts';
import type { Saisie } from '../src/cas-reglages.ts';
import { ErreurMetier } from '../src/etat.ts';
import type { EtatUtilisateur } from '../src/etat.ts';
import { etatVide, referenceReelle } from './donnees.ts';

const J0 = '2026-12-07';
const ref = referenceReelle();
const base = etatVide();
const saisieDe = (e: EtatUtilisateur): Saisie => structuredClone({ profil: e.profil, preferences: e.preferences, reglages: e.reglages });
const assure = (): EtatUtilisateur => assurerHorizon(etatVide(), ref, J0, creerRng(11)).etat;
const erreur = (f: () => unknown): ErreurMetier => {
  try { f(); } catch (e) { if (e instanceof ErreurMetier) return e; throw e; }
  throw new Error('aucune erreur');
};

describe('validerSaisie', () => {
  it('accepte la saisie par défaut', () => expect(validerSaisie(saisieDe(base), ref)).toEqual([]));

  it('refuse ce qui n\'est pas un objet', () => {
    expect(validerSaisie(null, ref)).not.toEqual([]);
    expect(validerSaisie({}, ref)).not.toEqual([]);
  });

  it('fuseau : nom IANA ou UTC seulement', () => {
    const s = saisieDe(base);
    for (const f of ['Mars/Olympus', '+01:00', '']) expect(validerSaisie({ ...s, reglages: { ...s.reglages, fuseau: f } }, ref), f).toHaveLength(1);
    for (const f of ['UTC', 'America/New_York']) expect(validerSaisie({ ...s, reglages: { ...s.reglages, fuseau: f } }, ref), f).toEqual([]);
  });

  it('heures au format HH:MM', () => {
    const s = saisieDe(base);
    for (const h of ['25:00', '7:30', '12:60', '07:30:00']) {
      expect(validerSaisie({ ...s, reglages: { ...s.reglages, heureNotification: h } }, ref), h).toHaveLength(1);
      expect(validerSaisie({ ...s, reglages: { ...s.reglages, heuresRepas: { ...s.reglages.heuresRepas, diner: h } } }, ref), h).toHaveLength(1);
    }
  });

  it('notificationsActives doit être un booléen', () => {
    const s = saisieDe(base);
    expect(validerSaisie({ ...s, reglages: { ...s.reglages, notificationsActives: 'true' } }, ref)).toHaveLength(1);
  });

  it('I-3 : listes d\'exclusion et de goûts — tableaux de chaînes, valeurs connues, un message par valeur inconnue', () => {
    const s = saisieDe(base);
    const avec = (preferences: Record<string, unknown>) => validerSaisie({ ...s, preferences: { ...s.preferences, ...preferences } }, ref);
    const { famillesExclues: _f, ...sansFamilles } = s.preferences;
    expect(avec({ famillesExclues: 'poisson' })).toEqual(['famillesExclues doit être une liste de chaînes']);
    expect(avec({ famillesExclues: ['noix'] })).toEqual(['famille exclue inconnue : noix']);
    expect(validerSaisie({ ...s, preferences: sansFamilles }, ref)).toEqual(['famillesExclues doit être une liste de chaînes']);
    expect(avec({ ingredientsExclus: ['cacahuetes-typo'] })).toEqual(['ingrédient exclu inconnu : cacahuetes-typo']);
    expect(avec({ ingredientsAimes: ['riz'] })).toEqual(['ingrédient aimé inconnu : riz']);
    expect(avec({ ingredientsExclus: [42], ingredientsAimes: null, cuisinesPreferees: 'italienne' })).toEqual([
      'ingredientsExclus doit être une liste de chaînes', 'ingredientsAimes doit être une liste de chaînes',
      'cuisinesPreferees doit être une liste de chaînes',
    ]);
    expect(avec({ famillesExclues: ['noix', 'poisson', 'gateau'], ingredientsExclus: ['x', 'riz_basmati', 'y'] })).toEqual([
      'famille exclue inconnue : noix', 'famille exclue inconnue : gateau', 'ingrédient exclu inconnu : x', 'ingrédient exclu inconnu : y',
    ]);
    expect(avec({ famillesExclues: ['soja', 'arachide'], ingredientsExclus: ['riz_basmati'], ingredientsAimes: ['pomme'], cuisinesPreferees: ['italienne'] }))
      .toEqual([]);
  });

  it('cibleManuelleKcal: null vaut « pas de cible manuelle »', () => {
    const s = saisieDe(base);
    expect(validerSaisie({ ...s, profil: { ...s.profil, cibleManuelleKcal: null } }, ref)).toEqual([]);
  });

  it('deficitPct : absent ou de 5 à 20', () => {
    const s = saisieDe(base);
    const avec = (deficitPct: unknown) => validerSaisie({ ...s, profil: { ...s.profil, objectif: 'perte', deficitPct } }, ref);
    expect(validerSaisie({ ...s, profil: { ...s.profil, objectif: 'perte' } }, ref)).toEqual([]);
    for (const d of [5, 15, 20]) expect(avec(d), String(d)).toEqual([]);
    for (const d of [4, 21, '15', Number.NaN]) expect(avec(d), String(d)).toEqual(['deficitPct doit être entre 5 et 20']);
  });

  it('varieteJoursFavori : entier, au moins 1', () => {
    const s = saisieDe(base);
    const avec = (varieteJoursFavori: unknown) => validerSaisie({ ...s, preferences: { ...s.preferences, varieteJoursFavori } }, ref);
    for (const v of [1, 4]) expect(avec(v), String(v)).toEqual([]);
    for (const v of [0, 1.5, '4', undefined]) expect(avec(v), String(v)).toEqual(['varieteJoursFavori doit être au moins 1']);
  });

  it('restes.actif doit être un booléen', () => {
    const s = saisieDe(base);
    const avec = (actif: unknown) => validerSaisie({ ...s, preferences: { ...s.preferences, restes: { ...s.preferences.restes, actif } } }, ref);
    for (const a of [true, false]) expect(avec(a), String(a)).toEqual([]);
    for (const a of ['oui', 1, undefined]) expect(avec(a), String(a)).toEqual(['restes.actif doit être un booléen']);
  });

  it('budgetSemaineEur : absent, ou nombre de 10 à 1 000', () => {
    const s = saisieDe(base);
    const avec = (budgetSemaineEur: unknown) => validerSaisie({ ...s, profil: { ...s.profil, budgetSemaineEur } }, ref);
    expect(validerSaisie(s, ref)).toEqual([]);
    for (const b of [10, 70, 62.5, 1000]) expect(avec(b), String(b)).toEqual([]);
    for (const b of [9.99, 1000.01, 0, -70, null, '70', Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(avec(b), String(b)).toEqual(['budgetSemaineEur doit être entre 10 et 1000']);
    }
  });

  it('nouveaux contrôles : un message par problème', () => {
    const s = saisieDe(base);
    expect(validerSaisie({
      ...s,
      profil: { ...s.profil, objectif: 'perte', deficitPct: 21 },
      preferences: { ...s.preferences, varieteJoursFavori: 0, restes: { ...s.preferences.restes, actif: 'oui' } },
    }, ref)).toEqual(['deficitPct doit être entre 5 et 20', 'restes.actif doit être un booléen', 'varieteJoursFavori doit être au moins 1']);
  });
});

describe('appliquerReglages', () => {
  it('premier lancement planifie la semaine de courses', () => {
    const r = appliquerReglages(null, ref, J0, saisieDe(base), creerRng(1));
    expect(r.etat.version).toBe(0);
    expect(r.etat.jours).toHaveLength(7);
    expect(r.etat.retours).toEqual([]);
    expect(r.etat.listeOuverte).toBeNull();
  });

  it('saisie invalide : un message par problème, état inchangé', () => {
    const etat = assure();
    const s = saisieDe(etat);
    const cas: Saisie[] = [
      { ...s, profil: { ...s.profil, repartition: { ...REPARTITION_DEFAUT, diner: 50 } } },
      { ...s, reglages: { ...s.reglages, horizonJours: 0 } },
      { ...s, reglages: { ...s.reglages, horizonJours: 8 } },
      { ...s, reglages: { ...s.reglages, heureNotification: '25:00' } },
      { ...s, reglages: { ...s.reglages, fuseau: 'Mars/Olympus' } },
      { ...s, profil: { ...s.profil, cibleManuelleKcal: 1000 } },
      { ...s, preferences: { ...s.preferences, restes: { ...s.preferences.restes, portionsParCuisson: 5 } } },
    ];
    for (const c of cas) {
      const e = erreur(() => appliquerReglages(etat, ref, J0, c, creerRng(2)));
      expect(e.code).toBe('reglages_invalides');
      expect(e.details).toHaveLength(1);
    }
    const tout: Saisie = {
      profil: { ...s.profil, repartition: { ...REPARTITION_DEFAUT, diner: 50 }, cibleManuelleKcal: 1000 },
      preferences: { ...s.preferences, restes: { ...s.preferences.restes, portionsParCuisson: 5 } },
      reglages: { ...s.reglages, horizonJours: 8, heureNotification: '25:00', fuseau: 'Mars/Olympus' },
    };
    const e = erreur(() => appliquerReglages(etat, ref, J0, tout, creerRng(2)));
    expect(e.details).toHaveLength(6);
    expect(etat).toEqual(assure());
  });

  it('I-3 : liste d\'exclusion invalide → reglages_invalides, rien n\'est appliqué', () => {
    const etat = assure();
    const s = saisieDe(etat);
    const { famillesExclues: _f, ...sansFamilles } = s.preferences;
    const cas = [
      { ...s.preferences, famillesExclues: 'poisson' },
      { ...s.preferences, famillesExclues: ['noix'] },
      sansFamilles,
      { ...s.preferences, ingredientsExclus: ['cacahuetes-typo'] },
    ];
    for (const preferences of cas) {
      const e = erreur(() => appliquerReglages(etat, ref, J0, { ...s, preferences } as unknown as Saisie, creerRng(2)));
      expect(e.code).toBe('reglages_invalides');
      expect(e.details).toHaveLength(1);
    }
    expect(etat).toEqual(assure());
  });

  it('cibleManuelleKcal: null est accepté et le profil enregistré n\'a pas la clé', () => {
    const etat = assure();
    const s = saisieDe(etat);
    const r = appliquerReglages(etat, ref, J0, { ...s, profil: { ...s.profil, cibleManuelleKcal: null } } as unknown as Saisie, creerRng(2));
    expect('cibleManuelleKcal' in r.etat.profil).toBe(false);
    expect(r.etat.profil).toEqual(etat.profil);
    expect(r.etat.jours).toEqual(etat.jours);
    const premier = appliquerReglages(null, ref, J0, { ...s, profil: { ...s.profil, cibleManuelleKcal: null } } as unknown as Saisie, creerRng(2));
    expect('cibleManuelleKcal' in premier.etat.profil).toBe(false);
  });

  it('budgets : jours non approvisionnés replanifiés, approvisionnés inchangés', () => {
    const e0 = assure();
    const etat: EtatUtilisateur = { ...e0, jours: e0.jours.map((j, i) => (i === 0 ? { ...j, approvisionne: true } : j)) };
    const s = saisieDe(etat);
    const bas = { petit_dejeuner: 0.5, dejeuner: 1, collation: 0.3, diner: 1 };
    const r = appliquerReglages(etat, ref, J0, { ...s, profil: { ...s.profil, budgets: bas } }, creerRng(3));
    expect(r.etat.profil.budgets).toEqual(bas);
    expect(r.etat.jours[0]!.plan).toBe(etat.jours[0]!.plan);
    expect(r.etat.jours.slice(1).some((j, i) => j.plan !== etat.jours[i + 1]!.plan)).toBe(true);
  });

  it('budgetSemaineEur : enregistré tel quel, jours non approvisionnés replanifiés, approvisionnés inchangés', () => {
    const e0 = assure();
    const etat: EtatUtilisateur = { ...e0, jours: e0.jours.map((j, i) => (i === 0 ? { ...j, approvisionne: true } : j)) };
    const s = saisieDe(etat);
    const r = appliquerReglages(etat, ref, J0, { ...s, profil: { ...s.profil, budgetSemaineEur: 25 } }, creerRng(3));
    expect(r.etat.profil).toEqual({ ...etat.profil, budgetSemaineEur: 25 });
    expect(r.etat.jours[0]!.plan).toBe(etat.jours[0]!.plan);
    expect(r.etat.jours.slice(1).some((j, i) => j.plan !== etat.jours[i + 1]!.plan)).toBe(true);
    const { h, historique } = horizonEtHistorique(r.etat, J0);
    expect(verifierHorizon(h, historique)).toEqual([]);
  });

  it('budgetSemaineEur seul : changement de budgets (jours approvisionnés inchangés), pas de cibles', () => {
    const etat = assure();
    const s = saisieDe(etat);
    expect(changements(etat, { ...s, profil: { ...s.profil, budgetSemaineEur: 60 } })).toEqual(['budgets']);
    const avec: EtatUtilisateur = { ...etat, profil: { ...etat.profil, budgetSemaineEur: 60 } };
    expect(changements(avec, { ...s, profil: { ...s.profil, budgetSemaineEur: 70 } })).toEqual(['budgets']);
    expect(changements(etat, { ...s, profil: { ...s.profil, poidsKg: s.profil.poidsKg + 5 } })).toEqual(['cibles']);
  });

  it('budget de la semaine trop bas sur un état existant : un seul budget_semaine_depasse', () => {
    const etat = assure();
    const s = saisieDe(etat);
    const r = appliquerReglages(etat, ref, J0, { ...s, profil: { ...s.profil, budgetSemaineEur: 10 } }, creerRng(3), () => creerRng(3));
    expect(r.avertissements.filter((a) => a.startsWith('budget_semaine_depasse:'))).toHaveLength(1);
    expect(new Set(r.avertissements).size).toBe(r.avertissements.length);
  });

  it('premier lancement avec un budget de la semaine trop bas : plan complet et budget_semaine_depasse', () => {
    const s = saisieDe(base);
    const r = appliquerReglages(null, ref, J0, { ...s, profil: { ...s.profil, budgetSemaineEur: 10 } }, creerRng(1), () => creerRng(1));
    expect(r.etat.jours).toHaveLength(7);
    expect(r.avertissements.filter((a) => a.startsWith('budget_semaine_depasse:'))).toHaveLength(1);
  });

  it('goûts seuls : jours inchangés', () => {
    const etat = assure();
    const s = saisieDe(etat);
    const r = appliquerReglages(etat, ref, J0, { ...s, preferences: { ...s.preferences, ingredientsAimes: ['riz_basmati'], varieteJours: 5 } }, creerRng(3));
    expect(r.etat.preferences.varieteJours).toBe(5);
    expect(r.etat.jours).toEqual(etat.jours);
    r.etat.jours.forEach((j, i) => expect(j).toBe(etat.jours[i]));
  });

  it('horizon réduit avec recalcul : aucun jour stocké n\'est laissé incohérent', () => {
    const e = etatVide();
    const etat = assurerHorizon({ ...e, reglages: { ...e.reglages, horizonJours: 7 } }, ref, J0, creerRng(11)).etat;
    const s = saisieDe(etat);
    const bas = { petit_dejeuner: 0.5, dejeuner: 1, collation: 0.3, diner: 1 };
    const r = appliquerReglages(etat, ref, J0, {
      ...s, profil: { ...s.profil, budgets: bas }, reglages: { ...s.reglages, horizonJours: 3 },
    }, creerRng(3));
    expect(r.etat.jours).toHaveLength(7);
    const { h, historique } = horizonEtHistorique(r.etat, J0);
    expect(h.jours).toHaveLength(7);
    expect(verifierHorizon(h, historique)).toEqual([]);
  });

  it('I-1 : un reste mangé ailleurs survit au recalcul, et son statut se change encore ensuite', () => {
    const e0 = assure();
    const tous = e0.jours.flatMap((j) => j.plan.repas);
    const reste = tous.find((m) => m.origine === 'reste' && m.date > J0)!;
    expect(tous.find((m) => m.preparationId === reste.preparationId && m.origine === 'cuisine')?.statut).toBe('prevu');
    const ailleurs = changerStatut(e0, ref, J0, reste.date, reste.creneau, 'mange_ailleurs', 900, creerRng(2), new Date('2026-12-07T06:00:00Z')).etat;
    const s = saisieDe(ailleurs);
    const r = appliquerReglages(ailleurs, ref, J0, { ...s, profil: { ...s.profil, budgets: { ...s.profil.budgets, diner: 4 } } }, creerRng(3));
    // avant I-1 : 409 repas_absent, la déclaration « mangé ailleurs » était irréversible
    const apres = changerStatut(r.etat, ref, J0, reste.date, reste.creneau, 'mange', undefined, creerRng(4), new Date('2026-12-07T06:00:00Z')).etat;
    expect(r.etat.jours.find((j) => j.date === reste.date)!.plan.repas.find((m) => m.creneau === reste.creneau)?.statut)
      .toBe('mange_ailleurs');
    const jour = apres.jours.find((j) => j.date === reste.date)!;
    expect(jour.plan.repas.find((m) => m.creneau === reste.creneau)?.statut).toBe('mange');
    expect(jour.ajustements.mangeAilleurs).toEqual({});
    const { h, historique } = horizonEtHistorique(apres, J0);
    expect(verifierHorizon(h, historique)).toEqual([]);
  });

  describe('objectif de poids', () => {
    const OBJECTIF = { poidsViseKg: 72, rythmeKgSemaine: 0.5 as const, poidsDepartKg: 80, dateDepart: '2026-11-30' };
    const avecObjectif = (): EtatUtilisateur => {
      const e = etatVide({ ...base.profil, objectif: 'perte', cibleManuelleKcal: 2210, objectifPoids: OBJECTIF });
      return assurerHorizon(e, ref, J0, creerRng(11)).etat;
    };

    it('saisie sans objectifPoids (ancienne appli) : l\'objectif enregistré est conservé', () => {
      const etat = avecObjectif();
      const { objectifPoids: _o, ...sans } = etat.profil;
      const r = appliquerReglages(etat, ref, J0, { ...saisieDe(etat), profil: { ...sans, budgets: { ...sans.budgets, diner: 6 } } }, creerRng(3));
      expect(r.etat.profil.objectifPoids).toEqual(OBJECTIF);
      expect(r.etat.profil.budgets.diner).toBe(6);
      expect(r.etat.ajustementsCible).toEqual([]);
    });

    it('saisie avec un autre objectifPoids : ignoré ; aucun nouvel état ne prend celui de la saisie', () => {
      const etat = avecObjectif();
      const s = saisieDe(etat);
      const autre = { ...OBJECTIF, poidsViseKg: 60 };
      const r = appliquerReglages(etat, ref, J0, { ...s, profil: { ...s.profil, objectifPoids: autre } }, creerRng(3));
      expect(r.etat.profil.objectifPoids).toEqual(OBJECTIF);
      expect(r.etat.jours).toEqual(etat.jours);
      const premier = appliquerReglages(null, ref, J0, { ...s, profil: { ...s.profil, objectifPoids: autre } }, creerRng(3));
      expect(premier.etat.profil.objectifPoids).toBeUndefined();
      expect([premier.etat.pesees, premier.etat.fringales, premier.etat.ecarts, premier.etat.ajustementsCible]).toEqual([[], [], [], []]);
    });

    it('objectif actif et cibleManuelleKcal changée → ajustement manuel', () => {
      const etat = avecObjectif();
      const s = saisieDe(etat);
      const r = appliquerReglages(etat, ref, J0, { ...s, profil: { ...s.profil, cibleManuelleKcal: 2000 } }, creerRng(3));
      expect(r.etat.ajustementsCible).toEqual([{
        date: J0, ancienneKcal: 2210, nouvelleKcal: 2000, raison: 'manuel', penteKgSemaine: null, rythmeKgSemaine: 0.5,
      }]);
      expect(r.etat.jours.filter((j) => !j.approvisionne).every((j) => j.plan.cibles.cibleJourKcal === 2000)).toBe(true);
    });

    it('sans objectif : cibleManuelleKcal changée sans ajustement', () => {
      const etat = assure();
      const s = saisieDe(etat);
      const r = appliquerReglages(etat, ref, J0, { ...s, profil: { ...s.profil, cibleManuelleKcal: 2000 } }, creerRng(3));
      expect(r.etat.profil.cibleManuelleKcal).toBe(2000);
      expect(r.etat.ajustementsCible).toEqual([]);
    });
  });

  it('horizon plus long, mais pas plus que la semaine de courses : rien à planifier', () => {
    const etat = assure();
    const s = saisieDe(etat);
    const r = appliquerReglages(etat, ref, J0, { ...s, reglages: { ...s.reglages, horizonJours: 6 } }, creerRng(3));
    expect(r.etat.jours).toHaveLength(7);
    expect(r.etat.jours).toEqual(etat.jours);
  });
});

describe('enregistrerRetour', () => {
  it('retour like : seul le retour est ajouté', () => {
    const etat = assure();
    const id = etat.jours[1]!.plan.repas[0]!.recetteId;
    const r = enregistrerRetour(etat, ref, J0, { recetteId: id, type: 'like' }, creerRng(1));
    expect(r.etat.retours).toEqual([{ recetteId: id, date: J0, type: 'like' }]);
    expect(r.etat.jours).toEqual(etat.jours);
  });

  it('recette inconnue : requete_invalide, avec la raison', () => {
    const e = erreur(() => enregistrerRetour(assure(), ref, J0, { recetteId: 'nope', type: 'like' }, creerRng(1)));
    expect(e.code).toBe('requete_invalide');
    expect(e.details).toEqual(['recette inconnue : nope']);
  });

  it('retour retrait_exclusion accepté : enregistré, aucun jour recalculé', () => {
    const etat = assure();
    const id = etat.jours[1]!.plan.repas.find((m) => m.origine === 'cuisine')!.recetteId;
    const exclu = enregistrerRetour(etat, ref, J0, { recetteId: id, type: 'exclusion' }, creerRng(4)).etat;
    const r = enregistrerRetour(exclu, ref, J0, { recetteId: id, type: 'retrait_exclusion' }, creerRng(5));
    expect(r.etat.retours.at(-1)).toEqual({ recetteId: id, date: J0, type: 'retrait_exclusion' });
    expect(r.etat.jours).toEqual(exclu.jours);
    expect(r.avertissements).toEqual([]);
    expect(r.achatsEnPlus).toEqual([]);
  });

  it('retour exclusion : la recette disparaît des jours à venir', () => {
    const etat = assure();
    const id = etat.jours[1]!.plan.repas.find((m) => m.origine === 'cuisine')!.recetteId;
    const r = enregistrerRetour(etat, ref, J0, { recetteId: id, type: 'exclusion' }, creerRng(4));
    expect(r.etat.retours.at(-1)).toEqual({ recetteId: id, date: J0, type: 'exclusion' });
    for (const j of r.etat.jours.filter((x) => !x.approvisionne)) {
      expect(j.plan.repas.some((m) => m.recetteId === id && m.statut === 'prevu')).toBe(false);
    }
  });
});
