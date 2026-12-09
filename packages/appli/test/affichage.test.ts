import type { Ingredient, LigneRecette } from '@cuisine/core';
import { describe, expect, it } from 'vitest';
import {
  avertissement, dateLongue, euros, heure, kcal, nombre, NOMS_CRENEAUX, planGarde, poidsSec, quantite, satiete,
} from '../src/affichage.ts';

/** Espace insécable (entre un nombre et son unité, après « ≈ ») et espace fine insécable (milliers, fr-FR). */
const NB = ' ';
const FINE = ' ';

function ingredient(p: Partial<Ingredient> & Pick<Ingredient, 'id' | 'nom'>): Ingredient {
  return {
    ciqualCode: '0', prix: 1, unitePrix: 'kg', rayon: 'epicerie', placard: false, familles: [],
    pour100g: { kcal: 100, proteines: 1, glucides: 1, lipides: 1, sucres: 1, fibres: 1 },
    ...p,
  };
}
const oeufs = ingredient({ id: 'oeufs', nom: 'Œufs', unitePrix: 'unite', poidsUnitaireG: 60, rayon: 'frais', familles: ['oeuf'] });
const oignon = ingredient({ id: 'oignon', nom: 'Oignon', unitePrix: 'kg', poidsUnitaireG: 100, rayon: 'fruits_legumes' });
const pates = ingredient({ id: 'pates_completes', nom: 'Pâtes complètes', familles: ['gluten'] });
const bouillon = ingredient({ id: 'bouillon_legumes', nom: 'Bouillon de légumes', unitePrix: 'L' });
const pst = ingredient({ id: 'pst', nom: 'Protéines de soja texturées (poids réhydraté)', familles: ['soja', 'legumineuse'] });
const tofu = ingredient({ id: 'tofu_ferme', nom: 'Tofu ferme', familles: ['soja'] });
const ligne = (ingredientId: string, q: number, unite: LigneRecette['unite'], ajustable: boolean): LigneRecette =>
  ({ ingredientId, quantite: q, unite, ajustable });

describe('nombre', () => {
  it('formate en fr-FR : virgule décimale, espace fine insécable pour les milliers', () => {
    expect(nombre(2760)).toBe(`2${FINE}760`);
    expect(nombre(6.8, 2)).toBe('6,80');
    expect(nombre(2759.6)).toBe(`2${FINE}760`);
  });
});

describe('kcal et euros', () => {
  it('kcal(2759.6) donne « ≈ 2 760 kcal »', () => {
    expect(kcal(2759.6)).toBe(`≈${NB}2${FINE}760${NB}kcal`);
  });
  it('euros(6.8) donne « ≈ 6,80 € »', () => {
    expect(euros(6.8)).toBe(`≈${NB}6,80${NB}€`);
    expect(euros(0.7)).toBe(`≈${NB}0,70${NB}€`);
  });
});

describe('dates, heures et créneaux', () => {
  it('dateLongue : jour de la semaine et mois en toutes lettres, sans décalage horaire', () => {
    expect(dateLongue('2026-12-10')).toBe('jeudi 10 décembre');
    expect(dateLongue('2026-12-01')).toBe('mardi 1 décembre');
  });
  it('heure : « 12 h 30 », « 7 h 30 », « 19 h »', () => {
    expect(heure('12:30')).toBe(`12${NB}h${NB}30`);
    expect(heure('07:30')).toBe(`7${NB}h${NB}30`);
    expect(heure('19:00')).toBe(`19${NB}h`);
  });
  it('NOMS_CRENEAUX : les noms français des repas', () => {
    expect(NOMS_CRENEAUX).toEqual({ petit_dejeuner: 'petit-déjeuner', dejeuner: 'déjeuner', collation: 'collation', diner: 'dîner' });
  });
});

describe('satiete', () => {
  it('donne le niveau du cœur et son libellé', () => {
    expect(satiete(80)).toEqual({ niveau: 3, libelle: 'Cale très bien' });
    expect(satiete(70)).toEqual({ niveau: 3, libelle: 'Cale très bien' });
    expect(satiete(69)).toEqual({ niveau: 2, libelle: 'Cale bien' });
    expect(satiete(45)).toEqual({ niveau: 2, libelle: 'Cale bien' });
    expect(satiete(44)).toEqual({ niveau: 1, libelle: 'Cale peu' });
    expect(satiete(0)).toEqual({ niveau: 1, libelle: 'Cale peu' });
  });
});

describe('quantite', () => {
  it('une ligne non ajustable ignore le facteur : 2 œufs restent 2 œufs (et non 2,7)', () => {
    expect(quantite(ligne('oeufs', 2, 'unite', false), oeufs, 1.35)).toBe(`2${NB}œufs`);
  });
  it('unités entières : arrondi à l\'unité la plus proche, jamais « 2,7 œufs »', () => {
    expect(quantite(ligne('oeufs', 2, 'unite', true), oeufs, 1.35)).toBe(`3${NB}œufs`);
    expect(quantite(ligne('oeufs', 2.7, 'unite', false), oeufs, 1)).toBe(`3${NB}œufs`);
    expect(quantite(ligne('oignon', 1.5, 'unite', true), oignon, 1.4)).toBe(`2${NB}oignons`);
  });
  it('unités entières : au moins 1, au singulier', () => {
    expect(quantite(ligne('oeufs', 1, 'unite', true), oeufs, 0.3)).toBe(`1${NB}œuf`);
    expect(quantite(ligne('oignon', 0.5, 'unite', false), oignon, 1)).toBe(`1${NB}oignon`);
  });
  it('grammes : 276 g au facteur 1,5 donne 415 g (arrondi à 5 au-delà de 50)', () => {
    expect(quantite(ligne('pates_completes', 276, 'g', true), pates, 1.5)).toBe(`415${NB}g`);
  });
  it('grammes : arrondi à 1 en dessous de 50, au moins 1', () => {
    expect(quantite(ligne('pates_completes', 23.4, 'g', true), pates, 1)).toBe(`23${NB}g`);
    expect(quantite(ligne('pates_completes', 0.3, 'g', true), pates, 1)).toBe(`1${NB}g`);
  });
  it('grammes : une ligne non ajustable garde sa quantité', () => {
    expect(quantite(ligne('pates_completes', 200, 'g', false), pates, 1.5)).toBe(`200${NB}g`);
  });
  it('au-delà de 1 000 : en kg ou en L, avec une décimale', () => {
    expect(quantite(ligne('pates_completes', 1200, 'g', true), pates, 1)).toBe(`1,2${NB}kg`);
    expect(quantite(ligne('pates_completes', 800, 'g', true), pates, 1.5)).toBe(`1,2${NB}kg`);
    expect(quantite(ligne('bouillon_legumes', 1000, 'ml', true), bouillon, 1.5)).toBe(`1,5${NB}L`);
    expect(quantite(ligne('bouillon_legumes', 1000, 'ml', true), bouillon, 1)).toBe(`1${NB}L`);
  });
  it('millilitres sous 1 000', () => {
    expect(quantite(ligne('bouillon_legumes', 250, 'ml', true), bouillon, 1)).toBe(`250${NB}ml`);
    expect(quantite(ligne('bouillon_legumes', 7, 'ml', false), bouillon, 1.5)).toBe(`7${NB}ml`);
  });
});

describe('poidsSec', () => {
  it('protéines de soja texturées : 100 g réhydratés donnent « ≈ 40 g sec »', () => {
    expect(poidsSec(pst, 100)).toBe(`≈${NB}40${NB}g sec`);
    expect(poidsSec(pst, 276)).toBe(`≈${NB}110${NB}g sec`);
  });
  it('null pour tout autre ingrédient, soja compris', () => {
    expect(poidsSec(tofu, 100)).toBeNull();
    expect(poidsSec(pates, 100)).toBeNull();
  });
});

describe('avertissement', () => {
  it('journee_allegee:120 donne une phrase avec « 120 kcal »', () => {
    const phrase = avertissement('journee_allegee:120');
    expect(phrase).toContain(`120${NB}kcal`);
    expect(phrase).toMatch(/^Journée allégée/);
  });
  it('un code inconnu donne « Remarque : <code> »', () => {
    expect(avertissement('x')).toBe('Remarque : x');
    expect(avertissement('journee_allegee:abc')).toBe('Remarque : journee_allegee:abc');
  });
  it('chaque code de la spec (§5) donne une phrase française, sans le code brut', () => {
    const codes = [
      'journee_allegee:120', 'journee_depassee:300', 'journee_hors_tolerance:-400', 'journee_hors_tolerance:350',
      'aucune_recette:diner', 'repas_non_modifiable:dejeuner', 'reste_perdu:2026-12-10:dejeuner', 'restes_replanifies:2',
      'portions_achetees_perdues:chili@2026-12-09:1', 'aucun_repas_a_planifier', 'variete', 'budget', 'calories',
      'budget_semaine_depasse:73.06',
    ];
    for (const code of codes) {
      const phrase = avertissement(code);
      expect(phrase, code).not.toMatch(/^Remarque/);
      expect(phrase, code).not.toContain('_');
      expect(phrase, code).toMatch(/^[A-ZÀ-Ý0-9].*\.$/);
    }
  });
  it('nomme le repas et la date en français', () => {
    expect(avertissement('reste_perdu:2026-12-10:dejeuner')).toContain('déjeuner du jeudi 10 décembre');
    expect(avertissement('repas_non_modifiable:petit_dejeuner')).toContain('petit-déjeuner');
    expect(avertissement('aucune_recette:diner')).toContain('dîner');
  });
  it('accorde le nombre de repas replanifiés et de portions', () => {
    expect(avertissement('restes_replanifies:1')).toMatch(/^1 repas prévu en reste a été replanifié/);
    expect(avertissement('restes_replanifies:3')).toMatch(/^3 repas prévus en restes ont été replanifiés/);
    expect(avertissement('portions_achetees_perdues:p@2026-12-09:1')).toMatch(/^1 portion déjà achetée/);
    expect(avertissement('portions_achetees_perdues:p@2026-12-09:2')).toMatch(/^2 portions déjà achetées/);
  });
  it('budget de la semaine dépassé : le total estimé de la liste, en euros', () => {
    expect(avertissement('budget_semaine_depasse:73.06')).toContain(euros(73.06));
    expect(avertissement('budget_semaine_depasse:abc')).toBe('Remarque : budget_semaine_depasse:abc');
  });
  it('écart de la journée signé : au-dessus ou en dessous de la cible, toujours avec « ≈ »', () => {
    expect(avertissement('journee_hors_tolerance:-400')).toContain(`≈${NB}400${NB}kcal en dessous`);
    expect(avertissement('journee_hors_tolerance:350')).toContain(`≈${NB}350${NB}kcal au-dessus`);
    expect(avertissement('journee_depassee:1500')).toContain(`≈${NB}1${FINE}500${NB}kcal`);
  });
});

describe('planGarde', () => {
  it('dit quand le plan affiché a été gardé, à l\'heure du téléphone, et pourquoi il n\'est pas à jour', () => {
    expect(planGarde(new Date(2026, 11, 8, 7, 31), true)).toBe(`Plan enregistré sur ton téléphone le mardi 8 décembre à 7${NB}h${NB}31.`);
    expect(planGarde(new Date(2026, 11, 7, 19, 0), false))
      .toBe(`Le serveur ne répond pas : voici ton plan enregistré le lundi 7 décembre à 19${NB}h.`);
  });
});
