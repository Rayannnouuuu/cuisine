// Usage : npm run donnees:valider [-- --strict]
// Valide data/ingredients.json et data/recettes/*.json contre data/ciqual-extrait.json.
// Affiche les erreurs groupées par fichier ; code de sortie 1 s'il y en a.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chargerIngredients, validerIngredient, validerRecette } from '../packages/core/src/index.ts';
import type { ExtraitCiqual, Ingredient, IngredientSource, Recette } from '../packages/core/src/index.ts';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const strict = process.argv.includes('--strict');

function lire<T>(chemin: string, defaut: T): T {
  return existsSync(chemin) ? (JSON.parse(readFileSync(chemin, 'utf8')) as T) : defaut;
}

/** R18 : jamais d'entrée Ciqual entièrement à zéro, sauf assaisonnement de placard sans famille (sel, eau…). */
export function erreurToutZero(i: IngredientSource, extrait: ExtraitCiqual): string | null {
  const c = extrait[i.ciqualCode];
  if (!c) return null; // déjà signalé par validerIngredient
  const p = c.pour100g;
  const tout0 = p.kcal === 0 && p.proteines === 0 && p.glucides === 0 && p.lipides === 0 && p.sucres === 0 && p.fibres === 0;
  if (!tout0) return null;
  if (i.placard && i.familles.length === 0) return null;
  return `${i.id} : l'entrée Ciqual ${i.ciqualCode} (${c.nom}) est entièrement à zéro ; autorisé seulement pour un assaisonnement de placard sans famille`;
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
  const z = erreurToutZero(i, extrait);
  if (z) ajouter(fIng, [z]);
}

let ings = new Map<string, Ingredient>();
const ingValides = sources.filter((i, n) => Object.hasOwn(extrait, i.ciqualCode) && sources.findIndex((j) => j.id === i.id) === n);
ings = chargerIngredients(ingValides, extrait);

const dossierRecettes = join(racine, 'data/recettes');
const fichiers = existsSync(dossierRecettes) ? readdirSync(dossierRecettes).filter((f) => f.endsWith('.json')).sort() : [];
const idsRecettes = new Map<string, string>();
let nbRecettes = 0;
for (const f of fichiers) {
  const nom = `data/recettes/${f}`;
  for (const r of lire<Recette[]>(join(dossierRecettes, f), [])) {
    nbRecettes++;
    const autre = idsRecettes.get(r.id);
    if (autre) ajouter(nom, [`${r.id} : identifiant déjà utilisé dans ${autre}`]);
    idsRecettes.set(r.id, nom);
    ajouter(nom, validerRecette(r, ings));
  }
}

if (strict) console.log('couverture : à venir');

let total = 0;
for (const [fichier, msgs] of erreurs) {
  console.error(`\n${fichier} (${msgs.length} erreur${msgs.length > 1 ? 's' : ''})`);
  for (const m of msgs) console.error(`  - ${m}`);
  total += msgs.length;
}
console.log(`${sources.length} ingrédients, ${nbRecettes} recettes, ${total} erreur${total > 1 ? 's' : ''}.`);
process.exit(total > 0 ? 1 : 0);
