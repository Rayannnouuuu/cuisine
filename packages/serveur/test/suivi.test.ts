import { ajouterJours, besoinCalorique, cibleDepart, creerRng, decisionCible, plancherKcal, serieTendance } from '@cuisine/core';
import type { AjustementCible, Pesee, Profil } from '@cuisine/core';
import { describe, expect, it } from 'vitest';
import { PROFIL_A } from '../../../scripts/profils.ts';
import { assurerHorizon } from '../src/cas-plan.ts';
import {
  ajouterEcart, annulerEcart, controlerCible, enregistrerPesee, fixerObjectif, repondreFringale, terminerObjectif, vueSuivi,
} from '../src/cas-suivi.ts';
import { differences } from '../src/differences.ts';
import { ErreurMetier } from '../src/etat.ts';
import type { EtatUtilisateur } from '../src/etat.ts';
import { etatVide, referenceReelle } from './donnees.ts';

const L = '2026-12-07'; // un lundi
const ref = referenceReelle();
const erreur = (f: () => unknown): ErreurMetier => {
  try { f(); } catch (e) { if (e instanceof ErreurMetier) return e; throw e; }
  throw new Error('aucune erreur');
};
const recettes = (e: EtatUtilisateur, date: string) =>
  e.jours.find((j) => j.date === date)!.plan.repas.map((m) => `${m.creneau}:${m.recetteId}`);
/** État planifié à L, les deux premiers jours approvisionnés. */
const planifie = (e: EtatUtilisateur, aujourdhui = L): EtatUtilisateur => {
  const etat = assurerHorizon(e, ref, aujourdhui, creerRng(11)).etat;
  return { ...etat, jours: etat.jours.map((j, i) => (i < 2 ? { ...j, approvisionne: true } : j)) };
};

describe('enregistrerPesee', () => {
  const etat = etatVide();

  it('aujourd\'hui et J−6 acceptés ; J−7 → jour_passe ; demain → requete_invalide', () => {
    expect(enregistrerPesee(etat, L, L, 80).etat.pesees).toEqual([{ date: L, poidsKg: 80 }]);
    expect(enregistrerPesee(etat, L, ajouterJours(L, -6), 80).etat.pesees).toEqual([{ date: ajouterJours(L, -6), poidsKg: 80 }]);
    expect(erreur(() => enregistrerPesee(etat, L, ajouterJours(L, -7), 80)).code).toBe('jour_passe');
    expect(erreur(() => enregistrerPesee(etat, L, ajouterJours(L, 1), 80)).code).toBe('requete_invalide');
  });

  it('de 30 à 300 kg, arrondie à une décimale', () => {
    for (const p of [29.9, 300.1, Number.NaN]) expect(erreur(() => enregistrerPesee(etat, L, L, p)).code, String(p)).toBe('requete_invalide');
    expect(enregistrerPesee(etat, L, L, 72.46).etat.pesees).toEqual([{ date: L, poidsKg: 72.5 }]);
    expect(enregistrerPesee(etat, L, L, 30).etat.pesees).toEqual([{ date: L, poidsKg: 30 }]);
    expect(enregistrerPesee(etat, L, L, 300).etat.pesees).toEqual([{ date: L, poidsKg: 300 }]);
  });

  it('deux pesées le même jour → une seule ligne, la dernière ; null supprime ; le profil ne change pas', () => {
    const avec: EtatUtilisateur = { ...etat, pesees: [{ date: ajouterJours(L, -3), poidsKg: 81 }] };
    const deux = enregistrerPesee(enregistrerPesee(avec, L, L, 80).etat, L, L, 79.8).etat;
    expect(deux.pesees).toEqual([{ date: ajouterJours(L, -3), poidsKg: 81 }, { date: L, poidsKg: 79.8 }]);
    expect(deux.profil).toEqual(etat.profil);
    const corrigee = enregistrerPesee(deux, L, ajouterJours(L, -3), 80.6).etat;
    expect(corrigee.pesees).toEqual([{ date: ajouterJours(L, -3), poidsKg: 80.6 }, { date: L, poidsKg: 79.8 }]);
    const supprimee = enregistrerPesee(corrigee, L, ajouterJours(L, -3), null).etat;
    expect(supprimee.pesees).toEqual([{ date: L, poidsKg: 79.8 }]);
    expect(differences(corrigee, supprimee).peseesSupprimees).toEqual([ajouterJours(L, -3)]);
  });
});

describe('repondreFringale', () => {
  const etat = etatVide();

  it('aujourd\'hui et hier acceptés ; avant-hier → jour_passe ; demain → requete_invalide', () => {
    expect(repondreFringale(etat, L, L, ['soir']).etat.fringales).toEqual([{ date: L, moments: ['soir'] }]);
    expect(repondreFringale(etat, L, ajouterJours(L, -1), ['matin']).etat.fringales).toEqual([{ date: ajouterJours(L, -1), moments: ['matin'] }]);
    expect(erreur(() => repondreFringale(etat, L, ajouterJours(L, -2), ['soir'])).code).toBe('jour_passe');
    expect(erreur(() => repondreFringale(etat, L, ajouterJours(L, 1), ['soir'])).code).toBe('requete_invalide');
  });

  it('moment inconnu → requete_invalide ; [] enregistré tel quel (« Non ») ; une réponse remplace la précédente', () => {
    expect(erreur(() => repondreFringale(etat, L, L, ['nuit' as 'soir'])).code).toBe('requete_invalide');
    const non = repondreFringale(etat, L, L, []).etat;
    expect(non.fringales).toEqual([{ date: L, moments: [] }]);
    const oui = repondreFringale(non, L, L, ['soir', 'matin', 'soir']).etat;
    expect(oui.fringales).toEqual([{ date: L, moments: ['matin', 'soir'] }]);
  });
});

describe('écarts', () => {
  it('id AAAA-MM-JJ:n unique dans le jour, jamais celui d\'un écart encore présent ; aucune replanification', () => {
    const etat = planifie(etatVide());
    const un = ajouterEcart(etat, L, 'petit').etat;
    const deux = ajouterEcart(un, L, 'gros').etat;
    expect(deux.ecarts).toEqual([{ id: `${L}:1`, date: L, taille: 'petit' }, { id: `${L}:2`, date: L, taille: 'gros' }]);
    expect(deux.jours).toBe(etat.jours);
    const annule = annulerEcart(deux, L, `${L}:1`).etat;
    expect(annule.ecarts).toEqual([{ id: `${L}:2`, date: L, taille: 'gros' }]);
    expect(annule.jours).toBe(etat.jours);
    expect(ajouterEcart(annule, L, 'moyen').etat.ecarts.at(-1)).toEqual({ id: `${L}:3`, date: L, taille: 'moyen' });
    // un autre jour repart à 1
    expect(ajouterEcart(deux, ajouterJours(L, 1), 'moyen').etat.ecarts.at(-1)?.id).toBe(`${ajouterJours(L, 1)}:1`);
  });

  it('taille inconnue → requete_invalide ; annuler un écart d\'hier → jour_passe ; id inconnu → repas_absent', () => {
    const hier = ajouterJours(L, -1);
    const etat: EtatUtilisateur = { ...etatVide(), ecarts: [{ id: `${hier}:1`, date: hier, taille: 'moyen' }] };
    expect(erreur(() => ajouterEcart(etat, L, 'enorme' as 'gros')).code).toBe('requete_invalide');
    expect(erreur(() => annulerEcart(etat, L, `${hier}:1`)).code).toBe('jour_passe');
    expect(erreur(() => annulerEcart(etat, L, `${L}:1`)).code).toBe('repas_absent');
  });
});

describe('fixerObjectif', () => {
  const sansObjectif = (): EtatUtilisateur => planifie(etatVide());

  /** Ce que montre la feuille d'objectif avant l'enregistrement. */
  const feuille = (e: EtatUtilisateur, rythme: number, aujourdhui = L) => {
    const { progres } = vueSuivi(e, aujourdhui);
    return { poidsKg: Math.round(progres.poidsActuelKg * 10) / 10, option: progres.optionsRythme.find((o) => o.rythme === rythme)! };
  };

  it('création : objectif perte, départ = poids de la feuille (tendance), cible de son option, ajustement depart, replanification', () => {
    const etat: EtatUtilisateur = {
      ...sansObjectif(),
      pesees: [{ date: ajouterJours(L, -10), poidsKg: 83 }, { date: ajouterJours(L, -3), poidsKg: 82.4 }],
    };
    const { poidsKg, option } = feuille(etat, 0.5);
    expect(poidsKg).toBe(82.7); // tendance 82,69, pas la dernière pesée (82,4)
    const r = fixerObjectif(etat, ref, L, { poidsViseKg: 75, rythmeKgSemaine: 0.5 }, creerRng(3), () => creerRng(3));
    const kcal = option.kcal;
    expect(r.etat.profil).toEqual({
      ...PROFIL_A, poidsKg, objectif: 'perte', cibleManuelleKcal: kcal,
      objectifPoids: { poidsViseKg: 75, rythmeKgSemaine: 0.5, poidsDepartKg: poidsKg, dateDepart: L },
    });
    expect(besoinCalorique(r.etat.profil)).toMatchObject({ cible: kcal, source: 'manuel' });
    expect(r.etat.ajustementsCible).toEqual([{
      date: L, ancienneKcal: besoinCalorique(PROFIL_A).cible, nouvelleKcal: kcal, raison: 'depart', penteKgSemaine: null, rythmeKgSemaine: 0.5,
    }]);
    for (const j of r.etat.jours) {
      if (j.approvisionne) expect(recettes(r.etat, j.date)).toEqual(recettes(etat, j.date));
      else expect(j.plan.cibles.cibleJourKcal, j.date).toBe(kcal);
    }
    expect(r.etat.jours.filter((j) => !j.approvisionne).some((j) => j.plan !== etat.jours.find((x) => x.date === j.date)!.plan)).toBe(true);
  });

  it('création sans pesée : départ = poids du profil', () => {
    const r = fixerObjectif(etatVide(), ref, L, { poidsViseKg: 75, rythmeKgSemaine: 0.25 }, creerRng(3));
    expect(r.etat.profil.objectifPoids).toEqual({ poidsViseKg: 75, rythmeKgSemaine: 0.25, poidsDepartKg: 80, dateDepart: L });
    expect(r.etat.profil.cibleManuelleKcal).toBe(cibleDepart(PROFIL_A, 0.25).kcal);
    expect(r.etat.profil.poidsKg).toBe(80);
  });

  it('pesées 76 → 75,6 → 74,8 : la feuille propose 0,75 (tendance 75,46) et le serveur l\'accepte, à la même cible', () => {
    const etat: EtatUtilisateur = {
      ...etatVide(), pesees: [76, 75.6, 74.8].map((poidsKg, i) => ({ date: ajouterJours(L, 7 * i - 14), poidsKg })),
    };
    const { poidsKg, option } = feuille(etat, 0.75);
    expect(option).toMatchObject({ autorise: true, kcal: 1860 });
    expect(0.75).toBeGreaterThan(0.01 * 74.8); // refusé à la dernière pesée
    const r = fixerObjectif(etat, ref, L, { poidsViseKg: 70, rythmeKgSemaine: 0.75 }, creerRng(3));
    expect(r.etat.profil.cibleManuelleKcal).toBe(option.kcal);
    expect(r.etat.profil.poidsKg).toBe(poidsKg);
    expect(r.etat.profil.objectifPoids?.poidsDepartKg).toBe(75.5);
    for (const rythme of [0.25, 0.5] as const) {
      const autre = fixerObjectif(etat, ref, L, { poidsViseKg: 70, rythmeKgSemaine: rythme }, creerRng(3));
      expect(autre.etat.profil.cibleManuelleKcal, String(rythme)).toBe(feuille(etat, rythme).option.kcal);
    }
  });

  it('cible limitée par le MB, dernière pesée sous le poids du profil : besoinCalorique garde la cible manuelle', () => {
    const profil: Profil = { ...PROFIL_A, sexe: 'femme', age: 40, tailleCm: 160, poidsKg: 60, activite: 'sedentaire' };
    const etat: EtatUtilisateur = { ...etatVide(profil), pesees: [{ date: L, poidsKg: 59 }] };
    expect(feuille(etat, 0.5).option.limiteeParMb).toBe(true);
    const cree = fixerObjectif(etat, ref, L, { poidsViseKg: 55, rythmeKgSemaine: 0.5 }, creerRng(3)).etat;
    expect(cree.profil.poidsKg).toBe(59);
    expect(besoinCalorique(cree.profil)).toMatchObject({ cible: cree.profil.cibleManuelleKcal, source: 'manuel' });
    expect(cree.ajustementsCible.at(-1)?.nouvelleKcal).toBe(cree.profil.cibleManuelleKcal);
    // changement de rythme une semaine plus tard, après deux pesées plus basses
    const plusTard = ajouterJours(L, 7);
    const pesees = [...cree.pesees, { date: ajouterJours(L, 3), poidsKg: 58.4 }, { date: plusTard, poidsKg: 58.1 }];
    const r = fixerObjectif({ ...cree, pesees }, ref, plusTard, { poidsViseKg: 55, rythmeKgSemaine: 0.25 }, creerRng(4));
    expect(r.etat.profil.poidsKg).toBe(feuille({ ...cree, pesees }, 0.25, plusTard).poidsKg);
    expect(r.etat.profil.cibleManuelleKcal).toBe(feuille({ ...cree, pesees }, 0.25, plusTard).option.kcal);
    expect(besoinCalorique(r.etat.profil)).toMatchObject({ cible: r.etat.profil.cibleManuelleKcal, source: 'manuel' });
  });

  it('visé ≥ départ, rythme inconnu ou non autorisé (> 1 % du poids) → requete_invalide, rien n\'est changé', () => {
    const etat = etatVide();
    const leger: EtatUtilisateur = { ...etat, pesees: [{ date: L, poidsKg: 70 }] };
    const cas: [EtatUtilisateur, number, number][] = [
      [etat, 80, 0.5], [etat, 85, 0.5], [etat, 75, 0.6], [etat, 75, 1], [leger, 65, 0.75], [etat, 29, 0.5], [etat, Number.NaN, 0.5],
    ];
    for (const [e, poidsViseKg, rythme] of cas) {
      const x = erreur(() => fixerObjectif(e, ref, L, { poidsViseKg, rythmeKgSemaine: rythme as 0.5 }, creerRng(3)));
      expect(x.code, `${poidsViseKg} ${rythme}`).toBe('requete_invalide');
    }
    expect(fixerObjectif(leger, ref, L, { poidsViseKg: 65, rythmeKgSemaine: 0.5 }, creerRng(3)).etat.profil.objectifPoids?.poidsDepartKg).toBe(70);
  });

  it('modification du seul poids visé : départ et cible inchangés, aucun ajustement, jours inchangés', () => {
    const cree = fixerObjectif(sansObjectif(), ref, L, { poidsViseKg: 75, rythmeKgSemaine: 0.5 }, creerRng(3)).etat;
    const lendemain = ajouterJours(L, 1);
    const r = fixerObjectif({ ...cree, pesees: [{ date: lendemain, poidsKg: 79 }] }, ref, lendemain, { poidsViseKg: 72.46, rythmeKgSemaine: 0.5 }, creerRng(4));
    expect(r.etat.profil).toEqual({ ...cree.profil, objectifPoids: { ...cree.profil.objectifPoids!, poidsViseKg: 72.5 } });
    expect(r.etat.ajustementsCible).toEqual(cree.ajustementsCible);
    expect(r.etat.jours).toBe(cree.jours);
  });

  it('modification du rythme : départ gardé, cible de l\'option de la feuille, poids du profil à jour, ajustement depart', () => {
    const cree = fixerObjectif(sansObjectif(), ref, L, { poidsViseKg: 75, rythmeKgSemaine: 0.5 }, creerRng(3)).etat;
    const lendemain = ajouterJours(L, 1);
    const pesees = [{ date: ajouterJours(L, -6), poidsKg: 80.6 }, { date: lendemain, poidsKg: 79 }];
    const { poidsKg, option } = feuille({ ...cree, pesees }, 0.25, lendemain);
    const r = fixerObjectif({ ...cree, pesees }, ref, lendemain, { poidsViseKg: 75, rythmeKgSemaine: 0.25 }, creerRng(4));
    const kcal = option.kcal;
    expect(r.etat.profil.objectifPoids).toEqual({ poidsViseKg: 75, rythmeKgSemaine: 0.25, poidsDepartKg: 80, dateDepart: L });
    expect(r.etat.profil.cibleManuelleKcal).toBe(kcal);
    expect(r.etat.profil.poidsKg).toBe(poidsKg);
    expect(r.etat.ajustementsCible.at(-1)).toEqual({
      date: lendemain, ancienneKcal: cree.profil.cibleManuelleKcal, nouvelleKcal: kcal, raison: 'depart', penteKgSemaine: null, rythmeKgSemaine: 0.25,
    });
    expect(r.etat.ajustementsCible).toHaveLength(2);
  });
});

describe('terminerObjectif', () => {
  it('objectif → maintien, objectifPoids et cible manuelle retirés, cible calculée, replanification', () => {
    const cree = fixerObjectif(planifie(etatVide()), ref, L, { poidsViseKg: 75, rythmeKgSemaine: 0.5 }, creerRng(3)).etat;
    const r = terminerObjectif(cree, ref, L, creerRng(5), () => creerRng(5));
    expect(r.etat.profil).toEqual(PROFIL_A);
    expect('objectifPoids' in r.etat.profil || 'cibleManuelleKcal' in r.etat.profil).toBe(false);
    const cible = besoinCalorique(PROFIL_A).cible;
    for (const j of r.etat.jours.filter((x) => !x.approvisionne)) expect(j.plan.cibles.cibleJourKcal, j.date).toBe(cible);
    expect(r.etat.ajustementsCible).toEqual(cree.ajustementsCible);
  });

  it('sans objectif : rien ne change', () => {
    const etat = planifie(etatVide({ ...PROFIL_A, objectif: 'perte' }));
    expect(terminerObjectif(etat, ref, L, creerRng(5)).etat).toBe(etat);
  });
});

describe('controlerCible', () => {
  const DEBUT = ajouterJours(L, -28);
  const PROFIL_PERTE: Profil = {
    ...PROFIL_A, objectif: 'perte', cibleManuelleKcal: 2210,
    objectifPoids: { poidsViseKg: 72, rythmeKgSemaine: 0.5, poidsDepartKg: 82, dateDepart: DEBUT },
  };
  const DEPART: AjustementCible = {
    date: DEBUT, ancienneKcal: 2760, nouvelleKcal: 2210, raison: 'depart', penteKgSemaine: null, rythmeKgSemaine: 0.5,
  };
  const pesees = (poids: number[]): Pesee[] => poids.map((poidsKg, i) => ({ date: ajouterJours(DEBUT, 7 * i), poidsKg }));
  const PLATES = pesees([80.4, 80.2, 80.3, 80.1, 80.2]);
  const DANS_LE_RYTHME = pesees([82, 81.5, 81, 80.5, 80]);
  const suivi = (p: Pesee[]): EtatUtilisateur => planifie({ ...etatVide(PROFIL_PERTE), pesees: p, ajustementsCible: [DEPART] });
  const tendance = (p: Pesee[]): number => Math.round(serieTendance(p, L).at(-1)!.poidsKg * 10) / 10;

  it('un mardi : rien', () => {
    const etat = suivi(PLATES);
    expect(controlerCible(etat, ref, ajouterJours(L, 1), creerRng(6)).etat).toBe(etat);
  });

  it('un lundi sans assez de pesées : rien n\'est écrit', () => {
    const etat = suivi(PLATES.slice(3));
    expect(controlerCible(etat, ref, L, creerRng(6)).etat).toBe(etat);
  });

  it('décision lente : cible − 100, poids = tendance, ajustement ajouté, non approvisionnés replanifiés', () => {
    const etat = suivi(PLATES);
    const attendu = decisionCible({ aujourdhui: L, profil: PROFIL_PERTE, pesees: PLATES, ajustements: [DEPART] })!;
    expect(attendu.ajustement.raison).toBe('lente');
    const r = controlerCible(etat, ref, L, creerRng(6), () => creerRng(6));
    expect(r.etat.profil).toEqual({ ...PROFIL_PERTE, cibleManuelleKcal: 2110, poidsKg: tendance(PLATES) });
    expect(r.etat.ajustementsCible).toEqual([DEPART, attendu.ajustement]);
    for (const j of r.etat.jours) {
      if (j.approvisionne) expect(recettes(r.etat, j.date), j.date).toEqual(recettes(etat, j.date));
      else expect(j.plan.cibles.cibleJourKcal, j.date).toBe(2110);
    }
    // deuxième appel le même lundi : aucun nouvel ajustement
    expect(controlerCible(r.etat, ref, L, creerRng(7)).etat).toBe(r.etat);
  });

  it('dans le rythme : ajustement ajouté, poids mis à jour, jours inchangés', () => {
    const etat = suivi(DANS_LE_RYTHME);
    const r = controlerCible(etat, ref, L, creerRng(6));
    expect(r.etat.ajustementsCible).toHaveLength(2);
    expect(r.etat.ajustementsCible[1]).toMatchObject({ date: L, raison: 'dans_le_rythme', ancienneKcal: 2210, nouvelleKcal: 2210 });
    expect(r.etat.profil).toEqual({ ...PROFIL_PERTE, poidsKg: tendance(DANS_LE_RYTHME) });
    expect(r.etat.jours).toBe(etat.jours);
    expect(controlerCible(r.etat, ref, L, creerRng(7)).etat).toBe(r.etat);
  });

  it('décision rapide sous le plancher au poids de tendance : cible relevée au plancher, toujours retenue par besoinCalorique', () => {
    // profil enregistré à 70 kg, cible au plancher de 70 kg ; les pesées (≈ 89 kg) baissent vite : rapide, + 100 kcal
    const profil: Profil = {
      ...PROFIL_PERTE, poidsKg: 70, cibleManuelleKcal: 1680,
      objectifPoids: { ...PROFIL_PERTE.objectifPoids!, poidsViseKg: 80, poidsDepartKg: 92 },
    };
    const p = pesees([92, 91, 90, 89, 88]);
    const d = decisionCible({ aujourdhui: L, profil, pesees: p, ajustements: [DEPART] })!;
    expect(d.ajustement).toMatchObject({ raison: 'rapide', ancienneKcal: 1680, nouvelleKcal: 1780 });
    const plancher = plancherKcal({ ...profil, poidsKg: tendance(p) });
    expect(plancher).toBeGreaterThan(1780);
    const r = controlerCible({ ...etatVide(profil), pesees: p, ajustementsCible: [DEPART] }, ref, L, creerRng(6));
    expect(r.etat.profil).toMatchObject({ poidsKg: tendance(p), cibleManuelleKcal: plancher });
    expect(r.etat.ajustementsCible.at(-1)).toEqual({ ...d.ajustement, nouvelleKcal: plancher });
    expect(besoinCalorique(r.etat.profil)).toMatchObject({ cible: plancher, source: 'manuel' });
  });

  it('objectif en pause (maintien) : rien', () => {
    const etat = suivi(PLATES);
    const pause: EtatUtilisateur = { ...etat, profil: { ...etat.profil, objectif: 'maintien' } };
    expect(controlerCible(pause, ref, L, creerRng(6)).etat).toBe(pause);
  });
});

describe('vueSuivi', () => {
  it('fringales d\'aujourd\'hui et d\'hier, écarts d\'aujourd\'hui, objectif protéines, vue de Progrès', () => {
    const etat: EtatUtilisateur = {
      ...etatVide(),
      fringales: [-2, -1, 0].map((n) => ({ date: ajouterJours(L, n), moments: ['soir' as const] })),
      ecarts: [{ id: `${ajouterJours(L, -1)}:1`, date: ajouterJours(L, -1), taille: 'gros' }, { id: `${L}:1`, date: L, taille: 'petit' }],
    };
    const { suivi, progres } = vueSuivi(etat, L);
    expect(suivi).toEqual({
      aujourdhui: L,
      fringales: [{ date: ajouterJours(L, -1), moments: ['soir'] }, { date: L, moments: ['soir'] }],
      ecarts: [{ id: `${L}:1`, date: L, taille: 'petit' }],
      objectifProteinesG: 96,
    });
    expect(progres.aujourdhui).toBe(L);
    expect(progres.objectif).toBeNull();
    expect(progres.objectifProteinesG).toBe(96);
    expect(progres.bilanEnCours.ecarts).toEqual({ petit: 1, moyen: 0, gros: 0 });
  });
});
