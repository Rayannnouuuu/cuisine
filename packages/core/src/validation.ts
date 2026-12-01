import { evaluerRecette, grammes } from './nutrition.ts';
import type { ExtraitCiqual } from './donnees.ts';
import { CRENEAUX, CRENEAUX_PRINCIPAUX } from './types.ts';
import type { Creneau, Ingredient, IngredientSource, Materiel, Rayon, Recette } from './types.ts';

export const FAMILLES: readonly string[] = [
  'viande', 'poulet', 'boeuf', 'porc', 'agneau', 'poisson', 'fruits_de_mer', 'oeuf', 'laitier', 'gluten',
  'fruits_a_coque', 'arachide', 'soja', 'sesame', 'legume', 'fruit', 'feculent', 'legumineuse', 'miel',
];

/** kcal à facteur 1. */
export const BANDES_KCAL: Record<Creneau, [number, number]> = {
  petit_dejeuner: [350, 600], dejeuner: [500, 750], collation: [150, 300], diner: [500, 750],
};

export const TEMPS_MAX_DEFAUT: { semaine: Record<Creneau, number>; weekend: Record<Creneau, number> } = {
  semaine: { petit_dejeuner: 10, dejeuner: 20, collation: 5, diner: 30 },
  weekend: { petit_dejeuner: 20, dejeuner: 45, collation: 5, diner: 45 },
};

export const RAYONS: readonly Rayon[] = ['fruits_legumes', 'frais', 'boucherie', 'epicerie', 'surgeles', 'boulangerie'];
export const MATERIELS: readonly Materiel[] = ['four', 'micro_ondes', 'airfryer', 'mixeur', 'plaques', 'cuiseur_riz'];

const UNITES_PRIX: readonly string[] = ['kg', 'L', 'unite'];
const UNITES_LIGNE: readonly string[] = ['g', 'ml', 'unite'];

const positif = (n: unknown): boolean => typeof n === 'number' && Number.isFinite(n) && n > 0;
const vide = (s: unknown): boolean => typeof s !== 'string' || s.trim() === '';

export function validerIngredient(i: IngredientSource, extrait: ExtraitCiqual): string[] {
  const e: string[] = [];
  const id = vide(i.id) ? '(sans identifiant)' : i.id;
  const err = (m: string): void => { e.push(`${id} : ${m}`); };
  if (vide(i.id)) err('identifiant vide');
  if (vide(i.nom)) err('nom vide');
  if (!Object.hasOwn(extrait, i.ciqualCode)) err(`code Ciqual ${i.ciqualCode} absent de l'extrait`);
  if (!positif(i.prix)) err(`prix invalide (${i.prix}), il doit être > 0`);
  if (!UNITES_PRIX.includes(i.unitePrix)) err(`unité de prix inconnue : ${i.unitePrix}`);
  if (i.unitePrix === 'unite' && !positif(i.poidsUnitaireG)) err('prix à l\'unité sans poidsUnitaireG');
  if (i.poidsUnitaireG !== undefined && !positif(i.poidsUnitaireG)) err(`poidsUnitaireG invalide (${i.poidsUnitaireG})`);
  if (i.conditionnement && !positif(i.conditionnement.quantite)) err(`conditionnement : quantité invalide (${i.conditionnement.quantite})`);
  if (!RAYONS.includes(i.rayon)) err(`rayon inconnu : ${i.rayon}`);
  for (const f of i.familles) if (!FAMILLES.includes(f)) err(`famille hors vocabulaire : ${f}`);
  return e;
}

export function validerRecette(r: Recette, ings: ReadonlyMap<string, Ingredient>): string[] {
  const e: string[] = [];
  const id = vide(r.id) ? '(sans identifiant)' : r.id;
  const err = (m: string): void => { e.push(`${id} : ${m}`); };
  if (vide(r.id)) err('identifiant vide');
  if (vide(r.nom)) err('nom vide');

  if (r.creneaux.length === 0) err('aucun créneau');
  const vus = new Set<string>();
  for (const c of r.creneaux) {
    if (!CRENEAUX.includes(c)) err(`créneau inconnu : ${c}`);
    else if (vus.has(c)) err(`créneau en doublon : ${c} (deux fois)`);
    vus.add(c);
  }
  const creneaux = [...vus].filter((c): c is Creneau => CRENEAUX.includes(c as Creneau));

  if (r.etapes.length === 0) err('aucune étape');
  if (vide(r.proteinePrincipale)) err('protéine principale vide');

  let lignesOk = true;
  for (const l of r.lignes) {
    if (!positif(l.quantite)) err(`ligne ${l.ingredientId} : quantité invalide (${l.quantite}), elle doit être > 0`);
    if (!UNITES_LIGNE.includes(l.unite)) err(`ligne ${l.ingredientId} : unité inconnue : ${l.unite}`);
    const ing = ings.get(l.ingredientId);
    if (!ing) { err(`ingrédient inconnu : ${l.ingredientId}`); lignesOk = false; continue; }
    if (!positif(l.quantite)) lignesOk = false;
    if (l.unite === 'unite') {
      try { grammes(l, ing); } catch (x) { err(`ligne ${l.ingredientId} : poidsUnitaireG manquant ou invalide (${(x as Error).message})`); lignesOk = false; }
    }
  }
  if (r.lignes.length === 0) err('aucune ligne');
  else if (!r.lignes.some((l) => l.ajustable)) err('aucune ligne ajustable');

  for (const m of r.materiel) if (!MATERIELS.includes(m)) err(`matériel inconnu : ${m}`);

  const temps = r.tempsPreparationMin + r.tempsCuissonMin;
  if (!(r.tempsPreparationMin >= 0) || !(r.tempsCuissonMin >= 0)) err('temps négatif ou invalide');
  else {
    for (const c of creneaux) {
      const max = TEMPS_MAX_DEFAUT.weekend[c];
      if (temps > max) err(`temps total ${temps} min supérieur au maximum week-end de ${max} min pour ${c}`);
    }
  }

  if (r.portionsMax >= 2 && !(r.conservationJours >= 1)) err('portionsMax ≥ 2 mais conservation inférieure à 1 jour');
  if (r.portionsMax >= 2) {
    for (const c of creneaux) if (!CRENEAUX_PRINCIPAUX.includes(c)) err(`restes impossibles sur le créneau ${c} (déjeuner ou dîner seulement)`);
  }

  if (lignesOk && r.lignes.length > 0) {
    try {
      const kcal = evaluerRecette(r, ings, 1).nutriments.kcal;
      for (const c of creneaux) {
        const [min, max] = BANDES_KCAL[c];
        if (!(kcal >= min && kcal <= max)) err(`${Math.round(kcal)} kcal à facteur 1 hors de la bande ${min}-${max} kcal pour ${c}`);
      }
    } catch (x) {
      err(`évaluation impossible : ${(x as Error).message}`);
    }
  }
  return e;
}
