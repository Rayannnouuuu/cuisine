// Usage : npm run donnees:valider [-- --strict]
// Valide data/ingredients.json et data/recettes/*.json contre data/ciqual-extrait.json.
// Affiche les erreurs groupées par fichier ; code de sortie 1 s'il y en a.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chargerIngredients, estAutorisee, evaluerRecette, GOUT_VIDE, validerAccompagnement, validerIngredient, validerRecette } from '../packages/core/src/index.ts';
import { PREFS_A, PREFS_B, PROFIL_A, PROFIL_B } from './profils.ts';
import type { Accompagnement, Creneau, ExtraitCiqual, Ingredient, IngredientSource, Recette } from '../packages/core/src/index.ts';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const strict = process.argv.includes('--strict');

function lire<T>(chemin: string, defaut: T): T {
  return existsSync(chemin) ? (JSON.parse(readFileSync(chemin, 'utf8')) as T) : defaut;
}

/** R18 : jamais d'entrée Ciqual à 0 kcal, sauf assaisonnement de placard sans famille (sel, eau…). */
function erreurKcalZero(i: IngredientSource, extrait: ExtraitCiqual): string | null {
  const c = extrait[i.ciqualCode];
  if (!c || c.pour100g.kcal !== 0) return null; // code absent : déjà signalé par validerIngredient
  if (i.placard && i.familles.length === 0) return null;
  return `${i.id} : l'entrée Ciqual ${i.ciqualCode} (${c.nom}) est à 0 kcal ; autorisé seulement pour un assaisonnement de placard sans famille`;
}

const erreurs = new Map<string, string[]>();
const ajouter = (fichier: string, msgs: string[]): void => {
  if (msgs.length) erreurs.set(fichier, [...(erreurs.get(fichier) ?? []), ...msgs]);
};

const extrait = lire<ExtraitCiqual>(join(racine, 'data/ciqual-extrait.json'), {});
const sources = lire<IngredientSource[]>(join(racine, 'data/ingredients.json'), []);

const fIng = 'data/ingredients.json';
const vus = new Set<string>();
for (const i of sources) {
  if (vus.has(i.id)) ajouter(fIng, [`${i.id} : identifiant en double`]);
  vus.add(i.id);
  ajouter(fIng, validerIngredient(i, extrait));
  const z = erreurKcalZero(i, extrait);
  if (z) ajouter(fIng, [z]);
}

let ings = new Map<string, Ingredient>();
const ingValides = sources.filter((i, n) => Object.hasOwn(extrait, i.ciqualCode) && sources.findIndex((j) => j.id === i.id) === n);
ings = chargerIngredients(ingValides, extrait);

const dossierRecettes = join(racine, 'data/recettes');
const fichiers = existsSync(dossierRecettes) ? readdirSync(dossierRecettes).filter((f) => f.endsWith('.json')).sort() : [];
const idsRecettes = new Map<string, string>();
let nbRecettes = 0;
const toutesRecettes = new Map<string, Recette>();
for (const f of fichiers) {
  const nom = `data/recettes/${f}`;
  for (const r of lire<Recette[]>(join(dossierRecettes, f), [])) {
    nbRecettes++;
    toutesRecettes.set(r.id, r);
    const autre = idsRecettes.get(r.id);
    if (autre) ajouter(nom, [`${r.id} : identifiant déjà utilisé dans ${autre}`]);
    idsRecettes.set(r.id, nom);
    ajouter(nom, validerRecette(r, ings));
  }
}

const fAcc = 'data/accompagnements.json';
const accompagnements = lire<Accompagnement[]>(join(racine, 'data/accompagnements.json'), []);
const idsAcc = new Set<string>();
for (const a of accompagnements) {
  if (idsAcc.has(a.id)) ajouter(fAcc, [`${a.id} : identifiant en double`]);
  idsAcc.add(a.id);
  ajouter(fAcc, validerAccompagnement(a, ings));
}

/** Couverture (Tasks 16 et 17), bloquante avec --strict. Un lundi : limites de semaine, déjeuners emportés pour A. */
function verifierCouverture(toutes: readonly Recette[], ings: ReadonlyMap<string, Ingredient>): string[] {
  const echecs: string[] = [];
  const exiger = (libelle: string, n: number, min: number): void => {
    console.log(`couverture : ${libelle} = ${n} (min ${min})`);
    if (n < min) echecs.push(`couverture : ${libelle} = ${n}, minimum ${min}`);
  };
  const LUNDI = '2026-12-07';
  const cr: Creneau[] = ['petit_dejeuner', 'collation', 'dejeuner', 'diner'];
  const compatibles = (c: Creneau, prefs: typeof PREFS_A, profil: typeof PROFIL_A): Recette[] =>
    toutes.filter((r) => estAutorisee(r, c, LUNDI, prefs, ings, GOUT_VIDE).ok
      && evaluerRecette(r, ings, 1).coutEur <= profil.budgets[c] * 1.1);
  // §7 : au moins 30 recettes compatibles par créneau pour le profil réel (A) ; B, volontairement contraint : 15.
  for (const c of cr) {
    exiger(`${c} compatibles A`, compatibles(c, PREFS_A, PROFIL_A).length, 30);
    exiger(`${c} compatibles B`, compatibles(c, PREFS_B, PROFIL_B).length, 15);
  }
  const pdj = toutes.filter((r) => r.creneaux.includes('petit_dejeuner'));
  const col = toutes.filter((r) => r.creneaux.includes('collation'));
  const plats = toutes.filter((r) => r.creneaux.includes('dejeuner') || r.creneaux.includes('diner'));
  const duree = (r: Recette): number => r.tempsPreparationMin + r.tempsCuissonMin;
  exiger('petits-déjeuners', pdj.length, 45);
  exiger('petits-déjeuners en 10 min', pdj.filter((r) => duree(r) <= 10).length, 30);
  exiger('collations', col.length, 35);
  exiger('collations en 5 min', col.filter((r) => duree(r) <= 5).length, 30);
  exiger('plats', plats.length, 110);
  exiger('plats transportables', plats.filter((r) => r.transportable).length, 45);
  exiger('plats pour restes', plats.filter((r) => r.portionsMax >= 2 && r.conservationJours >= 2 && r.conservationJours <= 3).length, 40);
  exiger('plats en 30 min', plats.filter((r) => duree(r) <= 30).length, 70);
  exiger('plats PST découverte', plats.filter((r) => r.proteinePrincipale === 'pst' && r.etiquettes.includes('decouverte')).length, 10);
  exiger('cuisines des plats', new Set(plats.map((r) => r.cuisine)).size, 6);
  exiger('plats avec 150 g de légumes', plats.filter((r) => evaluerRecette(r, ings, 1).legumesG >= 150).length, Math.ceil(0.8 * plats.length));
  // Plats compatibles B, tous temps confondus (temps max de semaine levé à 999 min) : le critère porte sur le régime,
  // l'allergie, le matériel et le budget ; le temps est déjà couvert par « compatibles B » ci-dessus.
  const vegB = (r: Recette, c: Creneau, max: number): boolean =>
    estAutorisee(r, c, LUNDI, { ...PREFS_B, tempsMaxMin: { semaine: { petit_dejeuner: 999, dejeuner: 999, collation: 999, diner: 999 }, weekend: PREFS_B.tempsMaxMin.weekend } }, ings, GOUT_VIDE).ok
    && evaluerRecette(r, ings, 1).coutEur <= max;
  exiger('plats compatibles B (≤ 3 €)', plats.filter((r) => vegB(r, r.creneaux.includes('dejeuner') ? 'dejeuner' : 'diner', 3)).length, 30);
  exiger('petits-déjeuners compatibles B (≤ 1,20 €)', pdj.filter((r) => vegB(r, 'petit_dejeuner', 1.2)).length, 15);
  exiger('collations compatibles B (≤ 0,80 €)', col.filter((r) => vegB(r, 'collation', 0.8)).length, 15);
  return echecs;
}

if (strict) ajouter('couverture', verifierCouverture([...idsRecettes.keys()].map((id) => toutesRecettes.get(id) as Recette), ings));

let total = 0;
for (const [fichier, msgs] of erreurs) {
  console.error(`\n${fichier} (${msgs.length} erreur${msgs.length > 1 ? 's' : ''})`);
  for (const m of msgs) console.error(`  - ${m}`);
  total += msgs.length;
}
console.log(`${sources.length} ingrédients, ${nbRecettes} recettes, ${accompagnements.length} accompagnements, ${total} erreur${total > 1 ? 's' : ''}.`);
process.exit(total > 0 ? 1 : 0);
