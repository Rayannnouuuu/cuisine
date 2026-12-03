// Lecture et validation de data/, partagées par valider-donnees.ts et generer-seed.ts.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chargerIngredients, validerAccompagnement, validerIngredient, validerRecette } from '../packages/core/src/index.ts';
import type { Accompagnement, ExtraitCiqual, Ingredient, IngredientSource, Recette } from '../packages/core/src/index.ts';

export function lire<T>(chemin: string, defaut: T): T {
  return existsSync(chemin) ? (JSON.parse(readFileSync(chemin, 'utf8')) as T) : defaut;
}

/** R18 : jamais d'entrée Ciqual à 0 kcal, sauf assaisonnement de placard sans famille (sel, eau…). */
function erreurKcalZero(i: IngredientSource, extrait: ExtraitCiqual): string | null {
  const c = extrait[i.ciqualCode];
  if (!c || c.pour100g.kcal !== 0) return null; // code absent : déjà signalé par validerIngredient
  if (i.placard && i.familles.length === 0) return null;
  return `${i.id} : l'entrée Ciqual ${i.ciqualCode} (${c.nom}) est à 0 kcal ; autorisé seulement pour un assaisonnement de placard sans famille`;
}

export interface DonneesLues {
  sources: IngredientSource[];
  ings: Map<string, Ingredient>;
  /** Recettes dans l'ordre des fichiers ; un identifiant en double garde la dernière occurrence. */
  recettes: Recette[];
  nbRecettes: number;
  accompagnements: Accompagnement[];
  /** Erreurs groupées par fichier. */
  erreurs: Map<string, string[]>;
}

export function lireEtValider(racine: string): DonneesLues {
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
  return { sources, ings, recettes: [...idsRecettes.keys()].map((id) => toutesRecettes.get(id) as Recette), nbRecettes, accompagnements, erreurs };
}
