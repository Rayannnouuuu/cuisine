export type Creneau = 'petit_dejeuner' | 'dejeuner' | 'collation' | 'diner';
export const CRENEAUX: readonly Creneau[] = ['petit_dejeuner', 'dejeuner', 'collation', 'diner'];
export const CRENEAUX_PRINCIPAUX: readonly Creneau[] = ['dejeuner', 'diner'];
export type Sexe = 'homme' | 'femme';
export type Activite = 'sedentaire' | 'legere' | 'moderee' | 'intense' | 'tres_intense';
export type Objectif = 'perte' | 'maintien' | 'prise';
export type Materiel = 'four' | 'micro_ondes' | 'airfryer' | 'mixeur' | 'plaques' | 'cuiseur_riz';
export type Rayon = 'fruits_legumes' | 'frais' | 'boucherie' | 'epicerie' | 'surgeles' | 'boulangerie';
export type Regime = 'aucun' | 'vegetarien' | 'vegan' | 'pescetarien' | 'sans_porc';
export interface Nutriments { kcal: number; proteines: number; glucides: number; lipides: number; sucres: number; fibres: number }
export interface IngredientSource {
  id: string; nom: string; ciqualCode: string;
  prix: number; unitePrix: 'kg' | 'L' | 'unite'; poidsUnitaireG?: number;
  conditionnement?: { quantite: number; unite: 'g' | 'ml' | 'unite' };
  rayon: Rayon; placard: boolean; familles: string[];
}
export interface Ingredient extends IngredientSource { pour100g: Nutriments }
export interface LigneRecette { ingredientId: string; quantite: number; unite: 'g' | 'ml' | 'unite'; ajustable: boolean }
export interface Recette {
  id: string; nom: string; creneaux: Creneau[]; lignes: LigneRecette[]; etapes: string[];
  tempsPreparationMin: number; tempsCuissonMin: number; materiel: Materiel[];
  cuisine: string; etiquettes: string[]; proteinePrincipale: string;
  transportable: boolean; portionsMax: number; conservationJours: number;
  source: 'amorcage' | 'ia' | 'manuelle';
}
export interface Profil {
  sexe: Sexe; age: number; tailleCm: number; poidsKg: number; activite: Activite; objectif: Objectif;
  deficitPct?: number; cibleManuelleKcal?: number;
  repartition: Record<Creneau, number>; budgets: Record<Creneau, number>;
  /** Budget des courses de la semaine (§7) ; présent, les budgets des repas en sont déduits (budgetsRepas). */
  budgetSemaineEur?: number;
  /** Objectif de perte de poids chiffré (suivi nutritionniste). */
  objectifPoids?: ObjectifPoids;
}
export interface Preferences {
  regime: Regime; famillesExclues: string[]; ingredientsExclus: string[];
  ingredientsAimes: string[]; cuisinesPreferees: string[];
  tempsMaxMin: { semaine: Record<Creneau, number>; weekend: Record<Creneau, number> };
  materiel: Materiel[]; joursDejeunerEmporte: number[];
  restes: { actif: boolean; portionsParCuisson: number; conservationMaxJours: number };
  varieteJours: number; varieteJoursFavori: number;
}
export interface Retour {
  recetteId: string; date: string;
  type: 'like' | 'dislike' | 'autre_chose' | 'favori' | 'retrait_favori' | 'exclusion' | 'retrait_exclusion';
}
export interface ModeleGout {
  recette: Record<string, number>; ingredient: Record<string, number>; etiquette: Record<string, number>;
  favoris: string[]; exclues: string[]; ecarteesJusquAu: Record<string, string>;
}
export type StatutRepas = 'prevu' | 'mange' | 'mange_ailleurs' | 'desactive';
export interface RepasPlanifie {
  date: string; creneau: Creneau; recetteId: string; facteur: number;
  nutriments: Nutriments; coutEur: number; poidsG: number; legumesG: number; satiete: number;
  origine: 'cuisine' | 'reste'; preparationId?: string; statut: StatutRepas;
  /** Accompagnement ajouté (§4.12) : nutriments, coutEur, poidsG et satiete sont alors les totaux plat + accompagnement. */
  accompagnement?: AccompagnementPlanifie;
}
/** Accompagnement du catalogue : une quantité de `pas` par pas, de `pasMin` à `pasMax` pas. */
export interface Accompagnement {
  id: string; nom: string; ingredientId: string; unite: 'g' | 'ml' | 'unite';
  pas: number; pasMin: number; pasMax: number; libellePas?: string; creneaux: Creneau[];
}
export interface AccompagnementPlanifie {
  id: string; ingredientId: string; quantite: number; unite: 'g' | 'ml' | 'unite';
  nutriments: Nutriments; coutEur: number; poidsG: number;
}
export interface Preparation { id: string; recetteId: string; dateCuisson: string; facteurs: number[]; dateLimite: string }
export type Relachement = 'variete' | 'budget' | 'calories';
export interface AjustementsJour { desactives: Creneau[]; mangeAilleurs: Partial<Record<Creneau, number | null>>; passes: Partial<Record<Creneau, number>> }
export interface CiblesJour { cibleJourKcal: number; cibles: Partial<Record<Creneau, number>>; ecartKcal: number; modifie: boolean }
export interface PlanJour { date: string; cibles: CiblesJour; repas: RepasPlanifie[]; relachements: Relachement[]; avertissements: string[] }
export const AJUSTEMENTS_VIDES: AjustementsJour = { desactives: [], mangeAilleurs: {}, passes: {} };
export const GOUT_VIDE: ModeleGout = { recette: {}, ingredient: {}, etiquette: {}, favoris: [], exclues: [], ecarteesJusquAu: {} };

/** Rythme de perte, en kg par semaine. */
export type RythmePerte = 0.25 | 0.5 | 0.75;
export interface ObjectifPoids {
  poidsViseKg: number; rythmeKgSemaine: RythmePerte; poidsDepartKg: number; dateDepart: string;
}
export interface Pesee { date: string; poidsKg: number }
export type MomentFringale = 'matin' | 'apres_midi' | 'soir';
/** `moments` vide = « Non ». */
export interface Fringale { date: string; moments: MomentFringale[] }
export type TailleEcart = 'petit' | 'moyen' | 'gros';
export interface Ecart { id: string; date: string; taille: TailleEcart }
export type RaisonAjustement = 'depart' | 'manuel' | 'lente' | 'plancher' | 'dans_le_rythme' | 'rapide';
export interface AjustementCible {
  date: string; ancienneKcal: number; nouvelleKcal: number; raison: RaisonAjustement;
  penteKgSemaine: number | null; rythmeKgSemaine: number;
}
