import { describe, expect, it } from 'vitest';
import { kcal } from '../src/affichage.ts';
import { classerErreurs } from '../src/reglages.ts';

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
    expect(classerErreurs(['budget dejeuner : valeur négative ou absente']).parCle.budgets).toEqual(['Indique un budget pour chaque repas.']);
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
