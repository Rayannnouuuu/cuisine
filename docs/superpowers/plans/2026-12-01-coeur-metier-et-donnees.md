# Cœur métier et données — Plan d'implémentation (plan 1/3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** construire le module TypeScript pur qui calcule les besoins, planifie les repas (y compris les restes), gère les remplacements et la liste de courses, ainsi que les données (Ciqual, ingrédients et prix, ~190 recettes d'amorçage), avec des tests qui vérifient les critères d'acceptation 1 à 6, 11 et 13 du cahier des charges.

**Architecture :** un paquet `@cuisine/core` sans dépendance d'exécution, sans API Node ni Deno, en ESM avec des imports relatifs suffixés `.ts`. Il sera importé tel quel par les Edge Functions Supabase (plan 2) et par la PWA (plan 3). Les données vivent dans `data/` en JSON versionné. Les scripts Node (`scripts/`) importent Ciqual et valident les données avec les fonctions du cœur.

**Tech Stack :** Node 22, npm workspaces, TypeScript (strict), Vitest, tsx (scripts), fast-xml-parser (import Ciqual uniquement).

**Spec :** `docs/superpowers/specs/2026-11-30-cahier-des-charges-idees-repas-design.md`. Le lire avant de commencer ; les § cités ci-dessous y renvoient.

**Plans suivants (non couverts ici) :**
- plan 2 : Supabase (schéma, RLS, Edge Functions, pg_cron, Web Push) ;
- plan 3 : PWA iPhone (écrans, hors connexion, ajout à l'écran d'accueil).

Ils seront écrits une fois ce plan livré, à partir des interfaces fixées ici.

## Global Constraints

**Code du paquet `@cuisine/core`**
- `packages/core/src/` n'importe **rien** d'externe : ni npm, ni `node:*`, ni `Deno`. Imports relatifs avec l'extension `.ts`.
- Identifiants métier **en français**, comme dans le cahier des charges : `recette`, `creneau`, `cible`…
- Dates au format `YYYY-MM-DD`, toujours manipulées en UTC via `dates.ts`. Jour de semaine : 0 = dimanche … 6 = samedi.
- Tout aléa passe par `ctx.rng` (fonction `() => number` créée par `creerRng(graine)`). À graine égale, le plan est identique.

**Valeurs reprises du cahier des charges**
- Besoin calorique :
  - Mifflin-St Jeor ; activité 1,2 / 1,375 / 1,55 / 1,725 / 1,9 ;
  - perte −15 % par défaut, −20 % au maximum ; prise +10 % ;
  - cible jamais sous le métabolisme de base ; arrondi à 10 kcal (§5.1).
- Répartition par défaut 25 / 35 / 10 / 30. Repas restant ≥ 70 % de sa cible normale, ≤ 45 % de la journée (§5.2).
- Tolérances (§5.3) :
  - calories d'un repas ±10 %, relâché ±20 % ;
  - calories de la journée ±5 %, relâché ±10 %, jours non modifiés uniquement ;
  - budget d'un repas +10 %, relâché +25 %.
- Ordre de relâchement : variété → budget → calories. Les exclusions strictes ne sont jamais relâchées (§4.4).
- Facteur de portion entre ×0,75 et ×1,5 (§5.6).
- Satiété (§5.4) :
  - petit-déjeuner : protéines ≥ 15 g, fibres ≥ 5 g ;
  - déjeuner et dîner : protéines ≥ 25 g, fibres ≥ 7 g, légumes ≥ 150 g ;
  - collation : protéines ≥ 8 g **ou** fibres ≥ 4 g ;
  - journée : protéines ≥ 1,2 g/kg, fibres ≥ 30 g.
- Variété : même plat ≥ 7 jours (favori 4), pas la même protéine principale à deux repas principaux consécutifs, au plus 2 plats d'une même cuisine par jour. Les portions d'une même cuisson sont exemptées (§5.5).
- Restes : déjeuner et dîner seulement ; 2 portions par défaut (de 2 à 4) ; conservation ≤ 3 jours ; jamais deux portions de la même cuisson le même jour ; priorité aux déjeuners à emporter (§4.11).
- Temps maximum par défaut (§4.3) :
  - semaine : 10 / 20 / 5 / 30 min ;
  - week-end : 20 / 45 / 5 / 45 min ;
  - ordre petit-déj / déjeuner / collation / dîner.

**Données**
- Nutrition **uniquement** depuis Ciqual (ANSES). Source citée dans `data/README.md` (§6.1).
- Quantités des recettes à l'état acheté (cru).
- Profil réel pour l'amorçage (§14) :
  - pas de poisson ni de fruits de mer ;
  - viandes : poulet et bœuf uniquement ;
  - une dizaine de recettes « découverte » aux protéines de soja texturées (PST) ;
  - matériel complet ;
  - 5 € par repas ;
  - restes acceptés.

## Review Focus

1. **Profil aberrant** (âge 0, poids 0, taille 0, valeurs non numériques) : `besoinCalorique` lève une `RangeError` qui nomme le champ, au lieu de produire une cible absurde. Testé à la Task 2.
2. **Ligne de recette en `unite` sans `poidsUnitaireG`** : `evaluerRecette` lève une erreur explicite contenant l'id de l'ingrédient, et le validateur la signale. Testé aux Tasks 4 et 13.
3. **Tous les repas désactivés ou mangés ailleurs** : le plan est vide, avec l'avertissement `aucun_repas_a_planifier`, sans exception. Testé à la Task 9.
4. **Préférences impossibles** (aucune recette compatible) : avertissement `aucune_recette:<creneau>` après tous les relâchements, sans exception, et les autres créneaux restent planifiés. Testé à la Task 9.
5. **Prix utilisateur ≤ 0, `NaN` ou infini** : ignoré, on retombe sur le prix par défaut. Testé à la Task 4.

---

## Structure des fichiers

```
package.json                 workspaces, scripts racine
tsconfig.base.json
.gitignore                   node_modules, data/sources/
packages/core/
  package.json  tsconfig.json  tsconfig.test.json
  src/
    types.ts          types du domaine (aucune logique)
    dates.ts          ajouterJours, jourSemaine, estWeekend, ecartJours
    rng.ts            creerRng
    calories.ts       métabolisme de base, besoin calorique, validations du profil
    repartition.ts    répartition par défaut, ciblesRepas (§5.2)
    nutrition.ts      grammes, coût, evaluerRecette, facteurPourCible
    satiete.ts        score et objectifs de satiété
    regles.ts         familles exclues, estAutorisee
    gout.ts           modèle de goût appris
    variete.ts        violeVariete
    planificateur.ts  planifierJour (sélection + relâchement)
    horizon.ts        planifierHorizon, restes, deplacerReste
    remplacement.ts   remplacerRepas, regenererJour
    courses.ts        listeCourses
    donnees.ts        chargerIngredients (fusion des sources et de l'extrait Ciqual)
    validation.ts     validerIngredient, validerRecette (réutilisés par l'IA en V2)
    index.ts          réexports
  test/
    fixtures.ts       ingrédients et recettes de test
    *.test.ts
    acceptation.test.ts   critères 2-6, 11, 13 sur les vraies données
data/
  README.md                 sources, licence, conventions
  ciqual-extrait.json       nutriments Ciqual (tous les aliments, 6 constituants)
  ingredients.json          ~250 ingrédients : prix, rayon, familles, code Ciqual
  recettes/petit-dejeuner.json  recettes/collation.json  recettes/plats.json
scripts/
  import-ciqual.ts          XML Ciqual → data/ciqual-extrait.json
  valider-donnees.ts        validation complète des données, code de sortie ≠ 0 en cas d'erreur
```

---

### Task 1 : Socle du dépôt, types, dates, aléa

**Files :**
- Create : `package.json`, `tsconfig.base.json`, `.gitignore`, `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/tsconfig.test.json`, `packages/core/src/types.ts`, `packages/core/src/dates.ts`, `packages/core/src/rng.ts`, `packages/core/src/index.ts`
- Test : `packages/core/test/dates.test.ts`, `packages/core/test/rng.test.ts`

**Interfaces :**
- Produces : tous les types ci-dessous (fichier `types.ts`, à recopier tel quel), plus :
  - `ajouterJours(date: string, n: number): string`
  - `jourSemaine(date: string): number`
  - `estWeekend(date: string): boolean`
  - `ecartJours(de: string, a: string): number` (a − de, en jours)
  - `creerRng(graine: number): () => number` (mulberry32, valeurs dans [0, 1))

```ts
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
}
export interface Preferences {
  regime: Regime; famillesExclues: string[]; ingredientsExclus: string[];
  ingredientsAimes: string[]; cuisinesPreferees: string[];
  tempsMaxMin: { semaine: Record<Creneau, number>; weekend: Record<Creneau, number> };
  materiel: Materiel[]; joursDejeunerEmporte: number[];
  restes: { actif: boolean; portionsParCuisson: number; conservationMaxJours: number };
  varieteJours: number; varieteJoursFavori: number;
}
export interface Retour { recetteId: string; date: string; type: 'like' | 'dislike' | 'autre_chose' | 'favori' | 'retrait_favori' | 'exclusion' }
export interface ModeleGout {
  recette: Record<string, number>; ingredient: Record<string, number>; etiquette: Record<string, number>;
  favoris: string[]; exclues: string[]; ecarteesJusquAu: Record<string, string>;
}
export type StatutRepas = 'prevu' | 'mange' | 'mange_ailleurs' | 'desactive';
export interface RepasPlanifie {
  date: string; creneau: Creneau; recetteId: string; facteur: number;
  nutriments: Nutriments; coutEur: number; poidsG: number; legumesG: number; satiete: number;
  origine: 'cuisine' | 'reste'; preparationId?: string; statut: StatutRepas;
}
export interface Preparation { id: string; recetteId: string; dateCuisson: string; facteurs: number[]; dateLimite: string }
export type Relachement = 'variete' | 'budget' | 'calories';
export interface AjustementsJour { desactives: Creneau[]; mangeAilleurs: Partial<Record<Creneau, number | null>>; passes: Partial<Record<Creneau, number>> }
export interface CiblesJour { cibleJourKcal: number; cibles: Partial<Record<Creneau, number>>; ecartKcal: number; modifie: boolean }
export interface PlanJour { date: string; cibles: CiblesJour; repas: RepasPlanifie[]; relachements: Relachement[]; avertissements: string[] }
export const AJUSTEMENTS_VIDES: AjustementsJour = { desactives: [], mangeAilleurs: {}, passes: {} };
export const GOUT_VIDE: ModeleGout = { recette: {}, ingredient: {}, etiquette: {}, favoris: [], exclues: [], ecarteesJusquAu: {} };
```

- [ ] **Step 1 : créer le socle**
  - `package.json` racine : `"private": true`, `"type": "module"`, `"workspaces": ["packages/*"]`, `"engines": {"node": ">=22"}`.
  - Scripts : `test` = `npm test -w @cuisine/core`, `typecheck` = `npm run typecheck -w @cuisine/core`, `donnees:ciqual` = `tsx scripts/import-ciqual.ts`, `donnees:valider` = `tsx scripts/valider-donnees.ts`.
  - Installer en devDependencies racine : `npm i -D typescript vitest tsx fast-xml-parser @types/node`.
  - `tsconfig.base.json` : `strict`, `noUncheckedIndexedAccess`, `target ES2022`, `module ESNext`, `moduleResolution bundler`, `allowImportingTsExtensions`, `noEmit`, `verbatimModuleSyntax`, `lib ["ES2022"]`.
  - `packages/core/tsconfig.json` : étend la base, `include ["src"]`, `types []`. C'est ce qui garantit l'absence d'API Node dans `src`.
  - `tsconfig.test.json` : `include ["src","test"]`, `types ["node"]`.
  - `packages/core/package.json` : `"name": "@cuisine/core"`, `"type": "module"`, `"exports": "./src/index.ts"`, scripts `test` = `vitest run` et `typecheck` = `tsc -p tsconfig.json && tsc -p tsconfig.test.json`.

- [ ] **Step 2 : écrire les tests qui échouent**

```ts
// dates.test.ts
expect(ajouterJours('2026-12-30', 3)).toBe('2027-01-02');
expect(ajouterJours('2026-03-28', 1)).toBe('2026-03-29');   // passage à l'heure d'été sans effet
expect(jourSemaine('2026-12-01')).toBe(2);                  // mardi
expect(estWeekend('2026-12-05')).toBe(true);                // samedi
expect(estWeekend('2026-12-06')).toBe(true);                // dimanche
expect(estWeekend('2026-12-07')).toBe(false);
expect(ecartJours('2026-12-01', '2026-12-08')).toBe(7);
// rng.test.ts
const a = creerRng(42), b = creerRng(42);
const sa = [a(), a(), a()], sb = [b(), b(), b()];
expect(sa).toEqual(sb);
sa.forEach(x => { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); });
expect(creerRng(43)()).not.toBe(creerRng(42)());
```

- [ ] **Step 3 :** `npm test`. Attendu : FAIL, modules introuvables.
- [ ] **Step 4 : implémenter `types.ts`, `dates.ts` et `rng.ts`.** Utiliser `Date.UTC` et `getUTCDay`. `index.ts` réexporte tout.
- [ ] **Step 5 :** `npm test && npm run typecheck`. Attendu : PASS, aucune erreur TypeScript.
- [ ] **Step 6 :** `git add -A && git commit -m "chore(core): socle du dépôt, types du domaine, dates et aléa"`

---

### Task 2 : Besoin calorique (§5.1)

**Files :** Create `packages/core/src/calories.ts` · Test `packages/core/test/calories.test.ts`

**Interfaces :**
- Produces :
  - `FACTEURS_ACTIVITE: Record<Activite, number>`
  - `metabolismeBase(p: Pick<Profil,'sexe'|'age'|'tailleCm'|'poidsKg'>): number` (non arrondi)
  - `validerProfil(p: Profil): string[]` (noms des champs invalides)
  - `validerCibleManuelle(kcal: number, mb: number): { ok: true } | { ok: false; raison: string }`
  - `besoinCalorique(p: Profil): { mb: number; depense: number; cible: number; source: 'calcul' | 'manuel' }`
- **Plages valides :**
  - âge : 14 à 100 ans ;
  - taille : 120 à 230 cm ;
  - poids : 30 à 300 kg ;
  - nombres finis.
- **Règles de calcul :**
  - `deficitPct` est borné à [5, 20], 15 par défaut ;
  - `cible = arrondi10(max(depense × facteurObjectif, mb))` ;
  - une cible manuelle valide (≥ mb) est arrondie à 10 et marque `source: 'manuel'` ; une cible manuelle invalide est ignorée.

- [ ] **Step 1 : écrire les tests qui échouent.** `PROFIL_TEST` = homme, 30 ans, 180 cm, 80 kg, `moderee`, `maintien`, répartition et budgets quelconques.

```ts
expect(metabolismeBase(PROFIL_TEST)).toBe(1780);
expect(metabolismeBase({ sexe: 'femme', age: 30, tailleCm: 165, poidsKg: 60 })).toBeCloseTo(1320.25, 2);
expect(besoinCalorique(PROFIL_TEST)).toEqual({ mb: 1780, depense: 2759, cible: 2760, source: 'calcul' });
expect(besoinCalorique({ ...PROFIL_TEST, objectif: 'perte' }).cible).toBe(2350);
expect(besoinCalorique({ ...PROFIL_TEST, objectif: 'prise' }).cible).toBe(3030);
expect(besoinCalorique({ ...PROFIL_TEST, activite: 'sedentaire', objectif: 'perte', deficitPct: 20 }).cible).toBe(1780); // plancher = MB
expect(besoinCalorique({ ...PROFIL_TEST, activite: 'sedentaire', objectif: 'perte', deficitPct: 35 }).cible).toBe(1780); // borné à 20 %
expect(besoinCalorique({ ...PROFIL_TEST, cibleManuelleKcal: 2504 })).toMatchObject({ cible: 2500, source: 'manuel' });
expect(besoinCalorique({ ...PROFIL_TEST, cibleManuelleKcal: 1500 })).toMatchObject({ cible: 2760, source: 'calcul' });
expect(validerCibleManuelle(1500, 1780).ok).toBe(false);
// Review Focus 1
expect(validerProfil({ ...PROFIL_TEST, age: 0, poidsKg: Number.NaN })).toEqual(['age', 'poidsKg']);
expect(() => besoinCalorique({ ...PROFIL_TEST, tailleCm: 0 })).toThrow(/tailleCm/);
```

- [ ] **Step 2 :** `npx vitest run test/calories.test.ts` (dans `packages/core`). Attendu : FAIL.
- [ ] **Step 3 : implémenter `calories.ts`.** `besoinCalorique` lève `RangeError(\`Profil invalide : ${champs.join(', ')}\`)` si `validerProfil` n'est pas vide.
- [ ] **Step 4 :** relancer le test. Attendu : PASS.
- [ ] **Step 5 :** `git add -A && git commit -m "feat(core): besoin calorique (Mifflin-St Jeor, plancher MB)"`

---

### Task 3 : Cibles des repas et rééquilibrage (§5.2)

**Files :** Create `packages/core/src/repartition.ts` · Test `packages/core/test/repartition.test.ts`

**Interfaces :**
- Produces :
  - `REPARTITION_DEFAUT: Record<Creneau, number>` = `{ petit_dejeuner: 25, dejeuner: 35, collation: 10, diner: 30 }`
  - `validerRepartition(r: Record<Creneau, number>): { ok: true } | { ok: false; raison: string }` : la somme des parts non nulles doit faire 100, et chaque part ≤ 45.
  - `ciblesRepas(cibleJourKcal: number, repartition: Record<Creneau, number>, aj: AjustementsJour): CiblesJour`

**Algorithme de `ciblesRepas`, à respecter :**

1. `base_s = cible × r_s / 100` pour chaque créneau dont `r_s > 0`.
2. `consomme` = somme des `passes[s]` + somme des `mangeAilleurs[s]` numériques + somme des `base_s` dont `mangeAilleurs[s] === null`.
3. `S` = créneaux avec `r_s > 0`, ni désactivés, ni passés, ni mangés ailleurs.
4. `E = cible − consomme`.
5. Répartir `E` sur `S` au prorata des `base_s`, par remplissage itératif :
   - bornes de chaque créneau : `[0,7 × base_s ; 0,45 × cible]` ;
   - à chaque tour, fixer les créneaux hors bornes à leur borne ;
   - répartir le reste entre les créneaux libres ;
   - recommencer jusqu'à stabilité.
6. `ecartKcal = Σ cibles (non arrondies) + consomme − cible`.
7. `modifie = desactives.length > 0 || Object.keys(mangeAilleurs).length > 0`.
8. Les cibles sont arrondies à l'entier en fin de calcul.

- [ ] **Step 1 : écrire les tests qui échouent** (cible 2760, `R = REPARTITION_DEFAUT`)

```ts
expect(ciblesRepas(2760, R, AJUSTEMENTS_VIDES)).toEqual({ cibleJourKcal: 2760, cibles: { petit_dejeuner: 690, dejeuner: 966, collation: 276, diner: 828 }, ecartKcal: 0, modifie: false });
const saut = ciblesRepas(2760, R, { desactives: ['petit_dejeuner'], mangeAilleurs: {}, passes: {} });
expect(saut.cibles).toEqual({ dejeuner: 1242, collation: 380, diner: 1139 });   // 45 % / ≈14 % / ≈41 %
expect(Math.abs(saut.ecartKcal)).toBeLessThan(1); expect(saut.modifie).toBe(true);
const resto900 = ciblesRepas(2760, R, { desactives: [], mangeAilleurs: { dejeuner: 900 }, passes: { petit_dejeuner: 690 } });
expect(resto900.cibles).toEqual({ collation: 293, diner: 878 });
const resto1500 = ciblesRepas(2760, R, { desactives: [], mangeAilleurs: { dejeuner: 1500 }, passes: { petit_dejeuner: 690 } });
expect(resto1500.cibles).toEqual({ collation: 193, diner: 580 });             // plancher 70 %
expect(resto1500.ecartKcal).toBeCloseTo(202.8, 1);
const inconnu = ciblesRepas(2760, R, { desactives: [], mangeAilleurs: { dejeuner: null }, passes: {} });
expect(inconnu.cibles).toEqual({ petit_dejeuner: 690, collation: 276, diner: 828 });
// Review Focus 3
const rien = ciblesRepas(2760, { petit_dejeuner: 0, dejeuner: 0, collation: 0, diner: 0 }, AJUSTEMENTS_VIDES);
expect(rien.cibles).toEqual({}); expect(rien.ecartKcal).toBe(-2760);
expect(validerRepartition({ petit_dejeuner: 0, dejeuner: 50, collation: 10, diner: 40 }).ok).toBe(false);
expect(validerRepartition(R).ok).toBe(true);
```

- [ ] **Step 2 :** lancer le test. Attendu : FAIL.
- [ ] **Step 3 : implémenter `repartition.ts`** selon l'algorithme ci-dessus.
- [ ] **Step 4 :** lancer le test. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(core): cibles des repas et rééquilibrage (repas sauté, mangé ailleurs)`.

---

### Task 4 : Nutrition, coût et mise à l'échelle (§4.2, §5.6 étape 2)

**Files :**
- Create : `packages/core/src/nutrition.ts`, `packages/core/test/fixtures.ts`
- Test : `packages/core/test/nutrition.test.ts`

**Interfaces :**
- Produces :
  - `FACTEUR_MIN = 0.75`, `FACTEUR_MAX = 1.5`
  - `grammes(l: LigneRecette, ing: Ingredient): number` : `'ml'` vaut 1 g/ml ; `'unite'` vaut `quantite × poidsUnitaireG`, et lève `Error` contenant l'id de l'ingrédient s'il manque.
  - `prixEffectif(ing: Ingredient, prixUtilisateur?: Readonly<Record<string, number>>): number` : la surcharge n'est retenue que si elle est finie et > 0.
  - `evaluerRecette(r: Recette, ings: ReadonlyMap<string, Ingredient>, facteur: number, prixUtilisateur?): { nutriments: Nutriments; coutEur: number; poidsG: number; legumesG: number }` : les lignes `ajustable` sont multipliées par `facteur`, les autres restent fixes. Coût au prorata : `kg`/`L` → prix × g / 1000 ; `unite` → prix × g / poidsUnitaireG. `legumesG` = grammes des lignes dont l'ingrédient a la famille `legume`.
  - `facteurPourCible(r, ings, cibleKcal): number` : `(cible − kcalFixe) / kcalAjustable`, borné à [0,75 ; 1,5]. Vaut 1 si `kcalAjustable` est nul.
- **Fixtures** (`test/fixtures.ts`), valeurs pour 100 g, données de test seulement :

| id | kcal | prot | gluc | lip | sucres | fibres | prix | unité | poids unit. (g) | familles | rayon |
|---|---|---|---|---|---|---|---|---|---|---|---|
| poulet | 110 | 23 | 0 | 2 | 0 | 0 | 11 | kg | | viande, poulet | boucherie |
| boeuf | 170 | 26 | 0 | 7 | 0 | 0 | 14 | kg | | viande, boeuf | boucherie |
| saumon | 200 | 20 | 0 | 13 | 0 | 0 | 22 | kg | | poisson | frais |
| oeuf | 140 | 12.5 | 0.7 | 9.8 | 0.7 | 0 | 0.30 | unite | 60 | oeuf | frais |
| lentilles | 330 | 24 | 48 | 1.5 | 2 | 11 | 3 | kg | | legumineuse | epicerie |
| riz_complet | 350 | 7.5 | 72 | 2.5 | 0.7 | 3.5 | 2.6 | kg | | feculent | epicerie |
| pates | 360 | 12 | 72 | 1.5 | 3 | 3 | 1.8 | kg | | feculent, gluten | epicerie |
| brocoli | 34 | 2.8 | 4 | 0.4 | 1.7 | 2.6 | 3 | kg | | legume | fruits_legumes |
| courgette | 17 | 1.2 | 2 | 0.3 | 2 | 1.1 | 2.5 | kg | | legume | fruits_legumes |
| huile_olive | 900 | 0 | 0 | 100 | 0 | 0 | 9 | L | | — (placard) | epicerie |
| beurre | 745 | 0.7 | 0.6 | 82 | 0.6 | 0 | 9 | kg | | laitier | frais |
| flocons_avoine | 370 | 13 | 59 | 7 | 1 | 10 | 2 | kg | | feculent, gluten | epicerie |
| lait | 46 | 3.3 | 4.8 | 1.6 | 4.8 | 0 | 1 | L | | laitier | frais |
| skyr | 63 | 11 | 4 | 0.2 | 4 | 0 | 4.5 | kg | | laitier | frais |
| banane | 90 | 1.1 | 20 | 0.3 | 15 | 2 | 0.25 | unite | 120 | fruit | fruits_legumes |
| pomme | 52 | 0.3 | 12 | 0.2 | 10 | 2.4 | 0.35 | unite | 150 | fruit | fruits_legumes |
| amandes | 600 | 21 | 8 | 52 | 4 | 12 | 15 | kg | | fruits_a_coque | epicerie |
| pain_complet | 240 | 9 | 41 | 2.5 | 3 | 7 | 4 | kg | | feculent, gluten | boulangerie |

**Constantes de fixtures :** `ZERO: Nutriments` (tout à 0), `ING: Map<string, Ingredient>`, `PROFIL_TEST`, `PREFS_TEST` (ci-dessous).

**Recettes de fixtures :**
- `recetteDeuxOeufs` : oeuf 2 unités (ajustable), créneau `petit_dejeuner`.
- `bowlPoulet` : poulet 150 g (ajustable), riz_complet 80 g (ajustable), brocoli 200 g, huile_olive 10 ml.
- `patesBeurre` : pates 120 g (ajustable), beurre 20 g (ajustable).
- `recettesFixture()` génère :
  - **16 plats** (créneaux `dejeuner` et `diner`) : protéine × féculent × légume, avec protéine ∈ {poulet 150 g, boeuf 130 g, oeuf 3 unités, lentilles 90 g}, féculent ∈ {riz_complet 100 g, pates 100 g}, légume ∈ {brocoli 200 g, courgette 200 g} ; plus huile_olive 10 ml fixe. Protéine et féculent sont ajustables. Cuisine attribuée en rotation parmi `francaise`, `italienne`, `asiatique`, `mexicaine`. Matériel `['plaques']`, 10 min de préparation + 15 min de cuisson, `transportable` = un plat sur deux, `portionsMax: 3`, `conservationJours: 3`, `proteinePrincipale` = id de la protéine.
  - **1 plat au saumon** : saumon 130 g, riz_complet 100 g, brocoli 200 g, matériel `['four']`.
  - **8 petits-déjeuners** : base ∈ {porridge (flocons 60 g + lait 250 ml), skyr 200 g + flocons 40 g, oeuf 2 unités + pain_complet 80 g, pain_complet 90 g + beurre 10 g + skyr 100 g} × fruit ∈ {banane 1 unité, pomme 1 unité}. Fruit fixe, le reste ajustable, 5 min.
  - **8 collations** : fruit ∈ {pomme, banane} × complément ∈ {amandes 15 g, skyr 150 g, oeuf 1 unité + pain_complet 30 g, lait 250 ml}. Ajustables, 3 min.
- `PREFS_TEST` : `regime 'aucun'`, rien d'exclu, temps maximum par défaut, matériel complet, `joursDejeunerEmporte [1,2,3,4,5]`, restes `{ actif: true, portionsParCuisson: 2, conservationMaxJours: 3 }`, variété 7 / 4.
- `PROFIL_TEST` : celui de la Task 2, budgets 5 € partout, répartition par défaut.

- [ ] **Step 1 : écrire les tests qui échouent**

```ts
const e = evaluerRecette(bowlPoulet, ING, 1);
expect(e.nutriments.kcal).toBeCloseTo(603, 1); expect(e.nutriments.proteines).toBeCloseTo(46.1, 1);
expect(e.nutriments.fibres).toBeCloseTo(8.0, 1); expect(e.coutEur).toBeCloseTo(2.548, 3);
expect(e.poidsG).toBe(440); expect(e.legumesG).toBe(200);
expect(facteurPourCible(bowlPoulet, ING, 700)).toBeCloseTo(1.218, 3);
expect(facteurPourCible(bowlPoulet, ING, 828)).toBe(1.5);
expect(facteurPourCible(bowlPoulet, ING, 300)).toBe(0.75);
expect(evaluerRecette(bowlPoulet, ING, 1.2).nutriments.kcal).toBeCloseTo(158 + 1.2 * 445, 1);
expect(evaluerRecette(recetteDeuxOeufs, ING, 1).coutEur).toBeCloseTo(0.60, 2);   // 2 unités × 0,30 €
expect(evaluerRecette(bowlPoulet, ING, 1, { poulet: 9 }).coutEur).toBeCloseTo(2.548 - 1.65 + 1.35, 3);
// Review Focus 5
for (const p of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) expect(evaluerRecette(bowlPoulet, ING, 1, { poulet: p }).coutEur).toBeCloseTo(2.548, 3);
// Review Focus 2
const sansPoids = new Map(ING); sansPoids.set('oeuf', { ...ING.get('oeuf')!, poidsUnitaireG: undefined });
expect(() => evaluerRecette(recetteDeuxOeufs, sansPoids, 1)).toThrow(/oeuf/);
```

- [ ] **Step 2 :** lancer le test. Attendu : FAIL.
- [ ] **Step 3 : implémenter `nutrition.ts` et `fixtures.ts`.** `ING` est une `Map<string, Ingredient>`.
- [ ] **Step 4 :** lancer le test. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(core): nutrition, coût estimé et mise à l'échelle des portions`.

---

### Task 5 : Satiété (§5.4)

**Files :** Create `packages/core/src/satiete.ts` · Test `packages/core/test/satiete.test.ts`

**Interfaces :**
- Produces :
  - `scoreSatiete(n: Nutriments, poidsG: number): number` : entier de 0 à 100, 0 si `kcal ≤ 0`.
  - `niveauSatiete(score: number): 1 | 2 | 3` : ≥ 70 → 3, ≥ 45 → 2, sinon 1.
  - `OBJECTIFS_SATIETE: Record<Creneau, { proteinesMin: number; fibresMin: number; legumesMinG: number; ou: boolean }>`
  - `objectifsAtteints(c: Creneau, n: Nutriments, legumesG: number): boolean`
  - `objectifsJour(repas: readonly RepasPlanifie[], poidsKg: number): { proteines: boolean; fibres: boolean }`
- **Formule du score**, choix fixé par ce plan (le cahier des charges la laisse au constructeur). Avec `c(x) = min(1, max(0, x))`, `k = kcal / 100` et `d = kcal / poidsG` :

```
score = 40·c((proteines/k)/6) + 25·c((fibres/k)/2) + 25·c((2,5 − d)/1,7) + 10·(1 − c((sucres/k − 2)/6))
```

- [ ] **Step 1 : écrire les tests qui échouent**

```ts
const bp = evaluerRecette(bowlPoulet, ING, 1), pb = evaluerRecette(patesBeurre, ING, 1);
expect(scoreSatiete(bp.nutriments, bp.poidsG)).toBeGreaterThanOrEqual(80);   // ≈ 83
expect(scoreSatiete(pb.nutriments, pb.poidsG)).toBeLessThanOrEqual(40);      // ≈ 34
expect(niveauSatiete(83)).toBe(3); expect(niveauSatiete(50)).toBe(2); expect(niveauSatiete(30)).toBe(1);
expect(objectifsAtteints('dejeuner', bp.nutriments, 200)).toBe(true);
expect(objectifsAtteints('dejeuner', bp.nutriments, 100)).toBe(false);       // légumes < 150 g
expect(objectifsAtteints('collation', { ...ZERO, proteines: 9, fibres: 1 }, 0)).toBe(true);
expect(objectifsAtteints('collation', { ...ZERO, proteines: 3, fibres: 2 }, 0)).toBe(false);
expect(scoreSatiete({ ...ZERO }, 0)).toBe(0);
// objectifsJour : 80 kg → protéines ≥ 96 g, fibres ≥ 30 g, sur des RepasPlanifie construits à la main
```

- [ ] **Step 2 :** lancer le test. Attendu : FAIL.
- [ ] **Step 3 : implémenter `satiete.ts`.**
- [ ] **Step 4 :** lancer le test. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(core): score et objectifs de satiété`.

---

### Task 6 : Exclusions strictes (§4.3)

**Files :** Create `packages/core/src/regles.ts` · Test `packages/core/test/regles.test.ts`

**Interfaces :**
- Produces :
  - `FAMILLES_PAR_REGIME: Record<Regime, string[]>` :
    - aucun : `[]` ;
    - vegetarien : `['viande','poisson','fruits_de_mer']` ;
    - vegan : vegetarien + `['oeuf','laitier','miel']` ;
    - pescetarien : `['viande']` ;
    - sans_porc : `['porc']`.
  - `famillesExclues(p: Preferences): Set<string>`
  - `estAutorisee(r: Recette, c: Creneau, date: string, p: Preferences, ings: ReadonlyMap<string, Ingredient>, gout: ModeleGout): { ok: boolean; raisons: string[] }`
- **Codes de raison :**
  - `creneau` ;
  - `famille:<f>` ;
  - `ingredient:<id>` ;
  - `materiel:<m>` ;
  - `temps` : préparation + cuisson > `tempsMaxMin[semaine|weekend][c]` ;
  - `transportable` : déjeuner un jour présent dans `joursDejeunerEmporte`, et la recette n'est pas transportable ;
  - `exclue` : la recette est dans `gout.exclues`.

- [ ] **Step 1 : écrire les tests qui échouent.** Le mardi 2026-12-01, `PREFS_TEST`, `GOUT_VIDE` :
  - un plat au poulet en végétarien donne `raisons` contenant `famille:viande` ;
  - le plat au saumon avec `famillesExclues: ['poisson']` donne `famille:poisson` ;
  - le saumon avec `materiel: ['plaques']` donne `materiel:four` ;
  - une recette de 40 min au dîner donne `temps` le mardi, mais elle passe le samedi 2026-12-05 (week-end : 45 min) ;
  - un plat non transportable au déjeuner du mardi donne `transportable`, mais il passe au dîner ;
  - une recette présente dans `gout.exclues` donne `exclue` ;
  - un petit-déjeuner proposé au dîner donne `creneau` ;
  - un cas valide donne `{ ok: true, raisons: [] }`.
- [ ] **Step 2 :** lancer le test. Attendu : FAIL.
- [ ] **Step 3 : implémenter `regles.ts`.**
- [ ] **Step 4 :** lancer le test. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(core): exclusions strictes`.

---

### Task 7 : Modèle de goût (§4.3, ce que l'appli apprend)

**Files :** Create `packages/core/src/gout.ts` · Test `packages/core/test/gout.test.ts`

**Interfaces :**
- Produces :
  - `construireModeleGout(retours: readonly Retour[], recettes: ReadonlyMap<string, Recette>, ings: ReadonlyMap<string, Ingredient>): ModeleGout`
  - `scoreGout(r: Recette, g: ModeleGout, p: Preferences): number`, dans [−1, 1]
- **Poids,** choix fixés par ce plan :

| Retour | Recette | Chaque ingrédient non « placard » | Cuisine et étiquettes | Autre effet |
|---|---|---|---|---|
| `like` | +3 | +1 | +0,5 | — |
| `dislike` | −3 | −1 | −0,5 | — |
| `autre_chose` | −0,5 | — | — | `ecarteesJusquAu[id] = date + 3 jours` |

  - `favori` et `retrait_favori` ajoutent ou retirent la recette de `favoris`.
  - `exclusion` l'ajoute à `exclues`.
  - Bornes : recette dans [−10, 10], ingrédients et étiquettes dans [−5, 5].
- **Calcul de `scoreGout` :** `tanh(brut / 5)`, où `brut` est la somme de :
  - `recette[id]` ;
  - la moyenne des scores des ingrédients non placard ;
  - la moyenne des scores de la cuisine et des étiquettes ;
  - +1 si la cuisine est dans `cuisinesPreferees` ;
  - +1 si un ingrédient est dans `ingredientsAimes` ;
  - +2 si la recette est en favori.

- [ ] **Step 1 : écrire les tests qui échouent.**
  - Après un like de A, `scoreGout(A)` > `scoreGout` d'une recette neutre (0), et une autre recette qui partage l'ingrédient poulet gagne aussi un peu (> 0).
  - Après un dislike, le score est < 0.
  - Un `autre_chose` le 2026-12-01 donne `ecarteesJusquAu[A] === '2026-12-04'`.
  - Un favori suivi d'un retrait laisse `favoris` vide.
  - Une exclusion donne `exclues` contenant A.
  - 10 likes donnent `recette[A] === 10`.
  - Le score reste dans [−1, 1] dans tous les cas.
- [ ] **Step 2 :** lancer le test. Attendu : FAIL.
- [ ] **Step 3 : implémenter `gout.ts`.**
- [ ] **Step 4 :** lancer le test. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(core): modèle de goût appris`.

---

### Task 8 : Variété (§5.5)

**Files :** Create `packages/core/src/variete.ts` · Test `packages/core/test/variete.test.ts`

**Interfaces :**
- Produces : `violeVariete(r: Recette, c: Creneau, date: string, deja: readonly RepasPlanifie[], recettes: ReadonlyMap<string, Recette>, p: Preferences, g: ModeleGout): boolean`. `deja` regroupe l'historique et les repas déjà choisis, y compris ceux du même jour.
- **Il y a violation si l'un de ces cas se présente :**
  1. Un repas de la même recette, d'origine `cuisine`, est daté de moins de `varieteJours` jours avant `date`. Le seuil passe à `varieteJoursFavori` si la recette est en favori. L'écart se mesure avec `ecartJours`, et un écart ≥ seuil est permis.
  2. `g.ecarteesJusquAu[r.id] > date`.
  3. `c` est un créneau principal et le repas principal précédent dans l'ordre chronologique (dîner de la veille pour un déjeuner, déjeuner du jour pour un dîner) a la même `proteinePrincipale`.
  4. Deux repas du même jour ont déjà la même cuisine que `r`.

  Les portions d'origine `reste` sont ignorées pour la règle 1. La règle 3 compare avec la recette du repas précédent, quelle que soit son origine.

- [ ] **Step 1 : écrire les tests qui échouent.**
  - La même recette 6 jours avant est une violation, 7 jours avant ne l'est pas. En favori, 4 jours avant n'est pas une violation.
  - Une recette écartée jusqu'au 2026-12-04, testée le 2026-12-02, est une violation.
  - Un dîner au poulet le 2026-12-01 suivi d'un déjeuner au poulet le 2026-12-02 est une violation ; un déjeuner au bœuf ne l'est pas.
  - Deux plats `italienne` déjà le même jour font d'un troisième une violation.
  - Une portion `reste` de la même recette 2 jours avant n'est pas une violation au titre de la règle 1.
- [ ] **Step 2 :** lancer le test. Attendu : FAIL.
- [ ] **Step 3 : implémenter `variete.ts`.**
- [ ] **Step 4 :** lancer le test. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(core): règles de variété`.

---

### Task 9 : Planificateur de journée (§5.6, §4.4)

**Files :** Create `packages/core/src/planificateur.ts` · Test `packages/core/test/planificateur.test.ts`

**Interfaces :**
- Consumes : Tasks 2 à 8.
- Produces :

```ts
export interface ContextePlan {
  profil: Profil; preferences: Preferences; recettes: readonly Recette[];
  ingredients: ReadonlyMap<string, Ingredient>; prixUtilisateur: Readonly<Record<string, number>>;
  gout: ModeleGout; rng: () => number;
}
export interface EntreeJour {
  date: string; ajustements: AjustementsJour;
  historique: readonly RepasPlanifie[];   // repas avant `date`
  imposes: readonly RepasPlanifie[];      // repas déjà fixés ce jour (restes placés, repas passés) : leurs créneaux ne sont pas planifiés
}
export function planifierJour(ctx: ContextePlan, e: EntreeJour): PlanJour;
export function construireRepas(ctx: ContextePlan, r: Recette, c: Creneau, date: string, facteur: number, origine: 'cuisine' | 'reste', preparationId?: string): RepasPlanifie;
```

**Algorithme :**

1. `cibles = ciblesRepas(besoinCalorique(profil).cible, profil.repartition, ajustements)`. Si aucun créneau n'est à planifier (`cibles.cibles` vide ou entièrement couvert par `imposes`), le plan reprend les `imposes`, `avertissements: ['aucun_repas_a_planifier']`.
2. Les **niveaux de relâchement** se cumulent :

   | Niveau | Ajout | Relâchements déclarés |
   |---|---|---|
   | 0 | aucun | `[]` |
   | 1 | variété ignorée | `['variete']` |
   | 2 | budget × 1,25 au lieu de × 1,10 | `['variete','budget']` |
   | 3 | calories du repas ±20 %, journée ±10 % | `['variete','budget','calories']` |

3. **À chaque niveau,** les créneaux libres sont traités par cible décroissante. Les candidats sont les recettes qui :
   - passent `estAutorisee` ;
   - ne violent pas la variété (sauf à partir du niveau 1), en tenant compte de `historique`, de `imposes` et des choix déjà faits ce jour ;
   - après `facteurPourCible`, donnent des kcal dans la tolérance de la cible ;
   - ont un coût ≤ budget × facteur de budget.

   Chaque candidat reçoit un score :

```
score = 3·scoreGout + 2·satiete/100 + 1·(objectifsAtteints ? 1 : 0)
      + 1·c((budget − cout)/budget) − 4·|kcal − cible|/cible + 0,5·rng()
```

   On retient le meilleur. Si un créneau n'a aucun candidat, on passe au niveau suivant pour toute la journée.
4. **Contrôle de la journée,** seulement si `!cibles.modifie` : `|Σ kcal − cibleJour| ≤ 5 %` (10 % au niveau 3). En cas d'échec, faire jusqu'à 10 passes d'amélioration : remplacer, dans le créneau le plus éloigné de sa cible, le choix par le candidat suivant qui réduit l'écart du jour. Si l'écart reste hors tolérance, passer au niveau suivant.
5. **Objectifs de satiété du jour** (`objectifsJour`) : si la journée manque de fibres ou de protéines, faire au plus 2 passes qui remplacent le repas le moins contributif par un candidat valide qui comble le manque, sans casser les points 3 et 4.
6. **Si même le niveau 3 échoue pour certains créneaux,** garder les créneaux remplis et ajouter `aucune_recette:<creneau>` pour chaque créneau vide. Ne jamais lever d'exception.

   `avertissements` contient aussi `journee_allegee:<kcal>` si `ecartKcal < −5 % × cible`, et `journee_depassee:<kcal>` si `ecartKcal > 5 % × cible` (valeurs arrondies).

- [ ] **Step 1 : écrire les tests qui échouent.** Contexte : `PROFIL_TEST`, `PREFS_TEST`, `recettesFixture()`, `GOUT_VIDE`, `creerRng(1)`, date 2026-12-01.
  - **Déterminisme :** deux appels avec `creerRng(1)` donnent des plans égaux (`toEqual`).
  - **Journée normale :**
    - 4 repas ;
    - `relachements: []` ;
    - |Σ kcal − 2760| ≤ 138 ;
    - chaque repas à ±10 % de sa cible ;
    - chaque coût ≤ 5,50 € ;
    - aucun avertissement.
  - **Exclusions jamais relâchées :** avec `famillesExclues: ['viande']` et des budgets à 1,50 €, aucun repas ne contient d'ingrédient de la famille `viande`, quels que soient les `relachements`.
  - **Budget relâché :** avec des budgets à 2 €, soit `relachements` contient `'budget'`, soit un avertissement `aucune_recette:*` est présent. Aucun repas ne coûte plus de 2,50 €.
  - **Review Focus 3 :** avec la répartition entièrement à 0, `repas` est vide et `avertissements` vaut `['aucun_repas_a_planifier']`.
  - **Review Focus 4 :** avec `materiel: []`, comme toutes les recettes demandent `plaques` ou `four`, `avertissements` contient `aucune_recette:dejeuner` et `aucune_recette:diner`, et aucune exception n'est levée.
  - **Imposés :** un reste imposé au déjeuner n'est pas remplacé, et seuls les 3 autres créneaux sont planifiés.
  - **Performance :** 300 recettes (fixtures dupliquées avec de nouveaux id) se planifient en moins de 1000 ms.
- [ ] **Step 2 :** lancer le test. Attendu : FAIL.
- [ ] **Step 3 : implémenter `planificateur.ts`.**
- [ ] **Step 4 :** lancer le test. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(core): planificateur de journée avec relâchement progressif`.

---

### Task 10 : Horizon et restes planifiés (§4.4, §4.11)

**Files :** Create `packages/core/src/horizon.ts` · Test `packages/core/test/horizon.test.ts`

**Interfaces :**
- Consumes : `planifierJour`, `construireRepas`, `ciblesRepas`, `estAutorisee`, `facteurPourCible`.
- Produces :

```ts
export interface EntreeHorizon {
  dates: readonly string[];                                   // consécutives, croissantes
  historique: readonly RepasPlanifie[];
  ajustementsParDate: Readonly<Record<string, AjustementsJour>>;
  conserves: readonly RepasPlanifie[];                         // repas à garder tels quels (jours approvisionnés)
  preparations: readonly Preparation[];                        // préparations existantes liées aux repas conservés
}
export interface PlanHorizon { jours: PlanJour[]; preparations: Preparation[] }
export function planifierHorizon(ctx: ContextePlan, e: EntreeHorizon): PlanHorizon;
export function deplacerReste(ctx: ContextePlan, h: PlanHorizon, date: string, creneau: Creneau, joursApprovisionnes: ReadonlySet<string>): { horizon: PlanHorizon; perdue: boolean };
```

**Algorithme de `planifierHorizon` :** traiter les dates dans l'ordre.

1. `imposes` = les `conserves` du jour, plus les portions de reste déjà placées ce jour.
2. Appeler `planifierJour`.
3. Si `preferences.restes.actif`, pour chaque repas principal d'origine `cuisine` dont la recette a `portionsMax ≥ 2` :
   - fenêtre = `min(recette.conservationJours, restes.conservationMaxJours)` jours après la date ;
   - nombre de portions supplémentaires = `min(portionsParCuisson, portionsMax) − 1` ;
   - les placer sur les **dates suivantes** de l'horizon dans la fenêtre, sur des créneaux principaux à la fois actifs ce jour-là (part > 0, ni désactivés, ni mangés ailleurs), pas encore occupés, et pour lesquels `estAutorisee` est vrai.

   **Règles de placement :**
   - au plus une portion par date ;
   - ordre de préférence : d'abord les déjeuners des jours de `joursDejeunerEmporte`, puis l'ordre chronologique ;
   - chaque portion reçoit son propre facteur, celui qui atteint la cible de son créneau. Ce créneau est calculé avec `ciblesRepas` de la date concernée ;
   - une portion n'est placée que si ses kcal sont à ±10 % de la cible et son coût ≤ budget × 1,10.

   Si au moins une portion est placée :
   - créer `Preparation { id: \`${recetteId}@${date}\`, facteurs: [facteur du repas cuisiné, …facteurs des portions], dateLimite: date + fenêtre }` ;
   - renseigner `preparationId` sur le repas cuisiné et sur les portions (`origine: 'reste'`).

**Règles de `deplacerReste`** (« Autre chose » sur une portion, §4.11) :
- chercher, dans la fenêtre de la préparation, le prochain créneau principal d'une date non approvisionnée qui porte un repas `cuisine` ne faisant partie d'aucune préparation ;
- s'il existe, ce repas est remplacé par la portion et `perdue` vaut false ;
- sinon la portion est retirée de la préparation, son créneau est replanifié avec `remplacerRepas` (Task 11) côté appelant, et `perdue` vaut true.

- [ ] **Step 1 : écrire les tests qui échouent** sur 14 jours à partir du 2026-12-01, avec les fixtures. Critère 13 du cahier des charges :
  - chaque portion `reste` a une date dans `]dateCuisson, dateLimite]` et `dateLimite − dateCuisson ≤ 3` ;
  - jamais deux repas de la même `preparationId` à la même date ;
  - chaque portion est à ±10 % de la cible de son créneau ;
  - au moins une préparation existe ;
  - le déterminisme est respecté ;
  - `restes.actif = false` ne produit aucun `reste` ni aucune préparation ;
  - un jour en `conserves` est conservé à l'identique ;
  - `deplacerReste` sur une portion dont aucun créneau ultérieur n'est libre dans la fenêtre renvoie `perdue: true`.
- [ ] **Step 2 :** lancer le test. Attendu : FAIL.
- [ ] **Step 3 : implémenter `horizon.ts`.**
- [ ] **Step 4 :** lancer le test. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(core): planification sur plusieurs jours et restes planifiés`.

---

### Task 11 : « Autre chose » et « Régénérer » (§4.4, §4.6)

**Files :** Create `packages/core/src/remplacement.ts` · Test `packages/core/test/remplacement.test.ts`

**Interfaces :**
- Consumes : `planifierJour`, `construireRepas`, les fonctions des Tasks 4 à 8.
- Produces :

```ts
export function remplacerRepas(ctx: ContextePlan, jour: PlanJour, creneau: Creneau, historique: readonly RepasPlanifie[],
  options?: { ingredientsAchetes?: ReadonlySet<string> }): { jour: PlanJour; achatsEnPlus: string[] };
export function regenererJour(ctx: ContextePlan, jour: PlanJour, historique: readonly RepasPlanifie[]): PlanJour;
```

**Règles de `remplacerRepas` :**
- la recette actuelle du créneau est exclue pour cet appel ;
- les autres repas du jour restent fixes ;
- la cible du créneau est celle de `jour.cibles` ;
- mêmes filtres, même score, mêmes niveaux de relâchement que la Task 9 ;
- le contrôle de la journée s'applique, sauf si le jour est modifié ;
- avec `ingredientsAchetes` : bonus `+2 × (part des lignes non placard dont l'ingrédient est acheté)`, et `achatsEnPlus` = ids des ingrédients non placard de la recette choisie qui ne sont pas achetés ;
- si rien ne convient, le jour est inchangé avec l'avertissement `aucune_recette:<creneau>`.

**Règles de `regenererJour` :** replanifier les créneaux d'origine `cuisine` au statut `prevu`, en excluant les recettes actuelles. Les restes et les repas passés sont imposés.

- [ ] **Step 1 : écrire les tests qui échouent.**
  - Le repas remplacé a une autre `recetteId`.
  - Les autres créneaux sont strictement identiques.
  - Une journée non modifiée reste à ±5 %.
  - Avec `ingredientsAchetes` = ingrédients des plats au poulet et au riz, le remplaçant contient poulet ou riz, et `achatsEnPlus` ne contient que des ingrédients non achetés.
  - `regenererJour` ne garde aucune des recettes `cuisine` précédentes et conserve un reste imposé.
  - Le remplacement prend moins de 1000 ms sur 300 recettes (critère 7).
- [ ] **Step 2 :** lancer le test. Attendu : FAIL.
- [ ] **Step 3 : implémenter `remplacement.ts`.**
- [ ] **Step 4 :** lancer le test. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(core): remplacement d'un repas et régénération de la journée`.

---

### Task 12 : Liste de courses (§4.6, §4.11)

**Files :** Create `packages/core/src/courses.ts` · Test `packages/core/test/courses.test.ts`

**Interfaces :**
- Produces :

```ts
export interface LigneCourses { ingredientId: string; nom: string; rayon: Rayon; grammes: number; conditionnements: number | null; coutEstimeEur: number; placard: boolean }
export interface ListeCourses { du: string; au: string; lignes: LigneCourses[]; totalEur: number; totalPortionsEur: number }
export function listeCourses(repas: readonly RepasPlanifie[], preparations: readonly Preparation[], recettes: ReadonlyMap<string, Recette>,
  ings: ReadonlyMap<string, Ingredient>, prixUtilisateur: Readonly<Record<string, number>>,
  joursApprovisionnes: ReadonlySet<string>, du: string, au: string): ListeCourses;
```

**Règles :**
- **Repas retenus :** `du ≤ date ≤ au`, date non approvisionnée, statut `prevu`, origine `cuisine`.
- **Repas sans `preparationId` :** lignes ajustables × `facteur` du repas ; lignes fixes × 1.
- **Repas avec `preparationId` :** quantité des lignes ajustables = grammes × Σ facteurs de la préparation ; lignes fixes = grammes × nombre de portions.
- **Portions `reste` :** jamais recomptées. Elles ont été achetées avec leur cuisson.
- **Agrégation par ingrédient :**
  - `conditionnements = ceil(grammes / taille du conditionnement en g)` si le conditionnement est connu (unité convertie via `poidsUnitaireG`), sinon `null` ;
  - `coutEstimeEur` = conditionnements × prix d'un conditionnement, sinon coût au prorata ;
  - `totalEur` = somme des lignes non placard ;
  - `totalPortionsEur` = somme des `coutEur` de tous les repas `prevu` de la plage sur les jours non approvisionnés, restes compris ;
  - lignes triées par rayon puis par nom.

- [ ] **Step 1 : écrire les tests qui échouent.**
  - Deux repas sur 4 jours utilisant 150 g et 195 g de poulet donnent une ligne poulet à 345 g.
  - Le riz, avec un conditionnement de 500 g fixé localement dans le test et 900 g utilisés, donne 2 conditionnements, coûtés 2 × 1,30 €.
  - Une préparation `facteurs [1,2, 1,1]` dont la recette contient 150 g de poulet ajustable et 200 g de brocoli fixe donne poulet 345 g et brocoli 400 g. Sa portion `reste` n'ajoute rien.
  - **Critère 9 :** après approvisionnement du lundi au jeudi (2026-12-07 → 2026-12-10), la liste du jeudi au dimanche ne contient aucun ingrédient des repas du jeudi.
  - La ligne `huile_olive` a `placard: true` et n'est pas comptée dans `totalEur`.
  - `totalEur ≥ totalPortionsEur` sur un cas avec conditionnements.
- [ ] **Step 2 :** lancer le test. Attendu : FAIL.
- [ ] **Step 3 : implémenter `courses.ts`.**
- [ ] **Step 4 :** lancer le test. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(core): liste de courses sans double achat, restes inclus`.

---

### Task 13 : Chargement et validation des données (§6, §7)

**Files :** Create `packages/core/src/donnees.ts`, `packages/core/src/validation.ts` · Test `packages/core/test/validation.test.ts`

**Interfaces :**
- Produces :

```ts
export type ExtraitCiqual = Record<string, { nom: string; pour100g: Nutriments }>;
export function chargerIngredients(sources: readonly IngredientSource[], extrait: ExtraitCiqual): Map<string, Ingredient>; // lève si code absent
export const FAMILLES: readonly string[]; // vocabulaire autorisé
export const BANDES_KCAL: Record<Creneau, [number, number]>; // kcal à facteur 1
export function validerIngredient(i: IngredientSource, extrait: ExtraitCiqual): string[];
export function validerRecette(r: Recette, ings: ReadonlyMap<string, Ingredient>): string[];
```

- **Vocabulaire `FAMILLES` :** `viande`, `poulet`, `boeuf`, `porc`, `agneau`, `poisson`, `fruits_de_mer`, `oeuf`, `laitier`, `gluten`, `fruits_a_coque`, `arachide`, `soja`, `sesame`, `legume`, `fruit`, `feculent`, `legumineuse`, `miel`.
- **`BANDES_KCAL` :**
  - petit-déjeuner : [350, 600] ;
  - déjeuner et dîner : [500, 750] ;
  - collation : [150, 300].

  Avec les facteurs ×0,75 à ×1,5, ces bandes couvrent les profils A et B.
- **Erreurs détectées par `validerIngredient` :**
  - code Ciqual absent de l'extrait ;
  - prix ≤ 0 ;
  - `unite` sans `poidsUnitaireG` ;
  - famille hors vocabulaire.
- **Erreurs détectées par `validerRecette` :**
  - ingrédient inconnu ;
  - unité `unite` sans `poidsUnitaireG` (Review Focus 2) ;
  - `creneaux` vide ;
  - pas d'étape ;
  - temps > maximum **week-end** par défaut de l'un de ses créneaux ;
  - kcal à facteur 1 hors de `BANDES_KCAL` pour l'un de ses créneaux ;
  - `portionsMax ≥ 2` avec `conservationJours < 1` ;
  - restes sur un créneau autre que déjeuner ou dîner ;
  - aucune ligne ajustable ;
  - `proteinePrincipale` vide.
- Les messages sont en français et commencent par l'id concerné.

- [ ] **Step 1 : écrire un test qui échoue par règle,** avec les fixtures et une recette volontairement fautive. Exemple :

```ts
expect(validerRecette({ ...bowlPoulet, lignes: [...bowlPoulet.lignes, { ingredientId: 'licorne', quantite: 10, unite: 'g', ajustable: false }] }, ING)).toContainEqual(expect.stringMatching(/^bowl-poulet.*licorne/));
```

- [ ] **Step 2 :** lancer le test. Attendu : FAIL.
- [ ] **Step 3 : implémenter `donnees.ts` et `validation.ts`.**
- [ ] **Step 4 :** lancer le test. Attendu : PASS.
- [ ] **Step 5 :** commit `feat(core): chargement et validation des ingrédients et recettes`.

---

### Task 14 : Import de la table Ciqual (§6.1)

**Files :** Create `scripts/import-ciqual.ts`, `data/README.md`, `data/ciqual-extrait.json` (généré)

**Interfaces :**
- Produces : `data/ciqual-extrait.json` au format `ExtraitCiqual` (Task 13), avec tous les aliments Ciqual.

**Accès réseau :** l'environnement cloud actuel **bloque** `ciqual.anses.fr` et `data.gouv.fr`. Avant cette tâche, demander l'ajout de l'hôte `ciqual.anses.fr` via les outils d'environnement. Si c'est refusé, demander à l'utilisateur de déposer l'archive XML Ciqual dans `data/sources/ciqual/`. Le dossier `data/sources/` est ignoré par git.

- [ ] **Step 1 : obtenir les fichiers.** Il s'agit de l'archive XML Ciqual la plus récente (version 2025), qui contient les fichiers `alim_*.xml`, `compo_*.xml` et `const_*.xml`. Les placer dans `data/sources/ciqual/`.
- [ ] **Step 2 : implémenter `scripts/import-ciqual.ts <dossier>`.**
  - Analyse avec `fast-xml-parser`. Décoder en windows-1252 si le prologue XML l'indique (`TextDecoder`).
  - Repérer les constituants **par leur nom** dans `const_*.xml` :

    | Champ | Libellé | Code attendu |
    |---|---|---|
    | énergie | « Energie, Règlement UE N° 1169/2011 (kcal/100 g) » | 328 |
    | protéines | « Protéines, N x facteur de Jones (g/100 g) » | 25000 |
    | glucides | « Glucides (g/100 g) » | 31000 |
    | lipides | « Lipides (g/100 g) » | 40000 |
    | sucres | « Sucres (g/100 g) » | 32000 |
    | fibres | « Fibres alimentaires (g/100 g) » | 34100 |

    Afficher un avertissement si le code trouvé diffère du code attendu.
  - Lire les teneurs :
    - virgule décimale convertie en point ;
    - `traces` → 0 ;
    - `< x` → x / 2 ;
    - `-` ou vide → 0, avec un compteur affiché en fin de script.
  - Écrire le JSON trié par code, avec une indentation de 0 pour limiter la taille.
- [ ] **Step 3 : lancer `npm run donnees:ciqual -- data/sources/ciqual`.** Attendu :
  - au moins 3 000 aliments écrits ;
  - l'aliment « Riz complet, cru » existe, avec une énergie entre 330 et 370 kcal ;
  - le fichier fait moins de 2 Mo.
- [ ] **Step 4 : rédiger `data/README.md`.** Il contient :
  - la source « Anses. Table de composition nutritionnelle des aliments Ciqual », avec la version et la date ;
  - les conventions (quantités crues, valeurs « traces » et « < x ») ;
  - la mention : prix = estimations moyennes pour un supermarché français, fin 2026.
- [ ] **Step 5 :** commit `feat(donnees): extrait Ciqual et script d'import`.

---

### Task 15 : Table des ingrédients et des prix (§4.2, §6.2)

**Files :** Create `data/ingredients.json`, `scripts/valider-donnees.ts` · Test : le script lui-même (code de sortie)

**Interfaces :**
- Consumes : `ExtraitCiqual`, `validerIngredient`, `chargerIngredients`.
- Produces : `data/ingredients.json` (`IngredientSource[]`), et `scripts/valider-donnees.ts`, qui charge tout, appelle les validateurs, affiche les erreurs et termine avec le code 1 s'il y en a.

- [ ] **Step 1 : écrire `scripts/valider-donnees.ts`.**
  - Lire `data/ciqual-extrait.json`, `data/ingredients.json` et `data/recettes/*.json` (fichiers absents traités comme `[]`).
  - Appliquer `validerIngredient` et `validerRecette`.
  - Faire les contrôles de couverture de la Task 18. À ce stade, ils sont simplement affichés et non bloquants, sauf si on passe `--strict`.
- [ ] **Step 2 : rédiger environ 250 ingrédients courants** de supermarché français, sans poisson ni fruits de mer. Comme viandes : uniquement poulet (blanc, cuisse) et bœuf (haché 5 %, steak, bourguignon). Inclure les protéines de soja texturées (famille `soja`, `legumineuse`). Pour chaque ingrédient :
  - le code Ciqual de l'entrée **crue** la plus proche ;
  - un prix moyen fin 2026 ;
  - le conditionnement courant ;
  - le rayon ;
  - les familles ;
  - `placard: true` pour le sel, le poivre, les épices, l'huile, le vinaigre, la sauce soja et les bouillons.
- [ ] **Step 3 :** `npm run donnees:valider`. Attendu : 0 erreur d'ingrédient.
- [ ] **Step 4 :** commit `feat(donnees): ingrédients avec prix moyens estimés`.

---

### Task 16 : Recettes de petit-déjeuner et de collation

**Files :** Create `data/recettes/petit-dejeuner.json`, `data/recettes/collation.json`

**Contenu :**
- **45 petits-déjeuners :**
  - au moins 30 tiennent en 10 min ;
  - au moins 15 sont végétariens, sans fruits à coque, sans four, à ≤ 1,20 € à facteur 1, pour le profil B ;
  - mélange sucré et salé, avec des œufs, des produits laitiers, des flocons et du pain complet.
- **35 collations :**
  - au moins 30 tiennent en 5 min ;
  - au moins 15 sont compatibles avec le profil B (≤ 0,80 €).
- **Pour toutes :** `source: 'amorcage'`, `portionsMax: 1`, étapes courtes en français, quantités crues en grammes ou en unités.

- [ ] **Step 1 :** rédiger les deux fichiers.
- [ ] **Step 2 :** `npm run donnees:valider`. Attendu : 0 erreur.
- [ ] **Step 3 :** commit `feat(donnees): recettes de petit-déjeuner et de collation`.

---

### Task 17 : Plats principaux (déjeuner et dîner)

**Files :** Create `data/recettes/plats.json`

**Contenu :** 110 plats, créneaux `['dejeuner','diner']` (ou un seul des deux), avec :
- au moins 45 `transportable` ;
- au moins 40 se prêtant aux restes (`portionsMax ≥ 2`, `conservationJours` entre 2 et 3) ;
- au moins 70 tenant en 30 min ;
- **10 recettes « découverte » aux PST** : étiquette `decouverte`, `proteinePrincipale: 'pst'`, avec la **première étape consacrée à la réhydratation** (quantité d'eau ou de bouillon, durée, essorage) ;
- au moins 30 végétariennes, sans fruits à coque, sans four, à ≤ 3 € pour le profil B ;
- comme viandes, uniquement poulet et bœuf ; pas de poisson ni de fruits de mer ;
- au moins 6 cuisines différentes ;
- au moins 150 g de légumes par portion pour au moins 80 % des plats.

- [ ] **Step 1 :** rédiger le fichier, éventuellement en deux lots de 55 recettes validés l'un après l'autre.
- [ ] **Step 2 :** `npm run donnees:valider`. Attendu : 0 erreur.
- [ ] **Step 3 :** commit `feat(donnees): plats principaux, dont recettes découverte aux PST`.

---

### Task 18 : Critères d'acceptation sur les vraies données

**Files :** Create `packages/core/test/acceptation.test.ts` · Modify `scripts/valider-donnees.ts` (couverture bloquante avec `--strict`)

**Interfaces :**
- Consumes : tout le paquet, `data/*`.

**Profils :**
- **Profil A** : `PROFIL_TEST`, répartition par défaut, budgets 5 € partout, `famillesExclues ['poisson','fruits_de_mer']`, matériel complet, `joursDejeunerEmporte [1,2,3,4,5]`, restes 2 portions sur 3 jours.
- **Profil B** : femme, 30 ans, 165 cm, 60 kg, `legere`, `maintien` (cible 1820) ; `regime 'vegetarien'`, `famillesExclues ['fruits_a_coque']`, matériel tout sauf `four`, budgets 1,20 / 3 / 0,80 / 3 €, restes désactivés.

- [ ] **Step 1 : écrire les tests d'acceptation.** Chaque test fait tourner `planifierHorizon` sur 30 jours à partir du 2026-12-07, avec `creerRng(2026)` et `GOUT_VIDE`, pour chacun des profils A et B. Ils vérifient :
  - **critère 2 :** 100 % des jours à ±5 %, ou avec le relâchement `calories` et à ±10 % ;
  - **critère 3 :** aucun repas au-dessus de budget × 1,10 sans `budget` dans `relachements`, et jamais au-dessus de × 1,25 ;
  - **critère 4 :** aucun repas ne contient de famille exclue (`poisson` et `fruits_de_mer` pour A ; `viande`, `poisson` et `fruits_a_coque` pour B) ;
  - **critère 5 :** sur les 14 premiers jours, aucune recette non favorite répétée à moins de 7 jours (portions `reste` exclues) et pas la même protéine principale à deux repas principaux consécutifs, sauf jour avec `variete` relâchée ;
  - **critère 6 :** au moins 90 % des déjeuners et dîners atteignent 25 g de protéines et 7 g de fibres, et au moins 80 % des jours atteignent 30 g de fibres ;
  - **critère 13 :** pour A, mêmes assertions que la Task 10 sur les vraies données ;
  - **critère 11 :** `validerRecette` et `validerIngredient` ne renvoient aucune erreur, et tout est relié à Ciqual et à un prix ;
  - **relâchements rares :** moins de 10 % des jours relâchés pour A, et moins de 20 % pour B.
- [ ] **Step 2 : lancer `npm test`.** Pour chaque échec, corriger **les données** (ajouter ou ajuster des recettes, corriger un prix) plutôt que les seuils. Ne modifier les poids du score (Task 9) que si un défaut de l'algorithme est démontré par un test unitaire ajouté à la Task 9.
- [ ] **Step 3 : rendre bloquantes,** avec `--strict` dans `valider-donnees.ts`, les couvertures des Tasks 16 et 17 (nombre de recettes par créneau compatibles avec A et B, au moins 10 recettes PST). Ajouter `"donnees:valider": "tsx scripts/valider-donnees.ts --strict"`.
- [ ] **Step 4 :** `npm test && npm run typecheck && npm run donnees:valider`. Attendu : tout passe.
- [ ] **Step 5 :** commit `test: critères d'acceptation sur les données d'amorçage`.
