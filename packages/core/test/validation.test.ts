import { describe, expect, it } from 'vitest';
import { chargerIngredients, type ExtraitCiqual } from '../src/donnees.ts';
import {
  BANDES_KCAL, FAMILLES, MATERIELS, RAYONS, TEMPS_MAX_DEFAUT, validerAccompagnement, validerIngredient, validerRecette,
} from '../src/validation.ts';
import { evaluerRecette } from '../src/nutrition.ts';
import type { Accompagnement, IngredientSource, Recette } from '../src/types.ts';
import { CATALOGUE_ACCOMP, ING, PREFS_TEST, bowlPoulet, recetteDeuxOeufs, recettesFixture } from './fixtures.ts';

const EXTRAIT: ExtraitCiqual = Object.fromEntries(
  [...ING.values()].map((i) => [i.ciqualCode, { nom: i.nom, pour100g: i.pour100g }]),
);
const source = (id: string): IngredientSource => {
  const { pour100g: _p, ...s } = ING.get(id)!;
  return s;
};
const recette = (surcharge: Partial<Recette>): Recette => ({ ...bowlPoulet, ...surcharge });

describe('constantes', () => {
  it('reprennent le cahier des charges', () => {
    expect(FAMILLES).toHaveLength(19);
    expect(BANDES_KCAL).toEqual({
      petit_dejeuner: [350, 600], dejeuner: [500, 750], collation: [150, 300], diner: [500, 750],
    });
    expect(TEMPS_MAX_DEFAUT).toEqual(PREFS_TEST.tempsMaxMin);
    expect(RAYONS).toHaveLength(6);
    expect(MATERIELS).toHaveLength(6);
  });
});

describe('chargerIngredients', () => {
  it('fusionne les nutriments Ciqual sans muter les entrées', () => {
    const src = [source('poulet')];
    const avant = JSON.stringify(src);
    const m = chargerIngredients(src, EXTRAIT);
    expect(m.get('poulet')?.pour100g).toEqual(ING.get('poulet')!.pour100g);
    expect(m.get('poulet')?.nom).toBe('poulet');
    expect(JSON.stringify(src)).toBe(avant);
    expect(src[0]).not.toHaveProperty('pour100g');
  });
  it('lève en nommant l\'ingrédient et le code absent', () => {
    expect(() => chargerIngredients([{ ...source('poulet'), ciqualCode: '99999' }], EXTRAIT)).toThrow(/poulet.*99999/);
  });
  it('lève sur un id dupliqué', () => {
    expect(() => chargerIngredients([source('poulet'), source('poulet')], EXTRAIT)).toThrow(/poulet/);
  });
});

describe('validerIngredient', () => {
  it('accepte un ingrédient valide', () => {
    for (const i of ING.values()) expect(validerIngredient(source(i.id), EXTRAIT)).toEqual([]);
  });
  it('signale un code Ciqual absent', () => {
    expect(validerIngredient({ ...source('poulet'), ciqualCode: '0' }, EXTRAIT)).toContainEqual(expect.stringMatching(/^poulet : .*Ciqual.*0/));
  });
  it('signale un prix <= 0', () => {
    expect(validerIngredient({ ...source('poulet'), prix: 0 }, EXTRAIT)).toContainEqual(expect.stringMatching(/^poulet : .*prix/));
    expect(validerIngredient({ ...source('poulet'), prix: Number.NaN }, EXTRAIT)).toContainEqual(expect.stringMatching(/^poulet : .*prix/));
  });
  it('signale unite sans poidsUnitaireG', () => {
    expect(validerIngredient({ ...source('poulet'), unitePrix: 'unite' }, EXTRAIT)).toContainEqual(expect.stringMatching(/^poulet : .*poidsUnitaireG/));
  });
  it('signale une famille hors vocabulaire', () => {
    expect(validerIngredient({ ...source('poulet'), familles: ['viande', 'licorne'] }, EXTRAIT)).toContainEqual(expect.stringMatching(/^poulet : .*licorne/));
  });
  it('signale id ou nom vide', () => {
    expect(validerIngredient({ ...source('poulet'), id: '' }, EXTRAIT).join()).toMatch(/identifiant/);
    expect(validerIngredient({ ...source('poulet'), nom: ' ' }, EXTRAIT)).toContainEqual(expect.stringMatching(/^poulet : .*nom/));
  });
  it('signale une unité de prix invalide', () => {
    expect(validerIngredient({ ...source('poulet'), unitePrix: 'lb' as 'kg' }, EXTRAIT)).toContainEqual(expect.stringMatching(/^poulet : .*lb/));
  });
  it('signale un conditionnement non positif', () => {
    expect(validerIngredient({ ...source('poulet'), conditionnement: { quantite: 0, unite: 'g' } }, EXTRAIT)).toContainEqual(expect.stringMatching(/^poulet : .*conditionnement/));
  });
  it('signale un rayon inconnu', () => {
    expect(validerIngredient({ ...source('poulet'), rayon: 'cave' as 'frais' }, EXTRAIT)).toContainEqual(expect.stringMatching(/^poulet : .*cave/));
  });
  describe('plats plaisir', () => {
    const plaisir = (surcharge: Partial<Recette> = {}): Recette => recette({
      etiquettes: ['plaisir'], portionsMax: 1, conservationJours: 0, creneaux: ['diner'],
      etapes: ['Cuire.', 'Saisir.', 'Assembler.', 'Servir.'], tempsPreparationMin: 10, tempsCuissonMin: 20,
      materiel: ['four', 'airfryer', 'plaques', 'micro_ondes'], ...surcharge,
    });
    const erreursPlaisir = (r: Recette): string[] => validerRecette(r, ING).filter((m) => /plaisir/.test(m));
    const ligne = (n: number) => Array.from({ length: n }, (_, k) => ({ ingredientId: 'courgette', quantite: 1 + k, unite: 'g' as const, ajustable: false }));

    it('accepte une recette plaisir dans les limites', () => {
      expect(erreursPlaisir(plaisir())).toEqual([]);
      expect(erreursPlaisir(plaisir({ lignes: [...bowlPoulet.lignes, ...ligne(4)] }))).toEqual([]);
    });
    it('refuse 5 étapes', () => {
      expect(erreursPlaisir(plaisir({ etapes: ['a.', 'b.', 'c.', 'd.', 'e.'] }))).toContainEqual(expect.stringMatching(/^bowl-poulet : plaisir.*étapes/));
    });
    it('refuse 11 min de préparation', () => {
      expect(erreursPlaisir(plaisir({ tempsPreparationMin: 11, tempsCuissonMin: 10 }))).toContainEqual(expect.stringMatching(/^bowl-poulet : plaisir.*préparation/));
    });
    it('refuse 31 min au total', () => {
      expect(erreursPlaisir(plaisir({ tempsPreparationMin: 10, tempsCuissonMin: 21 }))).toContainEqual(expect.stringMatching(/^bowl-poulet : plaisir.*total/));
    });
    it('refuse 9 lignes', () => {
      expect(erreursPlaisir(plaisir({ lignes: [...bowlPoulet.lignes, ...ligne(5)] }))).toContainEqual(expect.stringMatching(/^bowl-poulet : plaisir.*lignes/));
    });
    it('refuse portionsMax 2', () => {
      expect(erreursPlaisir(plaisir({ portionsMax: 2, conservationJours: 2 }))).toContainEqual(expect.stringMatching(/^bowl-poulet : plaisir.*portionsMax/));
    });
    it('refuse un matériel hors four, airfryer, plaques, micro-ondes', () => {
      expect(erreursPlaisir(plaisir({ materiel: ['mixeur'] }))).toContainEqual(expect.stringMatching(/^bowl-poulet : plaisir.*mixeur/));
    });
    it('laisse passer 9 lignes sur une recette non plaisir', () => {
      expect(validerRecette(recette({ lignes: [...bowlPoulet.lignes, ...ligne(5)] }), ING).join()).not.toMatch(/lignes/);
    });
  });
  it('rapporte toutes les erreurs', () => {
    expect(validerIngredient({ ...source('poulet'), prix: -1, ciqualCode: '0', familles: ['x'] }, EXTRAIT).length).toBeGreaterThanOrEqual(3);
  });
});

describe('validerRecette', () => {
  it('accepte les recettes de fixture valides', () => {
    expect(validerRecette(bowlPoulet, ING)).toEqual([]);
    expect(validerRecette(recetteDeuxOeufs, ING)).toEqual([expect.stringMatching(/^pdj-deux-oeufs : 168 kcal.*petit_dejeuner/)]);
    expect(validerRecette(recettesFixture().find((r) => r.id === 'pdj-oeufs-banane')!, ING)).toEqual([]);
  });
  it('accepte la fixture générée', () => {
    for (const r of recettesFixture().filter((x) => x.proteinePrincipale !== 'saumon')) {
      const e = validerRecette(r, ING);
      // seules des bandes kcal peuvent être violées par les fixtures de test
      expect(e.filter((m) => !/kcal/.test(m))).toEqual([]);
    }
  });
  it('signale un ingrédient inconnu', () => {
    const r = recette({ lignes: [...bowlPoulet.lignes, { ingredientId: 'licorne', quantite: 10, unite: 'g', ajustable: false }] });
    expect(validerRecette(r, ING)).toContainEqual(expect.stringMatching(/^bowl-poulet.*licorne/));
  });
  it('signale unite sans poidsUnitaireG sans lever', () => {
    const r = recette({ lignes: [...bowlPoulet.lignes, { ingredientId: 'poulet', quantite: 1, unite: 'unite', ajustable: false }] });
    expect(() => evaluerRecette(r, ING, 1)).toThrow();
    expect(validerRecette(r, ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*poulet.*poidsUnitaireG/));
  });
  it('signale creneaux vide', () => {
    expect(validerRecette(recette({ creneaux: [] }), ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*créneau/));
  });
  it('signale un créneau inconnu et un doublon', () => {
    expect(validerRecette(recette({ creneaux: ['brunch' as 'diner'] }), ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*brunch/));
    expect(validerRecette(recette({ creneaux: ['diner', 'diner'] }), ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*diner.*(deux fois|doublon)/));
  });
  it('étape avec quantité', () => {
    expect(validerRecette(recette({ etapes: ['Verser 300 ml d\'eau'] }), ING)).toContain('bowl-poulet : etape_quantite:1');
    expect(validerRecette(recette({ etapes: ['Couper', 'Ajouter 2,5 c. à s. d\'huile'] }), ING)).toContain('bowl-poulet : etape_quantite:2');
  });
  it('étape avec durée ou température', () => {
    expect(validerRecette(recette({ etapes: ['Cuire 6 minutes à 180 °C'] }), ING).filter((m) => m.includes('etape_quantite'))).toEqual([]);
  });
  it('signale l\'absence d\'étape', () => {
    expect(validerRecette(recette({ etapes: [] }), ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*étape/));
  });
  it('signale un temps > maximum week-end', () => {
    expect(validerRecette(recette({ tempsPreparationMin: 30, tempsCuissonMin: 20 }), ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*50.*45/));
    expect(validerRecette(recette({ tempsPreparationMin: 30, tempsCuissonMin: 15 }), ING).join()).not.toMatch(/temps/);
  });
  it('signale des temps négatifs', () => {
    expect(validerRecette(recette({ tempsCuissonMin: -1 }), ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*temps/));
  });
  it('signale des kcal hors bande', () => {
    const r = recette({ lignes: bowlPoulet.lignes.map((l) => ({ ...l, quantite: l.quantite * 0.3 })) });
    expect(validerRecette(r, ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*kcal.*dejeuner/));
    const r2 = recette({ lignes: bowlPoulet.lignes.map((l) => ({ ...l, quantite: l.quantite * 3 })) });
    expect(validerRecette(r2, ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*kcal/));
  });
  it('signale portionsMax >= 2 avec conservation < 1', () => {
    expect(validerRecette(recette({ conservationJours: 0 }), ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*conservation/));
  });
  it('signale des restes hors déjeuner/dîner', () => {
    const r = { ...recetteDeuxOeufs, portionsMax: 2, conservationJours: 2 };
    expect(validerRecette(r, ING)).toContainEqual(expect.stringMatching(/^pdj-deux-oeufs : .*restes/));
  });
  it('signale aucune ligne ajustable', () => {
    expect(validerRecette(recette({ lignes: bowlPoulet.lignes.map((l) => ({ ...l, ajustable: false })) }), ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*ajustable/));
  });
  it('signale proteinePrincipale vide', () => {
    expect(validerRecette(recette({ proteinePrincipale: ' ' }), ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*protéine/));
  });
  it('signale une quantité de ligne non positive', () => {
    const r = recette({ lignes: [...bowlPoulet.lignes, { ingredientId: 'courgette', quantite: 0, unite: 'g', ajustable: false }] });
    expect(validerRecette(r, ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*courgette.*quantité/));
  });
  it('signale un matériel inconnu', () => {
    expect(validerRecette(recette({ materiel: ['sorcellerie' as 'four'] }), ING)).toContainEqual(expect.stringMatching(/^bowl-poulet : .*sorcellerie/));
  });
  it('rapporte toutes les erreurs', () => {
    expect(validerRecette(recette({ etapes: [], creneaux: [], proteinePrincipale: '' }), ING).length).toBeGreaterThanOrEqual(3);
  });
});

describe('validerAccompagnement', () => {
  const base = CATALOGUE_ACCOMP[0] as Accompagnement;
  const acc = (s: Partial<Accompagnement>): Accompagnement => ({ ...base, ...s });
  it('un accompagnement valide : aucune erreur', () => {
    for (const a of CATALOGUE_ACCOMP) expect(validerAccompagnement(a, ING)).toEqual([]);
  });
  it('ingrédient inconnu', () => {
    expect(validerAccompagnement(acc({ ingredientId: 'nope' }), ING).join('|')).toMatch(/ingrédient inconnu/);
  });
  it('unité unite sans poidsUnitaireG', () => {
    expect(validerAccompagnement(acc({ unite: 'unite', pas: 1, ingredientId: 'poulet' }), ING).join('|')).toMatch(/poidsUnitaireG/);
  });
  it('pas ≤ 0', () => {
    expect(validerAccompagnement(acc({ pas: 0 }), ING).join('|')).toMatch(/pas invalide/);
  });
  it('bornes de pas', () => {
    expect(validerAccompagnement(acc({ pasMin: 0 }), ING).join('|')).toMatch(/pasMin/);
    expect(validerAccompagnement(acc({ pasMin: 3, pasMax: 2 }), ING).join('|')).toMatch(/pasMin/);
    expect(validerAccompagnement(acc({ pasMax: 7 }), ING).join('|')).toMatch(/pasMax/);
  });
  it('créneaux vides ou avec collation', () => {
    expect(validerAccompagnement(acc({ creneaux: [] }), ING).join('|')).toMatch(/créneau/);
    expect(validerAccompagnement(acc({ creneaux: ['collation'] }), ING).join('|')).toMatch(/collation/);
  });
  it('kcal hors bande', () => {
    expect(validerAccompagnement(acc({ pas: 10, pasMax: 4 }), ING).join('|')).toMatch(/kcal à pasMin/);
    expect(validerAccompagnement(acc({ pas: 100 }), ING).join('|')).toMatch(/kcal à pasMax/);
  });
});
