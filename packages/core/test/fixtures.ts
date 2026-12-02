import { REPARTITION_DEFAUT } from '../src/repartition.ts';
import type {
  Accompagnement, Ingredient, LigneRecette, Materiel, Nutriments, Preferences, Profil, Rayon, Recette,
} from '../src/types.ts';

export const ZERO: Nutriments = { kcal: 0, proteines: 0, glucides: 0, lipides: 0, sucres: 0, fibres: 0 };

type Ligne5 = [number, number, number, number, number, number];

function ing(
  id: string, n: Ligne5, prix: number, unitePrix: 'kg' | 'L' | 'unite', poidsUnitaireG: number | undefined,
  familles: string[], rayon: Rayon, placard = false,
): Ingredient {
  const [kcal, proteines, glucides, lipides, sucres, fibres] = n;
  return {
    id, nom: id, ciqualCode: `test-${id}`, prix, unitePrix, ...(poidsUnitaireG === undefined ? {} : { poidsUnitaireG }),
    rayon, placard, familles, pour100g: { kcal, proteines, glucides, lipides, sucres, fibres },
  };
}

export const ING: Map<string, Ingredient> = new Map(
  [
    ing('poulet', [110, 23, 0, 2, 0, 0], 11, 'kg', undefined, ['viande', 'poulet'], 'boucherie'),
    ing('boeuf', [170, 26, 0, 7, 0, 0], 14, 'kg', undefined, ['viande', 'boeuf'], 'boucherie'),
    ing('saumon', [200, 20, 0, 13, 0, 0], 22, 'kg', undefined, ['poisson'], 'frais'),
    ing('oeuf', [140, 12.5, 0.7, 9.8, 0.7, 0], 0.3, 'unite', 60, ['oeuf'], 'frais'),
    ing('lentilles', [330, 24, 48, 1.5, 2, 11], 3, 'kg', undefined, ['legumineuse'], 'epicerie'),
    ing('riz_complet', [350, 7.5, 72, 2.5, 0.7, 3.5], 2.6, 'kg', undefined, ['feculent'], 'epicerie'),
    ing('pates', [360, 12, 72, 1.5, 3, 3], 1.8, 'kg', undefined, ['feculent', 'gluten'], 'epicerie'),
    ing('brocoli', [34, 2.8, 4, 0.4, 1.7, 2.6], 3, 'kg', undefined, ['legume'], 'fruits_legumes'),
    ing('courgette', [17, 1.2, 2, 0.3, 2, 1.1], 2.5, 'kg', undefined, ['legume'], 'fruits_legumes'),
    ing('huile_olive', [900, 0, 0, 100, 0, 0], 9, 'L', undefined, [], 'epicerie', true),
    ing('beurre', [745, 0.7, 0.6, 82, 0.6, 0], 9, 'kg', undefined, ['laitier'], 'frais'),
    ing('flocons_avoine', [370, 13, 59, 7, 1, 10], 2, 'kg', undefined, ['feculent', 'gluten'], 'epicerie'),
    ing('lait', [46, 3.3, 4.8, 1.6, 4.8, 0], 1, 'L', undefined, ['laitier'], 'frais'),
    ing('skyr', [63, 11, 4, 0.2, 4, 0], 4.5, 'kg', undefined, ['laitier'], 'frais'),
    ing('banane', [90, 1.1, 20, 0.3, 15, 2], 0.25, 'unite', 120, ['fruit'], 'fruits_legumes'),
    ing('pomme', [52, 0.3, 12, 0.2, 10, 2.4], 0.35, 'unite', 150, ['fruit'], 'fruits_legumes'),
    ing('amandes', [600, 21, 8, 52, 4, 12], 15, 'kg', undefined, ['fruits_a_coque'], 'epicerie'),
    ing('pain_complet', [240, 9, 41, 2.5, 3, 7], 4, 'kg', undefined, ['feculent', 'gluten'], 'boulangerie'),
    ing('pain_accomp', [234, 8.5, 42, 2, 3, 7], 4, 'kg', undefined, ['feculent', 'gluten'], 'boulangerie'),
    ing('fruit_accomp', [54, 0.4, 12, 0.2, 11, 2], 3, 'kg', 150, ['fruit'], 'fruits_legumes'),
  ].map((i) => [i.id, i] as const),
);

export const PROFIL_TEST: Profil = {
  sexe: 'homme', age: 30, tailleCm: 180, poidsKg: 80, activite: 'moderee', objectif: 'maintien',
  repartition: { ...REPARTITION_DEFAUT },
  budgets: { petit_dejeuner: 5, dejeuner: 5, collation: 5, diner: 5 },
};

export const PREFS_TEST: Preferences = {
  regime: 'aucun', famillesExclues: [], ingredientsExclus: [], ingredientsAimes: [], cuisinesPreferees: [],
  tempsMaxMin: {
    semaine: { petit_dejeuner: 10, dejeuner: 20, collation: 5, diner: 30 },
    weekend: { petit_dejeuner: 20, dejeuner: 45, collation: 5, diner: 45 },
  },
  materiel: ['four', 'micro_ondes', 'airfryer', 'mixeur', 'plaques', 'cuiseur_riz'],
  joursDejeunerEmporte: [1, 2, 3, 4, 5],
  restes: { actif: true, portionsParCuisson: 2, conservationMaxJours: 3 },
  varieteJours: 7, varieteJoursFavori: 4,
};

const L = (ingredientId: string, quantite: number, unite: 'g' | 'ml' | 'unite', ajustable: boolean): LigneRecette => ({
  ingredientId, quantite, unite, ajustable,
});

export const recetteDeuxOeufs: Recette = {
  id: 'pdj-deux-oeufs', nom: 'Deux oeufs', creneaux: ['petit_dejeuner'],
  lignes: [L('oeuf', 2, 'unite', true)], etapes: ['Cuire les oeufs.'],
  tempsPreparationMin: 2, tempsCuissonMin: 8, materiel: ['plaques'],
  cuisine: 'francaise', etiquettes: [], proteinePrincipale: 'oeuf',
  transportable: false, portionsMax: 1, conservationJours: 0, source: 'amorcage',
};

export const bowlPoulet: Recette = {
  id: 'bowl-poulet', nom: 'Bowl poulet', creneaux: ['dejeuner', 'diner'],
  lignes: [
    L('poulet', 150, 'g', true), L('riz_complet', 80, 'g', true),
    L('brocoli', 200, 'g', false), L('huile_olive', 10, 'ml', false),
  ],
  etapes: ['Cuire le riz.', 'Saisir le poulet.', 'Assembler.'],
  tempsPreparationMin: 10, tempsCuissonMin: 15, materiel: ['plaques'],
  cuisine: 'francaise', etiquettes: [], proteinePrincipale: 'poulet',
  transportable: true, portionsMax: 3, conservationJours: 3, source: 'amorcage',
};

export const patesBeurre: Recette = {
  id: 'pates-beurre', nom: 'Pâtes au beurre', creneaux: ['dejeuner', 'diner'],
  lignes: [L('pates', 120, 'g', true), L('beurre', 20, 'g', true)],
  etapes: ['Cuire les pâtes.', 'Ajouter le beurre.'],
  tempsPreparationMin: 5, tempsCuissonMin: 10, materiel: ['plaques'],
  cuisine: 'italienne', etiquettes: [], proteinePrincipale: 'pates',
  transportable: true, portionsMax: 3, conservationJours: 3, source: 'amorcage',
};

const CUISINES = ['francaise', 'italienne', 'asiatique', 'mexicaine'];

export function recettesFixture(): Recette[] {
  const out: Recette[] = [];

  const proteines: [string, number, 'g' | 'unite'][] = [
    ['poulet', 150, 'g'], ['boeuf', 130, 'g'], ['oeuf', 3, 'unite'], ['lentilles', 90, 'g'],
  ];
  const feculents = ['riz_complet', 'pates'];
  const legumes = ['brocoli', 'courgette'];
  let i = 0;
  for (const [p, qp, up] of proteines) {
    for (const f of feculents) {
      for (const v of legumes) {
        out.push({
          id: `plat-${p}-${f}-${v}`, nom: `${p} ${f} ${v}`, creneaux: ['dejeuner', 'diner'],
          lignes: [L(p, qp, up, true), L(f, 100, 'g', true), L(v, 200, 'g', false), L('huile_olive', 10, 'ml', false)],
          etapes: ['Cuire le féculent.', 'Cuire la protéine et le légume.', 'Assembler.'],
          tempsPreparationMin: 10, tempsCuissonMin: 10, materiel: ['plaques'],
          cuisine: CUISINES[i % CUISINES.length] as string, etiquettes: [], proteinePrincipale: p,
          transportable: i % 2 === 0, portionsMax: 3, conservationJours: 3, source: 'amorcage',
        });
        i++;
      }
    }
  }
  out.push({
    id: 'plat-saumon-riz_complet-brocoli', nom: 'Saumon riz brocoli', creneaux: ['dejeuner', 'diner'],
    lignes: [L('saumon', 130, 'g', true), L('riz_complet', 100, 'g', true), L('brocoli', 200, 'g', false)],
    etapes: ['Cuire le riz.', 'Cuire le saumon au four.', 'Assembler.'],
    tempsPreparationMin: 10, tempsCuissonMin: 10, materiel: ['four'],
    cuisine: 'francaise', etiquettes: [], proteinePrincipale: 'saumon',
    transportable: false, portionsMax: 3, conservationJours: 3, source: 'amorcage',
  });

  const bases: { id: string; lignes: LigneRecette[]; materiel: Materiel[]; proteine: string }[] = [
    { id: 'porridge', lignes: [L('flocons_avoine', 80, 'g', true), L('lait', 300, 'ml', true)], materiel: ['plaques'], proteine: 'flocons_avoine' },
    { id: 'skyr', lignes: [L('skyr', 250, 'g', true), L('flocons_avoine', 60, 'g', true)], materiel: [], proteine: 'skyr' },
    { id: 'oeufs', lignes: [L('oeuf', 3, 'unite', true), L('pain_complet', 80, 'g', true)], materiel: ['plaques'], proteine: 'oeuf' },
    { id: 'tartines', lignes: [L('pain_complet', 100, 'g', true), L('beurre', 10, 'g', true), L('skyr', 100, 'g', true)], materiel: [], proteine: 'skyr' },
  ];
  for (const b of bases) {
    for (const fruit of ['banane', 'pomme']) {
      out.push({
        id: `pdj-${b.id}-${fruit}`, nom: `${b.id} ${fruit}`, creneaux: ['petit_dejeuner'],
        lignes: [...b.lignes, L(fruit, 1, 'unite', false)], etapes: ['Préparer et servir.'],
        tempsPreparationMin: 5, tempsCuissonMin: 0, materiel: b.materiel,
        cuisine: 'francaise', etiquettes: [], proteinePrincipale: b.proteine,
        transportable: false, portionsMax: 1, conservationJours: 0, source: 'amorcage',
      });
    }
  }

  const complements: { id: string; lignes: LigneRecette[]; materiel: Materiel[]; proteine: string }[] = [
    { id: 'amandes', lignes: [L('amandes', 15, 'g', true)], materiel: [], proteine: 'amandes' },
    { id: 'skyr', lignes: [L('skyr', 150, 'g', true)], materiel: [], proteine: 'skyr' },
    { id: 'oeuf', lignes: [L('oeuf', 1, 'unite', true), L('pain_complet', 30, 'g', true)], materiel: ['plaques'], proteine: 'oeuf' },
    { id: 'lait', lignes: [L('lait', 250, 'ml', true)], materiel: [], proteine: 'lait' },
  ];
  for (const fruit of ['pomme', 'banane']) {
    for (const c of complements) {
      out.push({
        id: `col-${fruit}-${c.id}`, nom: `${fruit} ${c.id}`, creneaux: ['collation'],
        lignes: [L(fruit, 1, 'unite', true), ...c.lignes], etapes: ['Servir.'],
        tempsPreparationMin: 3, tempsCuissonMin: 0, materiel: c.materiel,
        cuisine: 'francaise', etiquettes: [], proteinePrincipale: c.proteine,
        transportable: true, portionsMax: 1, conservationJours: 0, source: 'amorcage',
      });
    }
  }
  return out;
}

/** Petit catalogue d'accompagnements pour les tests : pain (gluten), fruit (fruit), skyr (laitier). */
export const CATALOGUE_ACCOMP: Accompagnement[] = [
  { id: 'pain', nom: 'Pain', ingredientId: 'pain_accomp', unite: 'g', pas: 30, pasMin: 1, pasMax: 4, libellePas: 'tranche', creneaux: ['petit_dejeuner', 'dejeuner', 'diner'] },
  { id: 'fruit', nom: 'Fruit', ingredientId: 'fruit_accomp', unite: 'unite', pas: 1, pasMin: 1, pasMax: 2, libellePas: 'fruit', creneaux: ['petit_dejeuner', 'dejeuner', 'diner'] },
  { id: 'skyr', nom: 'Skyr', ingredientId: 'skyr', unite: 'g', pas: 100, pasMin: 2, pasMax: 3, creneaux: ['petit_dejeuner', 'dejeuner', 'diner'] },
];
