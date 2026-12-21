import { evaluerRecette, grammes } from './nutrition.ts';
import type { ExtraitCiqual } from './donnees.ts';
import { CRENEAUX, CRENEAUX_PRINCIPAUX } from './types.ts';
import type { Accompagnement, Creneau, Ingredient, IngredientSource, Materiel, Rayon, Recette } from './types.ts';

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

/** Quantité d'ingrédient écrite dans une étape (les durées et températures restent permises). */
const QUANTITE_ETAPE = /(?<![\p{L}\d])\d+(?:[.,]\d+)?\s*(?:kg|mg|g|ml|cl|dl|l|c\. ?à ?s\.|c\. ?à ?c\.|cuillères?|pincées?|gousses?|tranches?)(?![\p{L}\d])/iu;

/** Limites d'un plat plaisir (étiquette `plaisir`) : simple, sans restes. */
const PLAISIR = {
  etapes: 4, preparationMin: 10, totalMin: 30, lignes: 8, materiel: ['four', 'airfryer', 'plaques', 'micro_ondes'] as readonly Materiel[],
};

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
  r.etapes.forEach((t, n) => { if (QUANTITE_ETAPE.test(t)) err(`etape_quantite:${n + 1}`); });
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

  if (r.etiquettes.includes('plaisir')) {
    if (r.etapes.length > PLAISIR.etapes) err(`plaisir : ${r.etapes.length} étapes, au plus ${PLAISIR.etapes}`);
    if (r.tempsPreparationMin > PLAISIR.preparationMin) err(`plaisir : préparation ${r.tempsPreparationMin} min, au plus ${PLAISIR.preparationMin} min`);
    if (temps > PLAISIR.totalMin) err(`plaisir : temps total ${temps} min, au plus ${PLAISIR.totalMin} min`);
    if (r.lignes.length > PLAISIR.lignes) err(`plaisir : ${r.lignes.length} lignes, au plus ${PLAISIR.lignes}`);
    if (r.portionsMax !== 1) err(`plaisir : portionsMax ${r.portionsMax}, il doit valoir 1 (jamais de restes)`);
    for (const m of r.materiel) if (!PLAISIR.materiel.includes(m)) err(`plaisir : matériel ${m} non autorisé (four, airfryer, plaques, micro_ondes seulement)`);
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

const ACCOMP_KCAL: readonly [number, number] = [60, 360];

export function validerAccompagnement(a: Accompagnement, ings: ReadonlyMap<string, Ingredient>): string[] {
  const e: string[] = [];
  const id = vide(a.id) ? '(sans identifiant)' : a.id;
  const err = (m: string): void => { e.push(`${id} : ${m}`); };
  if (vide(a.id)) err('identifiant vide');
  if (vide(a.nom)) err('nom vide');
  if (!UNITES_LIGNE.includes(a.unite)) err(`unité inconnue : ${a.unite}`);
  const pasOk = positif(a.pas);
  if (!pasOk) err(`pas invalide (${a.pas}), il doit être > 0`);
  if (!(a.pasMin >= 1)) err(`pasMin invalide (${a.pasMin}), il doit être ≥ 1`);
  if (a.pasMin > a.pasMax) err(`pasMin (${a.pasMin}) supérieur à pasMax (${a.pasMax})`);
  if (a.pasMax > 6) err(`pasMax invalide (${a.pasMax}), il doit être ≤ 6`);
  if (a.creneaux.length === 0) err('aucun créneau');
  for (const c of a.creneaux) {
    if (!CRENEAUX.includes(c)) err(`créneau inconnu : ${c}`);
    else if (c === 'collation') err('créneau collation interdit');
  }
  const ing = ings.get(a.ingredientId);
  if (!ing) { err(`ingrédient inconnu : ${a.ingredientId}`); return e; }
  if (a.unite === 'unite' && !positif(ing.poidsUnitaireG)) { err(`unité unite sans poidsUnitaireG pour ${a.ingredientId}`); return e; }
  if (pasOk && positif(a.pasMin) && positif(a.pasMax)) {
    const kcal = (n: number): number => (ing.pour100g.kcal * grammes({ ingredientId: ing.id, quantite: n * a.pas, unite: a.unite, ajustable: false }, ing)) / 100;
    const [min, max] = ACCOMP_KCAL;
    const k1 = kcal(a.pasMin);
    const k2 = kcal(a.pasMax);
    if (k1 < min) err(`${Math.round(k1)} kcal à pasMin, sous le minimum de ${min} kcal`);
    if (k2 > max) err(`${Math.round(k2)} kcal à pasMax, au-dessus du maximum de ${max} kcal`);
  }
  return e;
}
