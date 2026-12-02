# Serveur Supabase — Plan d'implémentation (plan 2/3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** compléter le cœur métier (restes, accompagnement ajustable, recalcul après réglages) et construire le serveur Supabase : base de données sécurisée, données de référence, fonction serveur unique `cuisine`, tâches planifiées et notification du matin. Le tout est testé en local, puis déployé sur le projet `zqkiwacqihwqjsobofij`.

**Architecture :**
- Le cœur `@cuisine/core` reste pur.
- Un nouveau paquet `@cuisine/serveur` (TypeScript, API web uniquement) contient :
  - les cas d'usage : transitions pures `EtatUtilisateur → EtatUtilisateur` ;
  - le calcul des écritures ;
  - l'envoi Web Push ;
  - le gestionnaire HTTP.
- **Accès à la base : deux appels RPC** (`charger_etat`, `enregistrer_etat`), qui font de chaque action une transaction unique protégée par un numéro de version.
- **Tests de la base :** le SQL est testé dans PGlite (Postgres en WebAssembly), avec des bouchons pour `auth`, `vault`, `cron` et `net`.
- **Déploiement :** la fonction Deno est un fichier unique produit par esbuild. Le déploiement et la vérification se font par le connecteur Supabase (MCP).

**Tech Stack :**
- Node 22, npm workspaces, TypeScript strict, Vitest, tsx ;
- `@electric-sql/pglite` 0.3.16 (tests SQL, PostgreSQL 17) ;
- esbuild 0.28.2 ;
- `@block65/webcrypto-web-push` 2.0.0 ;
- Supabase : Postgres 17, Edge Functions (Deno), pg_cron, pg_net, Vault.

**Spec :** `docs/superpowers/specs/2026-11-30-cahier-des-charges-idees-repas-design.md`. Sections clés :
- §4.4, §4.6, §4.7, §4.11 ;
- §4.12 (accompagnement ajustable) ;
- §5.2, §5.3 ;
- §6.3 ;
- §9 et §9.2 (contrat du serveur) ;
- §10 ;
- §12, critères 7 à 10, 12 et 13.

**À lire aussi :** `docs/superpowers/notes/2026-12-01-plan-1-decisions-et-reports.md`. Il liste les décisions R1–R24 du plan 1 et les points reportés NB-1 et M-a à M-e, traités à la Task 1.

## Global Constraints

**Cœur `@cuisine/core` (inchangé depuis le plan 1)**
- `packages/core/src/` n'importe rien d'externe : ni npm, ni `node:*`, ni `Deno`. Imports relatifs suffixés `.ts`.
- Identifiants en français.
- Dates `YYYY-MM-DD` manipulées en UTC via `dates.ts`.
- Tout aléa passe par `ctx.rng`.
- Valeurs du §5 inchangées :
  - tolérances : repas ±10 % (relâché ±20 %), journée ±5 % (relâché ±10 %), budget +10 % (relâché +25 %) ;
  - facteur de portion ×0,75 à ×1,5 ;
  - repas restant ≥ 70 % de sa cible normale et ≤ 45 % de la journée.

**Serveur `@cuisine/serveur`**
- `packages/serveur/src/` n'importe que `@cuisine/core` et `@block65/webcrypto-web-push`.
- Aucun `node:*` ni `Deno` dans `src/` : uniquement des API web (`fetch`, `Request`, `Response`, `crypto.subtle`, `Intl`). Seul `supabase/functions/cuisine/index.ts` touche à `Deno`.
- Les tests peuvent utiliser `node:*`.
- Imports relatifs suffixés `.ts`.

**Réglages par défaut (§4.1, §14 H2)**
- Fuseau `Europe/Paris`.
- Notification à `07:30`.
- Heures des repas : `07:30` / `12:30` / `16:30` / `19:30`.
- Horizon de 4 jours, réglable de 1 à 7.
- Fenêtre d'historique : 14 jours.

**Tâches planifiées**
- Nuit : `0 20 * * *` et `0 2 * * *` (UTC).
- Matin : `*/5 * * * *`.
- Une notification est due quand l'heure locale est dans l'heure qui suit `heureNotification`, une fois par jour local.

**SQL**
- RLS activée sur **toutes** les tables de `public`. Politiques sur `utilisateur_id = (select auth.uid())`.
- Toute fonction `security definer` porte `set search_path = ''` et qualifie entièrement les noms.
- Les fonctions `taches_*` sont exécutables par `service_role` seulement.
- Aucune valeur secrète dans un fichier du dépôt : les jetons et les clés vivent dans Vault.

**Clés Supabase**
- Côté utilisateur : clé publiable dans l'en-tête `apikey`, jeton de l'utilisateur dans `Authorization`.
- Côté tâches : clé secrète dans l'en-tête `apikey`, sans `Authorization`.
- Lues dans `SUPABASE_PUBLISHABLE_KEYS` et `SUPABASE_SECRET_KEYS` (objets JSON, entrée `default`).
- Jamais les clés historiques `anon` ni `service_role` : fin de vie fin 2026.

**Dépendances** épinglées en version exacte (voir Tech Stack).

**Déploiement :** uniquement à la Task 13, par le contrôleur, via le connecteur Supabase. Le mot de passe de la base n'apparaît jamais nulle part.

**Commits :** messages en français, préfixe conventionnel. Le message se termine par les lignes :
```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EV8JYqnHhimYbgJgHevRpb
```

## Review Focus

1. **Date passée ou hors horizon** dans une action (`autre_chose`, `regenerer`, `statut`) : réponse 409 avec `jour_passe` ou `jour_hors_horizon`, rien n'est écrit. Testé aux Tasks 10 et 12.
2. **Double tapotement** (deux actions sur le même état) : aucune écriture perdue. La seconde est rejouée sur l'état à jour, ou répond 409 `conflit` après 2 essais. Testé aux Tasks 6 et 12.
3. **Minuit et changement d'heure :**
   - la date du jour est la date locale de Paris, même à 00 h 30 ;
   - la notification est due une seule fois par jour local, à la bonne heure en hiver comme en été.

   Testé aux Tasks 8 et 9.
4. **Abonnement push expiré** (404 ou 410) : il est supprimé, les autres abonnements reçoivent la notification, sans plantage. Testé aux Tasks 11 et 12.
5. **Réglages invalides** (répartition ≠ 100, horizon 0 ou 8, heure `25:00`, fuseau inconnu, cible manuelle sous le métabolisme de base, 5 portions par cuisson) : réponse 400 qui liste toutes les raisons, rien n'est enregistré. Testé aux Tasks 10 et 12.

---

## Structure des fichiers

```
package.json                      scripts racine : test/typecheck de tous les paquets, donnees:seed, fonctions:construire
tsconfig.scripts.json             + supabase/functions
.gitignore                        + supabase/.build/
data/accompagnements.json         catalogue §4.12 (Task 2)
packages/core/src/
  types.ts                        + Accompagnement, AccompagnementPlanifie, RepasPlanifie.accompagnement
  accompagnement.ts               choisirAccompagnements, avecAccompagnement (Task 2)
  recalcul.ts                     recalculerApresReglages (Task 4)
  horizon.ts edition.ts remplacement.ts planificateur.ts courses.ts validation.ts   (Tasks 1 et 3)
packages/serveur/
  package.json tsconfig.json tsconfig.test.json
  src/
    etat.ts          types de l'état stocké, Reglages, Ecritures, Reference, ErreurMetier
    temps.ts         dateLocale, heureLocale
    canonique.ts     egalProfond
    differences.ts   differences(avant, apres) → Ecritures
    cas-plan.ts      contexte, figerRepasPasses, assurerHorizon, autreChose, regenerer, changerStatut
    cas-reglages.ts  validerSaisie, appliquerReglages, enregistrerRetour
    cas-courses.ts   listeDeCourses, marquerCoursesFaites
    resume.ts        resumeDuJour
    push.ts          genererClesVapid, envoyerNotification
    depot.ts         interface Depot, depotPostgrest, erreurs du dépôt
    http.ts          creerGestionnaire (routes, authentification, CORS, conflits)
    index.ts
  test/
    pglite.ts        baseDeTest, creerUtilisateur, enTantQue, depotPglite
    donnees.ts       chargement des vraies données, fabriques d'état
    *.test.ts
supabase/
  tests/prelude.sql                     bouchons Supabase pour PGlite
  migrations/20261202100000_extensions.sql          (distant uniquement)
  migrations/20261202100100_schema.sql
  migrations/20261202100200_rpc.sql
  migrations/20261202100300_donnees_ingredients.sql  (généré)
  migrations/20261202100400_donnees_recettes.sql     (généré)
  migrations/20261202100500_taches.sql
  migrations/20261202100600_cron.sql
  functions/cuisine/index.ts            entrée Deno
  README.md                             déploiement et vérification
scripts/
  generer-seed.ts                       données JSON → migrations SQL (--verifier)
  construire-fonctions.ts               bundle esbuild → supabase/.build/cuisine/index.ts
```

## Commandes de vérification (toutes les tâches)

- `npm test` : tous les paquets passent.
- `npm run typecheck` : aucune erreur.
- `npm run donnees:valider` : 0 erreur.
- À partir de la Task 7 : `npm run donnees:seed -- --verifier` (migrations générées à jour).

Les quatre passent avant chaque commit.

---

### Task 1 : Cœur — restes (NB-1, M-a, M-b, M-c, M-d, M-e)

**Files :**
- Modify : `packages/core/src/horizon.ts`, `packages/core/src/edition.ts`, `packages/core/src/remplacement.ts`
- Test : `packages/core/test/edition.test.ts`, `packages/core/test/horizon.test.ts`, `packages/core/test/remplacement.test.ts`

**Interfaces :**
- Produces :
  - `PlanHorizon { jours: PlanJour[]; preparations: Preparation[]; avertissements?: string[] }`. `planifierHorizon` renvoie toujours `avertissements`, éventuellement `[]`.
  - `reajusterJour(ctx, jour, ajustements = AJUSTEMENTS_VIDES, figees: ReadonlySet<string> = new Set()): PlanJour`.
  - `preparationsCuisinees(h: PlanHorizon, historique: readonly RepasPlanifie[]): Set<string>` dans `edition.ts`.
  - `garderJoursInchanges(avant: readonly PlanJour[], apres: readonly PlanJour[]): PlanJour[]` dans `edition.ts`.

- [ ] **Step 1 : tests en échec**
  - `edition.test.ts` › `NB-1 : reste perdu dont la cuisson est dans l'historique`.
    - Mise en place :
      - `historique` = la veille, avec le dîner cuisiné du lot `p` (2 portions) ;
      - `h` commence le lendemain : son déjeuner est l'unique portion de `p` ;
      - tous les jours suivants de `h` sont approvisionnés.
    - Action : `remplacerDansHorizon(ctx, h, date, 'dejeuner', historique, { joursApprovisionnes })`.
    - Attendu :
      - `avertissements` contient `reste_perdu:<date>:dejeuner` ;
      - `verifierHorizon(res.horizon, historique)` vaut `[]` ;
      - `res.horizon.preparations` contient encore `p` avec `facteurs` = `[facteur de la cuisson]`.
  - `edition.test.ts` › `M-a : lot non cuisiné signalé`.
    - Un horizon cohérent dont on passe la cuisson du lot à `desactive` (écriture directe, sans l'API), avec une portion encore `prevu` : `verifierHorizon` contient `lot_non_cuisine:<id>`.
    - Même cas avec la cuisson `mange` : ce code n'apparaît pas.
  - `edition.test.ts` › `M-b : une boîte déjà cuisinée garde sa taille`.
    - Mise en place : cuisson du lot au jour J, au statut `mange` ; portion au jour J+1. On désactive le petit-déjeuner de J+1 dans `ajustementsParDate`, donc la cible du déjeuner monte.
    - Action : `reajusterJourDansHorizon(ctx, h, J+1, [], options)`.
    - Attendu : le `facteur` de la portion et les `facteurs` de la préparation sont inchangés.
    - Cas témoin : si la cuisson est `prevu`, la portion est bien redimensionnée.
  - `horizon.test.ts` › `M-c : portions achetées perdues signalées`.
    - Reprendre le cas « sans » existant (portion achetée qu'aucun créneau n'accepte) : `h.avertissements` contient `portions_achetees_perdues:<id>:1`.
    - Un horizon ordinaire renvoie `avertissements: []`.
  - `edition.test.ts` › `M-e : garderJoursInchanges`.
    - Jour avant : relâchements `['variete']`. Jour après : mêmes repas (objets différents mais égaux), relâchements `[]`. Le résultat est l'objet d'avant (`toBe`).
    - Repas différents avec `['budget']` : le jour après est renvoyé avec les relâchements `['variete', 'budget']`.
    - Un jour absent d'avant est renvoyé tel quel.
- [ ] **Step 2 : lancer et voir échouer.** `npm exec -w @cuisine/core -- vitest run edition horizon remplacement` : les 5 nouveaux tests sont en FAIL.
- [ ] **Step 3 : implémenter**
  - **NB-1** dans `deplacerReste`. Quand la dernière portion de `h` est perdue et qu'aucune cuisson du lot n'est dans `h` (elle est dans l'historique) :
    - garder la préparation avec `[facteurs[0], …portions absentes]`, comme la décision G du plan 1 ;
    - ne pas retirer `preparationId` des repas.
    - Si la cuisson est dans `h`, le comportement actuel (R13) reste.
  - **M-a** dans `verifierHorizon` : nouveau code `lot_non_cuisine:<id>` quand la cuisson est `mange_ailleurs` ou `desactive` alors qu'une portion est `prevu`. Mettre à jour la JSDoc qui liste les codes.
  - **M-b :**
    - `reajusterJour` garde le `facteur` des repas `reste` dont `preparationId ∈ figees` ;
    - `reajusterJourDansHorizon` passe `preparationsCuisinees(h, historique)`. Ce sont les lots dont la cuisson est au statut `mange`, ou se trouve dans l'historique antérieur à `h` avec un statut autre que `mange_ailleurs` ou `desactive` ;
    - les `facteurs` de ces préparations ne sont pas réécrits.
  - **M-c :**
    - un lot est **engagé** si sa cuisson est sur un jour approvisionné, ou au statut `mange`, ou dans l'historique ;
    - pour chaque préparation d'entrée engagée et gardée, si le résultat contient moins de portions que `facteurs.length − 1`, ajouter `portions_achetees_perdues:<id>:<n>`, où `n` est le nombre de portions perdues.
  - **M-d :** dans la JSDoc d'en-tête de `edition.ts`, écrire que `h` doit contenir **tous** les jours planifiés postérieurs à `historique`. Sinon, les portions situées après le dernier jour de `h` deviennent orphelines.
  - **M-e :** `garderJoursInchanges` compare les repas par égalité structurelle (sérialisation canonique, clés triées) et fusionne les relâchements avec `unionRelachements`.
- [ ] **Step 4 : lancer.** `npm test` : tout passe, y compris les tests existants.
- [ ] **Step 5 : commit.** `fix(core): restes — lot gardé quand la cuisson est dans l'historique, lots cuisinés figés, signalements`

---

### Task 2 : Cœur — catalogue d'accompagnements

**Files :**
- Create : `packages/core/src/accompagnement.ts`, `data/accompagnements.json`, `packages/core/test/accompagnement.test.ts`
- Modify :
  - `packages/core/src/types.ts` ;
  - `packages/core/src/planificateur.ts`, pour le seul champ `ContextePlan.accompagnements` ;
  - `packages/core/src/validation.ts`, `packages/core/src/index.ts` ;
  - `scripts/valider-donnees.ts`, `data/README.md` ;
  - `packages/core/test/fixtures.ts`, `packages/core/test/validation.test.ts`, `packages/core/test/donnees.test.ts`.

**Interfaces :**
- Produces (types.ts) :
```ts
export interface Accompagnement {
  id: string; nom: string; ingredientId: string; unite: 'g' | 'ml' | 'unite';
  pas: number; pasMin: number; pasMax: number; libellePas?: string; creneaux: Creneau[];
}
export interface AccompagnementPlanifie {
  id: string; ingredientId: string; quantite: number; unite: 'g' | 'ml' | 'unite';
  nutriments: Nutriments; coutEur: number; poidsG: number;
}
// RepasPlanifie gagne : accompagnement?: AccompagnementPlanifie
// Ses nutriments, coutEur, poidsG et satiete sont alors les TOTAUX plat + accompagnement ; facteur et legumesG restent ceux du plat.
```
- Produces :
  - `ContextePlan.accompagnements?: readonly Accompagnement[]`. Absent, la fonction est désactivée et tout reste comme avant.
  - Dans `accompagnement.ts` :
    - `SEUIL_ACCOMPAGNEMENT = 0.1` ;
    - `avecAccompagnement(ctx, repas, a, n): RepasPlanifie` : le repas plus `n` pas de `a` ;
    - `choisirAccompagnements(ctx, repas, cible, plafondEur, interdits = new Set<string>()): RepasPlanifie[]`, qui renvoie au plus 2 variantes.
  - `validerAccompagnement(a: Accompagnement, ings: ReadonlyMap<string, Ingredient>): string[]` dans `validation.ts`.

**Règles de `choisirAccompagnements` (§4.12) :**
- Renvoie `[]` dans ces cas :
  - aucun catalogue ;
  - créneau `collation` ;
  - `repas.nutriments.kcal ≥ (1 − 0,1) × cible`.
- **Candidats :**
  - le créneau est dans `a.creneaux` et `a.id ∉ interdits` ;
  - l'ingrédient existe, n'est pas dans `preferences.ingredientsExclus` et aucune de ses familles n'est dans `famillesExclues(preferences)`.
- **Dose :** `n ∈ [pasMin, pasMax]` qui minimise `|kcal du total − cible|`. À égalité, le plus petit `n`.
- **Budget :** variante écartée si `repas.coutEur + coût de l'accompagnement > plafondEur`.
- **Tri :** écart croissant, puis satiété décroissante, puis `id`.
- **Calcul :** nutriments, coût et poids comme une ligne de recette non ajustable (`grammes`, `prixEffectif`) ; satiété recalculée sur le total (`scoreSatiete`).

**Catalogue `data/accompagnements.json` :** 10 entrées, dans cet ordre.

| id | ingrédient | unité | pas | min–max | libellePas | créneaux |
|---|---|---|---|---|---|---|
| pain-complet | pain_complet | g | 30 | 1–4 | tranche | pdj, déj, dîner |
| pomme | pomme | unite | 1 | 1–2 | pomme | pdj, déj, dîner |
| banane | banane | unite | 1 | 1–2 | banane | pdj, déj, dîner |
| clementines | clementine | unite | 1 | 2–4 | clémentine | pdj, déj, dîner |
| fromage-blanc | fromage_blanc_0 | g | 100 | 2–4 | — | pdj, déj, dîner |
| skyr | skyr | g | 100 | 2–3 | — | pdj, déj, dîner |
| yaourt-grec | yaourt_grec | unite | 1 | 1–2 | pot | pdj, déj, dîner |
| compote | compote_pomme | g | 100 | 1–2 | — | pdj, déj, dîner |
| semoule | semoule | g | 25 | 2–4 | — | déj, dîner |
| pois-chiches | pois_chiches_boite | g | 50 | 2–4 | — | déj, dîner |

Noms affichés : Pain complet, Pomme, Banane, Clémentines, Fromage blanc 0 %, Skyr, Yaourt grec, Compote de pomme, Semoule, Pois chiches.

**`validerAccompagnement` signale :**
- un ingrédient inconnu ;
- une unité `unite` sans `poidsUnitaireG` ;
- un `pas` ≤ 0 ;
- `pasMin` < 1, `pasMin` > `pasMax` ou `pasMax` > 6 ;
- des créneaux vides ou contenant `collation` ;
- des kcal à `pasMin` < 60 ou à `pasMax` > 360 ;
- un `id` en double. Ce contrôle est fait par le script de validation, pas par la fonction.

- [ ] **Step 1 : tests en échec** (`accompagnement.test.ts`). Fixtures : ajouter à `fixtures.ts` deux ingrédients d'accompagnement (pain : famille `gluten` ; fruit : famille `fruit`) et un petit catalogue.
  - `aucun accompagnement quand le plat tient la cible` : kcal = 0,92 × cible donne `[]`.
  - `jamais à la collation`.
  - `dose la plus proche de la cible` : plat de 900 kcal, cible 1 240, pain à 70 kcal le pas, de 1 à 4 pas.
    - On attend `quantite = 120`, `unite = 'g'` et `nutriments.kcal ≈ 900 + 4 × 70,2` (à 0,1 près).
    - `facteur` inchangé ; `coutEur` = coût du plat + coût du pain ; `poidsG` = poids du plat + 120.
  - `exclusions strictes` : famille `gluten` exclue, donc aucune variante pain. `ingredientsExclus` contient le fruit, donc aucune variante fruit.
  - `plafond de budget` : une variante dont le total dépasse `plafondEur` est absente.
  - `interdits` : un id interdit est absent.
  - `au plus 2 variantes, triées par écart puis satiété`.
  - `validation.test.ts` › chacun des 6 cas d'erreur de `validerAccompagnement`, plus un cas valide qui renvoie `[]`.
  - `donnees.test.ts` › `data/accompagnements.json` :
    - 10 entrées, identifiants uniques ;
    - `validerAccompagnement` vaut `[]` pour chacune avec les vrais ingrédients.
- [ ] **Step 2 : lancer et voir échouer.** `npm exec -w @cuisine/core -- vitest run accompagnement validation donnees`
- [ ] **Step 3 : implémenter**
  - Les types, `accompagnement.ts`, `validerAccompagnement` et le fichier de données.
  - `scripts/valider-donnees.ts` valide aussi `data/accompagnements.json`, y compris les doublons.
  - `data/README.md` : une section « Accompagnements » qui reprend le §4.12 en 3 lignes.
  - `index.ts` réexporte `accompagnement.ts`.
- [ ] **Step 4 : lancer.** `npm test` et `npm run donnees:valider` : tout passe, 0 erreur.
- [ ] **Step 5 : commit.** `feat(core): catalogue d'accompagnements ajustables (§4.12)`

---

### Task 3 : Cœur — l'accompagnement dans le plan, les restes, le réajustement et les courses

**Files :**
- Modify : `packages/core/src/planificateur.ts`, `horizon.ts`, `remplacement.ts`, `courses.ts`
- Test : `planificateur.test.ts`, `horizon.test.ts`, `remplacement.test.ts`, `courses.test.ts`, `acceptation.test.ts`

**Interfaces :**
- Consumes : `choisirAccompagnements` et `avecAccompagnement` (Task 2), `reajusterJour(…, figees)` (Task 1).
- Produces : `portionPour(ctx, r, c, date, aj, prepId, interdits: ReadonlySet<string> = new Set())`. Les autres signatures ne changent pas.

**Comportement :**
1. **`candidats` (planificateur).**
   - Pour chaque recette, garder le candidat « plat seul ».
   - Si le plat est court, ajouter un candidat par variante de `choisirAccompagnements(ctx, repas, cible, budget × 1,25)`. Le score est calculé avec la même formule, sur le repas total.
2. **`compatible`.** Un candidat est refusé si un autre repas du jour (imposés et autres choix) porte un accompagnement de même `id`. Cette règle est stricte : elle tient aussi quand la variété est relâchée.
3. **`portionPour`.** Si la portion est courte, on prend la meilleure variante (plafond = budget × 1,1, `interdits`), puis on contrôle la tolérance à ±10 % sur le total. `deplacerReste` passe en `interdits` les accompagnements des autres repas du jour cible.
4. **`reajusterJour`.**
   - Chaque repas prévu est reconstruit sans accompagnement, avec le nouveau facteur, ou le facteur d'origine si son lot est figé.
   - S'il est court, il reçoit la meilleure variante (plafond = budget × 1,1, `interdits` = accompagnements déjà pris ce jour-là, en traitant les créneaux dans l'ordre).
   - Sinon, il n'a plus d'accompagnement.
5. **`listeCourses`.**
   - Les besoins ajoutent l'accompagnement de **chaque** repas prévu de la plage, qu'il soit cuisiné ou un reste.
   - `totalPortionsEur` inclut déjà son coût.
6. **`achatsEnPlus`.** Ajoute l'ingrédient de l'accompagnement s'il n'est ni « placard » ni déjà acheté.

- [ ] **Step 1 : tests en échec**
  - `planificateur.test.ts` :
    - `un plat trop court reçoit un accompagnement` : cible élevée, jour planifié. Le repas porte `accompagnement` et ses kcal sont à ±10 % de la cible.
    - `jamais deux fois le même accompagnement dans la journée` : deux créneaux courts.
      - Avec un catalogue de 2 entrées, les `id` diffèrent.
      - Avec 1 entrée, un seul repas en porte un.
    - `sans catalogue, aucun accompagnement`.
  - `horizon.test.ts` › `une portion courte reçoit un accompagnement` ; `deplacerReste respecte les accompagnements du jour`.
  - `remplacement.test.ts` :
    - `reajusterJour ajoute un accompagnement quand la cible monte et le retire quand elle redescend` ;
    - `lot figé : la boîte garde sa taille, l'accompagnement comble`.
  - `courses.test.ts` :
    - `les accompagnements sont achetés, y compris sur un reste` : grammes additionnés ;
    - `achatsEnPlus inclut l'accompagnement`.
  - `acceptation.test.ts` : remplacer le test `critère 8 / I1` par `critère 8 : petit-déjeuner sauté, profil A, accompagnements`.
    - Contexte avec `accompagnements` = vrai catalogue, petit-déjeuner désactivé le `2026-12-08`.
    - Les cibles restent `{ dejeuner: 1242, collation: 380, diner: 1139 }`.
    - Le déjeuner porte un accompagnement.
    - `|Σ kcal − 2 760| ≤ 0,05 × 2 760`.
    - Aucun avertissement `journee_allegee`.
  - `acceptation.test.ts` › `30 jours sans petit-déjeuner, profil A`. `planifierHorizon` sur `DATES`, avec le petit-déjeuner désactivé chaque jour. Attendu :
    - au moins 90 % des jours sans `journee_allegee` ;
    - aucun jour avec deux accompagnements de même `id` ;
    - aucune collation avec accompagnement ;
    - tout repas ≤ budget × 1,25 ;
    - `verifierHorizon` vaut `[]`.
  - `acceptation.test.ts` › les critères 2 et 3 sont rejoués pour A et B avec le vrai catalogue dans le contexte, sur 30 jours non modifiés. Les seuils sont inchangés.
- [ ] **Step 2 : lancer et voir échouer.** `npm test`
- [ ] **Step 3 : implémenter les 6 points ci-dessus.**
  - Si le seuil de 90 % n'est pas atteint, **ne pas** modifier le catalogue ni les seuils. Le noter dans le rapport avec les chiffres obtenus : le contrôleur tranche.
- [ ] **Step 4 : lancer.** `npm test`, `npm run typecheck`, `npm run donnees:valider`
- [ ] **Step 5 : commit.** `feat(core): accompagnement ajustable dans le plan, les restes et les courses`

---

### Task 4 : Cœur — recalcul après un changement de réglages (§4.4)

**Files :**
- Create : `packages/core/src/recalcul.ts`, `packages/core/test/recalcul.test.ts`
- Modify : `packages/core/src/index.ts`

**Interfaces :**
- Consumes : `planifierHorizon`, `remplacerDansHorizon`, `reajusterJourDansHorizon`, `garderJoursInchanges`, `estAutorisee`, `OptionsEdition`, `ResultatEdition`.
- Produces :
```ts
export type ChangementReglages = 'exclusions' | 'cibles' | 'budgets' | 'gouts';
export function recalculerApresReglages(
  ctx: ContextePlan,                  // AVEC les nouveaux réglages
  h: PlanHorizon,                     // jours planifiés à partir d'aujourd'hui (tous, M-d)
  historique: readonly RepasPlanifie[],
  changements: readonly ChangementReglages[],
  options?: OptionsEdition,
): ResultatEdition
```

**Algorithme :**
1. **Si `changements` ne contient que `gouts`, ou est vide :** renvoyer `h` inchangé.
2. **Si au moins un de `exclusions`, `cibles` ou `budgets` est présent :** replanifier les jours non approvisionnés avec `planifierHorizon(ctx, …)`. Paramètres :
   - `dates` = dates de `h` ;
   - `conserves` = tous les repas des jours approvisionnés, plus les repas non `prevu` des autres jours ;
   - `preparations` = celles de `h` ;
   - `ajustementsParDate` et `joursApprovisionnes` = ceux des options.

   Appliquer ensuite `garderJoursInchanges(h.jours, résultat.jours)`.
3. **Si `exclusions` est présent :** sur les jours approvisionnés, chaque repas `prevu` devenu interdit est remplacé par `remplacerDansHorizon`, avec `ingredientsAchetes`. Un repas est interdit si `estAutorisee` échoue (en ignorant `temps` pour un reste) ou si sa recette est dans `gout.exclues`. On traite les repas dans l'ordre chronologique, en cumulant `achatsEnPlus` (sans doublon) et les avertissements.
4. **Si `cibles` est présent :** `reajusterJourDansHorizon` sur chaque jour approvisionné.
5. **Les budgets** ne touchent pas les jours approvisionnés.
6. **Les repas non `prevu`** ne sont jamais modifiés.

- [ ] **Step 1 : tests en échec** (`recalcul.test.ts`, vraies données, profil A, horizon de 4 jours planifié avec `creerRng(7)`, J1 approvisionné).
  - `goûts : horizon identique` (`toBe`).
  - `nouvelle exclusion (famille boeuf)` :
    - aucun repas de J2 à J4 ne contient d'ingrédient de la famille `boeuf` ;
    - sur J1, les repas au bœuf sont remplacés et les autres restent identiques ;
    - `verifierHorizon` vaut `[]` ;
    - `achatsEnPlus` est un tableau sans doublon.
  - `cibles (poids 80 → 90)` :
    - J1 garde ses recettes, et les facteurs de ses repas prévus changent ;
    - de J2 à J4, chaque repas est à ±10 % de sa nouvelle cible, ou un relâchement est signalé.
  - `budgets (5 € → 3 €)` :
    - J1 est identique ;
    - de J2 à J4, chaque repas coûte ≤ 3 × 1,25 €.
  - `un repas mangé n'est jamais modifié` : le déjeuner de J1 au statut `mange` reste identique après une exclusion qui le viserait.
- [ ] **Step 2 : lancer et voir échouer.** `npm exec -w @cuisine/core -- vitest run recalcul`
- [ ] **Step 3 : implémenter** `recalculerApresReglages` dans `recalcul.ts`.
- [ ] **Step 4 : lancer.** `npm test`
- [ ] **Step 5 : commit.** `feat(core): recalcul de l'horizon après un changement de réglages (§4.4)`

---

### Task 5 : Base — harnais PGlite, schéma, RLS, compte unique

**Files :**
- Create :
  - `packages/serveur/package.json` : nom `@cuisine/serveur`, `type: module`, `exports: ./src/index.ts`, scripts `test` (`vitest run`) et `typecheck`. Dépendances `@cuisine/core: "*"` et `@block65/webcrypto-web-push: "2.0.0"` ; dépendance de développement `@electric-sql/pglite: "0.3.16"`.
  - `packages/serveur/tsconfig.json` (`lib: ["ES2022", "DOM"]`, `types: []`, `include: ["src"]`) et `tsconfig.test.json` (`types: ["node"]`, `src` + `test`).
  - `packages/serveur/src/index.ts` (vide pour l'instant).
  - `supabase/tests/prelude.sql`.
  - `supabase/migrations/20261202100000_extensions.sql`, `supabase/migrations/20261202100100_schema.sql`.
  - `packages/serveur/test/pglite.ts`, `packages/serveur/test/schema.test.ts`.
- Modify :
  - `package.json` racine : `"test": "npm test --workspaces --if-present"`, `"typecheck": "npm run typecheck --workspaces --if-present && tsc -p tsconfig.scripts.json"` ;
  - `.gitignore` : ajouter `supabase/.build/`.

**Interfaces :**
- Produces (`test/pglite.ts`) :
```ts
export async function baseDeTest(options?: { donnees?: boolean }): Promise<PGlite>
// prelude puis migrations triées par nom, sauf *_extensions.sql ; *_donnees_*.sql seulement si donnees === true
export async function creerUtilisateur(db: PGlite, id?: string): Promise<string>   // insère dans auth.users, renvoie l'id
export async function enTantQue<T>(db: PGlite, role: 'anon' | 'authenticated' | 'service_role', sub: string | null,
  fn: (tx: Transaction) => Promise<T>): Promise<T>
// transaction : set local role <role>, puis set_config('request.jwt.claims', {"sub": sub, "role": role}, true)
```

**`prelude.sql`** reproduit Supabase :
- **Rôles :** `anon`, `authenticated` (nologin), `service_role` (nologin, bypassrls). `grant usage on schema public` aux trois.
- **Privilèges par défaut :** comme Supabase, `alter default privileges in schema public grant all on tables, sequences, functions to anon, authenticated, service_role`.
- **Schéma `auth` :**
  - table `auth.users(id uuid primary key default gen_random_uuid(), email text unique, created_at timestamptz default now())` ;
  - `auth.uid()` = `coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid` ;
  - usage et exécution accordés aux trois rôles.
- **`vault` :**
  - table `vault.secrets(id uuid pk default gen_random_uuid(), name text unique, secret text not null)` ;
  - `vault.create_secret(new_secret text, new_name text default null, new_description text default '') returns uuid` ;
  - vue `vault.decrypted_secrets(id, name, decrypted_secret)`.
- **`cron` :**
  - table `cron.job(jobid bigserial, jobname text unique, schedule text, command text)` ;
  - `cron.schedule(job_name text, schedule text, command text) returns bigint`, qui insère ou remplace par nom ;
  - `cron.unschedule(job_name text) returns boolean`.
- **`net` :**
  - table `net.appels(id bigserial, url text, body jsonb, headers jsonb)` ;
  - `net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint`, qui enregistre l'appel.

**`20261202100000_extensions.sql`** (appliquée seulement sur le projet distant) : `create extension if not exists pg_cron;` et `create extension if not exists pg_net with schema extensions;`.

**`20261202100100_schema.sql` :**
- **Schéma `prive`** : `revoke all on schema prive from public, anon, authenticated`.
- **Référence**, une colonne `donnees jsonb not null` par ligne : `public.ingredient(id text pk, …)`, `public.recette(id text pk, …)`, `public.accompagnement(id text pk, …)`.
  - RLS, politique `select` pour `authenticated` ;
  - `revoke insert, update, delete … from anon, authenticated` ;
  - `revoke all … from anon`.
- **Données de l'utilisateur :** chaque table a `utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade`, une RLS « for all to authenticated using / with check `utilisateur_id = (select auth.uid())` », un `revoke all … from anon` et un index sur `utilisateur_id` quand ce n'est pas le début de la clé primaire.
  - `profil` (pk `utilisateur_id`) :
    - `profil jsonb`, `preferences jsonb`, `reglages jsonb` ;
    - `version bigint not null default 0`, `derniere_notification date`, `maj_le timestamptz not null default now()`.
  - `plan_jour` :
    - `date date`, `plan jsonb not null`, `ajustements jsonb not null`, `approvisionne boolean not null default false`, `maj_le` ;
    - pk `(utilisateur_id, date)`.
  - `preparation` : `id text`, `donnees jsonb not null`, pk `(utilisateur_id, id)`.
  - `retour` :
    - `id bigint generated always as identity pk`, `recette_id text not null`, `date date not null` ;
    - `type text not null check (type in ('like','dislike','autre_chose','favori','retrait_favori','exclusion'))` ;
    - `cree_le timestamptz default now()`.
  - `prix_utilisateur` : `ingredient_id text references public.ingredient(id)`, `prix numeric not null check (prix > 0)`, pk `(utilisateur_id, ingredient_id)`.
  - `liste_courses` :
    - `id uuid pk default gen_random_uuid()`, `du date not null`, `au date not null check (au >= du)` ;
    - `faite_le timestamptz`, `ingredients_achetes text[] not null default '{}'`, `cree_le` ;
    - index unique partiel `(utilisateur_id) where faite_le is null`.
  - `article_coche` : `liste_id uuid references public.liste_courses(id) on delete cascade`, `ingredient_id text not null`, pk `(liste_id, ingredient_id)`.
  - `abonnement_push` : `endpoint text not null`, `p256dh text not null`, `auth text not null`, `cree_le`, pk `(utilisateur_id, endpoint)`.
- **Compte unique :** `prive.un_seul_compte()` (security definer, `search_path = ''`), déclenchée `before insert on auth.users`. S'il existe déjà une ligne, elle lève `raise exception 'compte_unique'`.

- [ ] **Step 1 : tests en échec** (`schema.test.ts`).
  - `RLS activée sur toutes les tables de public` : `select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity` vaut `[]`.
  - `chaque utilisateur ne voit que ses lignes`. Pour chacune des 8 tables d'utilisateur :
    - en tant que `postgres`, insérer une ligne pour A et une pour B ;
    - `enTantQue('authenticated', A)` ne compte qu'une ligne ;
    - insérer une ligne avec `utilisateur_id = B` échoue (`row-level security`).
  - `anon ne lit ni n'écrit rien` : `select` sur chaque table d'utilisateur et de référence → erreur `permission denied`.
  - `référence en lecture seule` : `authenticated` lit `ingredient`, et `insert` → erreur.
  - `compte unique` : le premier `creerUtilisateur` réussit, le second lève `compte_unique`.
  - `suppression en cascade` : `delete from auth.users` laisse 0 ligne dans chaque table d'utilisateur.
  - `contraintes` : type de retour inconnu, prix 0, `au < du`, deux listes ouvertes → chacun lève une erreur.
- [ ] **Step 2 : lancer et voir échouer.** `npm install`, puis `npm exec -w @cuisine/serveur -- vitest run schema`
- [ ] **Step 3 : implémenter** `prelude.sql`, les deux migrations et `pglite.ts`.
- [ ] **Step 4 : lancer.** `npm test`, `npm run typecheck`
- [ ] **Step 5 : commit.** `feat(base): schéma, RLS et compte unique, testés dans PGlite`

---

### Task 6 : Base — RPC de l'état (charger, enregistrer, exporter, supprimer)

**Files :**
- Create : `supabase/migrations/20261202100200_rpc.sql`, `packages/serveur/test/rpc.test.ts`

**Interfaces (contrat JSON, repris tel quel par `etat.ts` à la Task 9) :**
- `public.charger_etat(p_du date, p_au date, p_utilisateur uuid default null) returns jsonb`. Fonction `security invoker`, `null` s'il n'y a pas de profil.
```json
{ "version": 3, "profil": {}, "preferences": {}, "reglages": {},
  "retours": [{ "recetteId": "", "date": "YYYY-MM-DD", "type": "" }],
  "prixUtilisateur": { "<ingredientId>": 2.2 },
  "jours": [{ "date": "", "plan": {}, "ajustements": {}, "approvisionne": false }],
  "preparations": [ {} ],
  "ingredientsAchetes": [""],
  "listeOuverte": { "id": "", "du": "", "au": "" } }
```
  Contenu des champs :
  - `retours` : tous, triés par `(date, id)` ;
  - `jours` : `p_du ≤ date ≤ p_au`, triés par date ;
  - `preparations` : `donnees` dont `dateLimite ≥ p_du`, triées par `id` ;
  - `ingredientsAchetes` : union triée, sans doublon, des `ingredients_achetes` des listes faites dont `au ≥ p_du` ;
  - `listeOuverte` : `null` s'il n'y en a pas.
- `public.enregistrer_etat(p_ecritures jsonb, p_utilisateur uuid default null) returns jsonb`. Fonction `security invoker`, qui renvoie `{ "version": n, "listeId": uuid | null }`.
```json
{ "versionAttendue": 3,
  "profil": { "profil": {}, "preferences": {}, "reglages": {} },
  "retours": [], "jours": [], "preparations": [], "preparationsSupprimees": [],
  "liste": { "id": null, "du": "", "au": "", "faite": false, "ingredientsAchetes": [] } }
```
  - `profil` et `liste` sont facultatifs.
  - Sans ligne `profil` : `versionAttendue` doit valoir 0 et `profil` doit être présent, sinon `raise exception 'profil_absent'`.
  - Sinon : `version` doit égaler `versionAttendue`, sinon `raise exception 'conflit'` et rien n'est écrit. Puis `version = version + 1`.
  - Les jours et les préparations sont des `upsert`.
  - `liste.id` vaut `null` pour une création ; `faite: true` fixe `faite_le = now()` et `ingredients_achetes`.
- **Identité, dans les deux fonctions :**
  - `auth.uid()` non nul : `p_utilisateur` doit être nul ou égal, sinon `raise exception 'acces_refuse'` ;
  - `auth.uid()` nul et `current_user = 'service_role'` : `p_utilisateur` est obligatoire ;
  - dans tout autre cas : `raise exception 'non_authentifie'`.
  - `execute` révoqué pour `anon`.
- `public.charger_reference() returns jsonb` = `{ ingredients, recettes, accompagnements }`. Ce sont les `donnees` triées par `id`, pour `authenticated` et `service_role`.
- `public.exporter_donnees() returns jsonb` (invoker, `authenticated`) contient :
  - `profil`, `jours`, `preparations`, `retours`, `prixUtilisateur`, `listes` (avec leurs articles cochés) ;
  - `abonnements` : `endpoint` et `cree_le` seulement, **sans** `p256dh` ni `auth`.
- `public.supprimer_mes_donnees() returns void` (security definer, `search_path = ''`) : `delete from auth.users where id = auth.uid()`. Lève `non_authentifie` si `auth.uid()` est nul.

- [ ] **Step 1 : tests en échec** (`rpc.test.ts`).
  - `sans profil : null`.
  - `création puis aller-retour exact`. On enregistre un état complet avec `versionAttendue: 0` : profil A de `scripts/profils.ts`, 2 jours, 1 préparation, 1 retour, 1 liste ouverte. `charger_etat` renvoie exactement ces valeurs, avec `version: 1`.
  - `fenêtre` : les jours hors `[du, au]` et les préparations dont `dateLimite < du` sont absents.
  - `conflit` : avec une version périmée, l'appel lève `conflit`, et l'état et la version sont inchangés.
  - `identité` :
    - `authenticated` A qui vise B lève `acces_refuse` ;
    - `anon` reçoit `permission denied` ;
    - `service_role` sans `p_utilisateur` lève `non_authentifie`, et avec `p_utilisateur` = A, l'appel réussit.
  - `préparations supprimées`.
  - `listes` :
    - une création renvoie un `listeId` ;
    - `faite` donne `ingredientsAchetes` (union triée) et `listeOuverte: null` ;
    - une nouvelle liste ouverte est possible ensuite.
  - `export complet sans clés push`.
  - `suppression` : `supprimer_mes_donnees` en tant que A efface A et toutes ses lignes, mais pas B.
  - `charger_reference` : avec une ligne de chaque table insérée en `postgres`, il renvoie les trois listes triées.
- [ ] **Step 2 : lancer et voir échouer.** `npm exec -w @cuisine/serveur -- vitest run rpc`
- [ ] **Step 3 : implémenter** `20261202100200_rpc.sql`.
- [ ] **Step 4 : lancer.** `npm test`
- [ ] **Step 5 : commit.** `feat(base): RPC charger/enregistrer l'état avec version, export et suppression`

---

### Task 7 : Base — données de référence

**Files :**
- Create : `scripts/generer-seed.ts`, `supabase/migrations/20261202100300_donnees_ingredients.sql` et `20261202100400_donnees_recettes.sql` (générés), `packages/serveur/test/reference.test.ts`
- Modify : `package.json` racine (`"donnees:seed": "tsx scripts/generer-seed.ts"`)

**Interfaces :**
- `generer-seed.ts` :
  - lit `data/` et valide comme `valider-donnees.ts`, en réutilisant les mêmes fonctions du cœur ; il s'arrête avec le code 1 en cas d'erreur ;
  - produit deux fichiers SQL déterministes, avec un en-tête `-- Généré par scripts/generer-seed.ts — ne pas modifier.` :
    - ingrédients (`chargerIngredients`, donc avec `pour100g`) et accompagnements ;
    - recettes.
  - Chaque ligne : `insert into public.<table> (id, donnees) values ('<id>', $json$<JSON>$json$::jsonb) on conflict (id) do update set donnees = excluded.donnees;`.
  - Tri par `id`.
  - Avec `--verifier`, il compare au contenu des fichiers et sort avec le code 1 s'ils diffèrent.

- [ ] **Step 1 : tests en échec** (`reference.test.ts`, `baseDeTest({ donnees: true })`).
  - `charger_reference` en `authenticated` égale (`toEqual`) les valeurs calculées en TypeScript à partir de `data/`, triées par `id` :
    - `chargerIngredients(sources, extrait)` ;
    - les recettes ;
    - le catalogue d'accompagnements.
  - `chaque migration générée fait moins de 900 Ko`.
- [ ] **Step 2 : lancer et voir échouer.**
- [ ] **Step 3 : implémenter** le script, puis `npm run donnees:seed` pour produire les fichiers.
- [ ] **Step 4 : lancer.** `npm test`, puis `npm run donnees:seed -- --verifier` (code 0).
- [ ] **Step 5 : commit.** `feat(base): données de référence générées depuis data/`

---

### Task 8 : Base — tâches planifiées, jeton, notifications dues, clés VAPID

**Files :**
- Create : `supabase/migrations/20261202100500_taches.sql`, `supabase/migrations/20261202100600_cron.sql`, `packages/serveur/test/taches.test.ts`

**Interfaces :**
- **Jeton :** à la migration, si Vault n'a pas de secret `jeton_taches`, en créer un.
  - Valeur : `replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')`.
  - La migration doit pouvoir être rejouée sans changer le jeton.
- **Fonctions `security definer`, `search_path = ''`**, exécutables par `service_role` seulement (`revoke … from public, anon, authenticated`) :
  - `public.taches_verifier(p_jeton text) returns boolean` : faux si le jeton est vide ou différent ;
  - `public.taches_cles_vapid() returns jsonb` → `{ "publique", "privee" }` ou `null`. Les secrets Vault s'appellent `vapid_publique` et `vapid_privee` ;
  - `public.taches_enregistrer_cles_vapid(p_publique text, p_privee text) returns boolean`. Il renvoie vrai s'il a enregistré, faux si les clés existaient déjà (rien n'est remplacé).
- **Fonctions `security invoker`**, exécutables par `service_role` seulement :
  - `public.taches_utilisateurs() returns setof uuid` : les utilisateurs qui ont un profil ;
  - `public.taches_notifications_dues(p_maintenant timestamptz) returns table(utilisateur_id uuid, date_locale date)`. Est retenu le profil qui remplit toutes ces conditions :
    - `(reglages->>'notificationsActives')::boolean` ;
    - au moins un `abonnement_push` ;
    - avec `l = p_maintenant at time zone (reglages->>'fuseau')` et `h = (reglages->>'heureNotification')::time` : `l::time ≥ h`, `l::time < h + interval '1 hour'`, et `derniere_notification` est nulle ou `< l::date`.
  - `public.taches_marquer_notifie(p_utilisateur uuid, p_date date) returns void` ;
  - `public.taches_abonnements(p_utilisateur uuid) returns jsonb` → `[{ "endpoint", "p256dh", "auth" }]` ;
  - `public.taches_supprimer_abonnement(p_utilisateur uuid, p_endpoint text) returns void`.
- `public.cle_publique_vapid() returns text` (definer, pour `authenticated`) : la clé publique ou `null`.
- `prive.appeler_fonction(p_action text) returns bigint` (definer). Il lit dans Vault `url_fonction_cuisine` et `jeton_taches`.
  - Sans URL : renvoie `null`, sans appel.
  - Sinon : `net.http_post(url, body := jsonb_build_object('action', p_action), headers := jsonb_build_object('Content-Type', 'application/json', 'x-jeton-taches', <jeton>))`.
- **`20261202100600_cron.sql` :**
  - `cron.schedule('cuisine-nuit-1', '0 20 * * *', $$select prive.appeler_fonction('nuit')$$)` ;
  - `cron.schedule('cuisine-nuit-2', '0 2 * * *', …)`, avec la même commande ;
  - `cron.schedule('cuisine-matin', '*/5 * * * *', $$select prive.appeler_fonction('matin') where exists (select 1 from public.taches_notifications_dues(now()))$$)`.

- [ ] **Step 1 : tests en échec** (`taches.test.ts`).
  - `jeton créé une fois` : rejouer le fichier de migration laisse un seul secret, à la même valeur.
  - `taches_verifier` : le bon jeton renvoie vrai ; un mauvais jeton, `''` ou `null` renvoient faux.
  - `droits` : chaque fonction `taches_*` lève `permission denied` pour `authenticated` et `anon`, et fonctionne pour `service_role`.
  - `notifications dues`. Profil avec `heureNotification` = `07:30`, fuseau `Europe/Paris` et un abonnement :
    - hiver : `2026-12-07T06:32:00Z` → due ; `06:20Z` → non due ; `07:31Z` → due ; `08:31Z` → non due ;
    - été : `2026-07-01T05:31:00Z` → due ;
    - après `taches_marquer_notifie(A, '2026-12-07')` : plus due ce jour-là, à nouveau due le 8 à `06:32Z` ;
    - sans abonnement, ou avec `notificationsActives` à faux : non due.
  - `clés VAPID` :
    - `cle_publique_vapid()` vaut `null` avant ;
    - l'enregistrement renvoie vrai ;
    - un second enregistrement renvoie faux et ne change pas les valeurs ;
    - ensuite, `cle_publique_vapid()` renvoie la clé publique en `authenticated`.
  - `appeler_fonction` :
    - sans URL : `null` et aucune ligne dans `net.appels` ;
    - avec `url_fonction_cuisine` : une ligne avec l'URL, `headers->>'x-jeton-taches'` = le jeton et `body = {"action":"nuit"}`.
  - `cron` : `cron.job` contient les 3 tâches avec leurs horaires exacts.
- [ ] **Step 2 : lancer et voir échouer.**
- [ ] **Step 3 : implémenter** les deux migrations.
- [ ] **Step 4 : lancer.** `npm test`
- [ ] **Step 5 : commit.** `feat(base): tâches planifiées, jeton Vault, notifications dues, clés VAPID`

---

### Task 9 : Serveur — état, temps, écritures, horizon

**Files :**
- Create : `packages/serveur/src/etat.ts`, `temps.ts`, `canonique.ts`, `differences.ts`, `cas-plan.ts` (première partie), `packages/serveur/test/donnees.ts`, `temps.test.ts`, `differences.test.ts`, `horizon.test.ts`
- Modify : `packages/serveur/src/index.ts`

**Interfaces :**
- Produces (`etat.ts`), en reprenant le contrat JSON de la Task 6 :
```ts
export interface Reglages {
  fuseau: string; horizonJours: number; heureNotification: string;          // 'HH:MM'
  heuresRepas: Record<Creneau, string>; notificationsActives: boolean;
}
export const REGLAGES_DEFAUT: Reglages; // Europe/Paris, 4, '07:30', 07:30/12:30/16:30/19:30, true
export const FENETRE_HISTORIQUE_JOURS = 14;
export interface JourStocke { date: string; plan: PlanJour; ajustements: AjustementsJour; approvisionne: boolean }
export interface ListeOuverte { id: string | null; du: string; au: string }
export interface EtatUtilisateur {
  version: number; profil: Profil; preferences: Preferences; reglages: Reglages;
  retours: Retour[]; prixUtilisateur: Record<string, number>;
  jours: JourStocke[]; preparations: Preparation[]; ingredientsAchetes: string[];
  listeOuverte: ListeOuverte | null;
  listeFaite?: { id: string | null; du: string; au: string; ingredientsAchetes: string[] }; // transitoire : posé par marquerCoursesFaites, jamais chargé
}
export interface Reference { ingredients: Ingredient[]; recettes: Recette[]; accompagnements: Accompagnement[] }
export interface Ecritures {
  versionAttendue: number;
  profil?: { profil: Profil; preferences: Preferences; reglages: Reglages };
  retours: Retour[]; jours: JourStocke[]; preparations: Preparation[]; preparationsSupprimees: string[];
  liste?: { id: string | null; du: string; au: string; faite: boolean; ingredientsAchetes: string[] };
}
export interface Resultat { etat: EtatUtilisateur; avertissements: string[]; achatsEnPlus: string[] }
export type CodeErreur = 'profil_absent' | 'jour_passe' | 'jour_hors_horizon' | 'repas_absent'
  | 'liste_absente' | 'reglages_invalides' | 'requete_invalide';
export class ErreurMetier extends Error { constructor(readonly code: CodeErreur, readonly details: string[] = []) }
export function fenetreChargement(aujourdhui: string): { du: string; au: string } // [aujourdhui − 14, aujourdhui + 8]
```
- Produces (`temps.ts`) : `dateLocale(instant: Date, fuseau: string): string` et `heureLocale(instant: Date, fuseau: string): string` (`'HH:MM'`, sur 24 h), avec `Intl.DateTimeFormat`.
- Produces (`canonique.ts`) : `egalProfond(a: unknown, b: unknown): boolean`. Comparaison JSON canonique : clés triées, propriétés `undefined` ignorées.
- Produces (`differences.ts`) : `differences(avant: EtatUtilisateur | null, apres: EtatUtilisateur): Ecritures`.
  - `versionAttendue` = `avant?.version ?? 0`.
  - `profil` présent si le profil, les préférences ou les réglages diffèrent (toujours présent à la création).
  - `retours` = `apres.retours.slice(avant.retours.length)`.
  - Jours et préparations : seulement ceux qui diffèrent (`egalProfond`).
  - `preparationsSupprimees` : présentes avant et absentes après.
  - `liste` :
    - si `apres.listeFaite` existe : `{ …listeFaite, faite: true }` ;
    - sinon, si `listeOuverte` diffère : `{ …listeOuverte, faite: false, ingredientsAchetes: [] }`.
- Produces (`cas-plan.ts`) :
```ts
export function contexte(etat: EtatUtilisateur, ref: Reference, rng: () => number): ContextePlan
  // gout = construireModeleGout(retours, recettes, ingrédients) ; accompagnements = ref.accompagnements
export function figerRepasPasses(etat: EtatUtilisateur, maintenant: Date): EtatUtilisateur
  // jours < aujourd'hui local : prevu → mange ; aujourd'hui : prevu dont heuresRepas[c] ≤ heure locale → mange
export function horizonEtHistorique(etat: EtatUtilisateur, aujourdhui: string): { h: PlanHorizon; historique: RepasPlanifie[] }
export function assurerHorizon(etat: EtatUtilisateur, ref: Reference, aujourdhui: string, rng: () => number): Resultat
```
**Règles de `assurerHorizon`** (§4.4, C2, M-e) :
- Les dates vont de `aujourdhui` à `aujourdhui + horizonJours − 1`. Si toutes sont stockées, l'état est renvoyé inchangé.
- Sinon, `planifierHorizon` sur **toutes** ces dates :
  - `conserves` = repas des jours stockés de la fenêtre ;
  - `historique` = repas des jours stockés de `[aujourdhui − 14, aujourdhui[` ;
  - `preparations`, `ajustementsParDate` et `joursApprovisionnes` viennent de l'état.
- Puis `garderJoursInchanges`. Les nouveaux jours reçoivent `AJUSTEMENTS_VIDES` et `approvisionne: false`.
- Les préparations de l'état sont remplacées par celles du résultat. Les préparations dont la cuisson est antérieure à la fenêtre restent.
- Avertissements : ceux de `PlanHorizon.avertissements`.

- [ ] **Step 1 : tests en échec**
  - `test/donnees.ts` : charge `data/` en `Reference`, avec la même lecture que `acceptation.test.ts`. Fabrique `etatVide(profil = PROFIL_A, preferences = PREFS_A): EtatUtilisateur`.
  - `temps.test.ts` :
    - `2026-12-02T23:30:00Z` à Paris donne `2026-12-03` et `00:30` ;
    - `2026-07-01T22:30:00Z` donne `2026-07-02` et `00:30` ;
    - `2026-03-29T01:30:00Z` (passage à l'heure d'été) donne `03:30`.
  - `differences.test.ts` :
    - création : `profil` présent, `versionAttendue: 0` ;
    - un seul jour modifié donne un seul jour écrit ;
    - une préparation retirée apparaît dans `preparationsSupprimees` ;
    - les retours sont ajoutés ;
    - deux états égaux à l'ordre des clés près ne donnent aucune écriture.
  - `horizon.test.ts` (serveur) :
    - `assurer sur un état vide planifie 4 jours` : `verifierHorizon` vaut `[]` ;
    - `idempotent` : un second appel donne `differences` sans jour ni préparation ;
    - `nuit suivante` : `aujourdhui + 1` donne un seul nouveau jour ; les jours stockés restent les mêmes objets, avec leurs relâchements (M-e) ;
    - `restes entre les nuits` : sur 6 nuits successives, au moins 1 nouvelle préparation, et `verifierHorizon` vaut `[]` à chaque nuit ;
    - `figerRepasPasses` :
      - à `2026-12-07T11:00:00Z` (12 h à Paris), le petit-déjeuner du 7 passe à `mange`, le déjeuner (12 h 30) reste `prevu` ;
      - les jours antérieurs passent tous à `mange` ;
      - un repas `desactive` reste `desactive`.
- [ ] **Step 2 : lancer et voir échouer.**
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : lancer.** `npm test`, `npm run typecheck`
- [ ] **Step 5 : commit.** `feat(serveur): état stocké, temps local, écritures, horizon assuré`

---

### Task 10 : Serveur — actions sur le plan, réglages, retours, courses, résumé

**Files :**
- Create : `packages/serveur/src/cas-reglages.ts`, `cas-courses.ts`, `resume.ts`, `packages/serveur/test/actions.test.ts`, `reglages.test.ts`, `courses.test.ts`, `resume.test.ts`
- Modify : `packages/serveur/src/cas-plan.ts`, `index.ts`

**Interfaces :**
- Consumes : `remplacerDansHorizon`, `regenererJourDansHorizon`, `changerStatutRepas`, `reajusterJourDansHorizon`, `recalculerApresReglages`, `listeCourses`, `validerProfil`, `validerRepartition`, `validerCibleManuelle`, `metabolismeBase`.
- Produces :
```ts
// cas-plan.ts
export function autreChose(etat, ref, aujourdhui: string, date: string, creneau: Creneau, rng): Resultat
export function regenerer(etat, ref, aujourdhui: string, date: string, rng): Resultat
export function changerStatut(etat, ref, aujourdhui: string, date: string, creneau: Creneau,
  statut: 'mange' | 'mange_ailleurs' | 'desactive', kcal: number | null | undefined, rng): Resultat
// cas-reglages.ts
export interface Saisie { profil: Profil; preferences: Preferences; reglages: Reglages }
export function validerSaisie(s: unknown): string[]                    // [] = valide
export function appliquerReglages(etat: EtatUtilisateur | null, ref, aujourdhui: string, s: Saisie, rng): Resultat
export function enregistrerRetour(etat, ref, aujourdhui: string,
  r: { recetteId: string; type: Retour['type'] }, rng): Resultat
// cas-courses.ts
export function listeDeCourses(etat, ref, aujourdhui: string, du?: string, au?: string): { etat: EtatUtilisateur; liste: ListeCourses }
export function marquerCoursesFaites(etat, ref, aujourdhui: string): Resultat
// resume.ts
export function resumeDuJour(jour: JourStocke | undefined, ref: Reference): { titre: string; corps: string }
```

**Règles communes aux actions sur un jour :**
- `date < aujourdhui` → `ErreurMetier('jour_passe')`.
- Date absente des jours stockés → `jour_hors_horizon`.
- Créneau sans repas → `repas_absent`.
- Les opérations du cœur reçoivent les paramètres de `horizonEtHistorique` et les `OptionsEdition` tirées de l'état :
  - `ajustementsParDate` ;
  - `joursApprovisionnes` ;
  - `ingredientsAchetes` = `new Set(etat.ingredientsAchetes)`.

**`changerStatut`** (§4.4, critère 8) :
1. Mettre à jour les ajustements du jour :
   - `mange_ailleurs` → `mangeAilleurs[c] = kcal ?? null` ;
   - `desactive` → `c` ajouté à `desactives` ;
   - dans les deux cas, `c` est retiré de l'autre catégorie ;
   - `mange` → `c` est retiré des deux.
2. `changerStatutRepas`.
3. `reajusterJourDansHorizon` sur ce jour, avec les nouveaux ajustements.
4. Chaque repas encore `prevu` de ce jour dont les kcal sont hors ±10 % de sa nouvelle cible passe dans `remplacerDansHorizon`, dans l'ordre des créneaux.

**`validerSaisie`** renvoie un message par problème :
- les erreurs de `validerProfil` et `validerRepartition` ;
- `cibleManuelleKcal` sous `metabolismeBase` ;
- les préférences :
  - `regime` inconnu, matériel inconnu ;
  - `portionsParCuisson` hors 2–4, `conservationMaxJours` hors 1–3 ;
  - `varieteJours` < 1 ;
  - temps < 0 ;
  - `joursDejeunerEmporte` hors 0–6 ;
- les réglages :
  - `horizonJours` hors 1–7 ;
  - heures hors du format `HH:MM` ou hors 00:00–23:59 ;
  - fuseau refusé par `Intl.DateTimeFormat` ;
  - `notificationsActives` non booléen.

**`appliquerReglages` :**
- Saisie invalide → `ErreurMetier('reglages_invalides', messages)`.
- **Premier lancement** (`etat` nul) : état créé avec la saisie, des listes vides et `version 0`, puis `assurerHorizon`.
- **Sinon,** les changements sont détectés par comparaison :
  - `exclusions` si `regime`, `famillesExclues`, `ingredientsExclus`, `materiel`, `tempsMaxMin` ou `joursDejeunerEmporte` changent ;
  - `cibles` si un champ du profil autre que les budgets change ;
  - `budgets` si `budgets` change ;
  - `gouts` pour les autres préférences.

  Puis `recalculerApresReglages` sur `horizonEtHistorique`, puis `assurerHorizon`, pour le cas où l'horizon a grandi.

**`enregistrerRetour` :**
- Recette inconnue → `requete_invalide`.
- Le retour est ajouté avec `date = aujourdhui`.
- `exclusion` → `recalculerApresReglages(['exclusions'])`, avec un contexte reconstruit qui tient compte du nouveau retour.

**Courses** (§4.6, critère 9) :
- `listeDeCourses` :
  - plage par défaut : du premier jour stocké non approvisionné ≥ `aujourdhui` au dernier jour stocké ;
  - sans jour, `du = au = aujourdhui` ;
  - `du > au` → `requete_invalide` ;
  - `listeOuverte` devient `{ id: (id existant ou null), du, au }` ;
  - `liste` = `listeCourses(tous les repas stockés, preparations, recettes, ingrédients, prixUtilisateur, jours approvisionnés, du, au)`.
- `marquerCoursesFaites` :
  - sans `listeOuverte` → `liste_absente` ;
  - sinon, les jours `du..au` passent `approvisionne: true` ;
  - `ingredientsAchetes` ∪= ingrédients non « placard » de la liste ;
  - `listeOuverte` devient `null`, et `listeFaite` reçoit `{ id, du, au, ingredientsAchetes }` (Task 9).

**`resumeDuJour`** (notification, §4.7) :
- Titre : `Aujourd'hui : ≈ <kcal> kcal · ≈ <eur> €`. Ce sont les repas `prevu` et `mange` du jour, avec `Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })` pour les kcal et `{ minimumFractionDigits: 2, maximumFractionDigits: 2 }` pour les euros.
- Corps : une ligne par repas prévu, `Petit-déj · <nom>` / `Déjeuner · …` / `Collation · …` / `Dîner · …`, avec ` + <nom de l'accompagnement>` s'il y en a un.
- Jour absent : titre `Plan du jour indisponible`, corps `Ouvre l'appli pour le calculer.`

- [ ] **Step 1 : tests en échec** (vraies données, profil A, état assuré au `2026-12-07` avec `creerRng(11)`).
  - `actions.test.ts` :
    - `autre chose remplace le repas` : recette différente ; `verifierHorizon` vaut `[]` sur l'horizon reconstruit.
    - `critère 7 : autre chose en moins d'une seconde` : `performance.now()` autour de `autreChose`, < 1 000 ms. La journée reste à ±5 %, ou un relâchement est signalé.
    - `jour passé` (`2026-12-06`) → `jour_passe` ; `jour hors horizon` (`2026-12-20`) → `jour_hors_horizon`.
    - `repas mangé non modifiable` : avertissement `repas_non_modifiable:petit_dejeuner`, état inchangé.
    - `critère 8 : déjeuner mangé ailleurs à 900 kcal`, après figement à 14 h :
      - collation et dîner ≥ 70 % de leur cible normale ;
      - kcal de la journée (petit-déjeuner mangé + 900 + collation + dîner) à ±5 % de 2 760, ou bien `journee_depassee` / `journee_allegee` est signalé.
    - `critère 8 : petit-déjeuner sauté` (désactivé à 7 h) :
      - aucun repas > 45 % de la journée ;
      - |total − 2 760| ≤ 5 % ;
      - le déjeuner porte un accompagnement.
    - `régénérer` : les recettes cuisinées prévues du jour changent toutes, et `verifierHorizon` vaut `[]`.
  - `reglages.test.ts` :
    - `premier lancement planifie l'horizon`.
    - `saisie invalide`. Les 6 cas du Review Focus n° 5 donnent `reglages_invalides`, avec un message par problème (6 messages quand on cumule les 6), et l'état n'est pas modifié.
    - `budgets` : les jours non approvisionnés sont replanifiés, les approvisionnés sont inchangés.
    - `goûts seuls` : les jours sont inchangés.
    - `retour exclusion` : la recette disparaît des jours non approvisionnés à venir.
    - `retour like` : seul le retour est ajouté.
  - `courses.test.ts` :
    - `plage par défaut` ;
    - `critère 9`. Horizon de 7 jours du lundi `2026-12-07` au dimanche :
      - après `marquerCoursesFaites` sur lundi–jeudi, `listeDeCourses(jeudi, dimanche)` a les mêmes lignes que `listeDeCourses(vendredi, dimanche)` ;
      - `ingredientsAchetes` n'est pas vide ;
    - `courses faites sans liste` → `liste_absente`.
  - `resume.test.ts` : titre et corps exacts pour un jour construit à la main (3 repas, dont un avec accompagnement) ; cas du jour absent.
- [ ] **Step 2 : lancer et voir échouer.**
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : lancer.** `npm test`, `npm run typecheck`
- [ ] **Step 5 : commit.** `feat(serveur): actions sur le plan, réglages, retours, courses et résumé du jour`

---

### Task 11 : Serveur — notifications Web Push

**Files :**
- Create : `packages/serveur/src/push.ts`, `packages/serveur/test/push.test.ts`

**Interfaces :**
```ts
export interface ClesVapid { publique: string; privee: string }      // base64url : point non compressé (65 octets), scalaire (32 octets)
export interface AbonnementPush { endpoint: string; p256dh: string; auth: string }
export interface MessagePush { titre: string; corps: string; url: string }
export type IssuePush = 'envoyee' | 'expiree' | 'echec';
export async function genererClesVapid(): Promise<ClesVapid>
export async function envoyerNotification(a: AbonnementPush, m: MessagePush, cles: ClesVapid, sujet: string,
  fetchImpl: typeof fetch = fetch): Promise<IssuePush>
```
- Génération : `crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' })`, export JWK. `privee = d` ; `publique = base64url(0x04 ‖ x ‖ y)`.
- Envoi :
  - `buildPushPayload({ data: JSON.stringify(m), options: { ttl: 3600, urgency: 'normal' } }, { endpoint, expirationTime: null, keys: { p256dh, auth } }, { subject: sujet, publicKey: publique, privateKey: privee })` ;
  - puis `fetchImpl(endpoint, payload)`.
  - Réponses 2xx → `envoyee` ; 404 ou 410 → `expiree` ; autre statut ou exception → `echec`.

- [ ] **Step 1 : tests en échec** (`push.test.ts`). Un abonnement de test est généré dans le test : paire ECDH P-256 dont la clé publique brute est encodée en base64url, et 16 octets aléatoires pour `auth`.
  - `clés VAPID` : `publique` décode en 65 octets commençant par `0x04`, `privee` en 32 octets.
  - `envoi`. Un faux `fetch` reçoit l'appel :
    - URL = `endpoint`, méthode `POST` ;
    - en-tête `Authorization` qui commence par `vapid t=` et contient `k=<publique>` ;
    - `Content-Encoding: aes128gcm`, `TTL: 3600` ;
    - corps non vide.
  - `statuts` : 201 → `envoyee`, 410 → `expiree`, 404 → `expiree`, 500 → `echec`, `fetch` qui lève une exception → `echec`.
- [ ] **Step 2 : lancer et voir échouer.**
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : lancer.** `npm test`, `npm run typecheck`
- [ ] **Step 5 : commit.** `feat(serveur): clés VAPID et envoi Web Push`

---

### Task 12 : Serveur — dépôt, gestionnaire HTTP, fonction Deno, bundle

**Files :**
- Create :
  - `packages/serveur/src/depot.ts`, `packages/serveur/src/http.ts` ;
  - `supabase/functions/cuisine/index.ts`, `scripts/construire-fonctions.ts` ;
  - `packages/serveur/test/depot.test.ts`, `http.test.ts`, `bundle.test.ts`.
- Modify :
  - `packages/serveur/test/pglite.ts` (`depotPglite`) ;
  - `packages/serveur/src/index.ts` ;
  - `package.json` racine (`"fonctions:construire": "tsx scripts/construire-fonctions.ts"` et dépendance de développement `esbuild: "0.28.2"`) ;
  - `tsconfig.scripts.json` (`include` + `supabase/functions`).

**Interfaces :**
```ts
// depot.ts
export interface Depot {
  chargerReference(): Promise<Reference>;
  chargerEtat(du: string, au: string, utilisateur?: string): Promise<EtatUtilisateur | null>;
  enregistrer(e: Ecritures, utilisateur?: string): Promise<{ version: number; listeId: string | null }>;
  verifierJetonTaches(jeton: string): Promise<boolean>;
  utilisateurs(): Promise<string[]>;
  notificationsDues(maintenant: Date): Promise<{ utilisateur: string; date: string }[]>;
  marquerNotifie(utilisateur: string, date: string): Promise<void>;
  abonnements(utilisateur: string): Promise<AbonnementPush[]>;
  supprimerAbonnement(utilisateur: string, endpoint: string): Promise<void>;
  clesVapid(): Promise<ClesVapid | null>;
  enregistrerClesVapid(c: ClesVapid): Promise<boolean>;
}
export class ErreurAuth extends Error {}      // 401, ou 'non_authentifie' / 'acces_refuse'
export class ErreurConflit extends Error {}   // 'conflit'
export class ErreurDepot extends Error {}     // le reste
export function depotPostgrest(o: { url: string; apikey: string; jwt?: string; fetchImpl?: typeof fetch }): Depot
// POST {url}/rest/v1/rpc/<fonction>, en-têtes apikey, Content-Type, Authorization: Bearer <jwt> seulement si jwt ; arguments nommés p_*
// http.ts
export interface Dependances {
  maintenant(): Date; graine(): number;
  depotUtilisateur(jwt: string): Depot; depotService(): Depot;
  sujetVapid: string;                         // SUPABASE_URL
  envoyer?: typeof envoyerNotification;       // injectable pour les tests
  genererCles?: typeof genererClesVapid;
}
export function creerGestionnaire(d: Dependances): (req: Request) => Promise<Response>
```

**Gestionnaire :**
- `OPTIONS` → 204 avec les en-têtes CORS :
  - `Access-Control-Allow-Origin: *` ;
  - `Access-Control-Allow-Headers: authorization, x-client-info, apikey, content-type` ;
  - `Access-Control-Allow-Methods: POST, OPTIONS`.

  Ces en-têtes accompagnent toutes les réponses.
- Méthode autre que `POST` → 405. Corps non JSON ou action inconnue → 400 `{ erreur: 'requete_invalide' }`.
- **Avec l'en-tête `x-jeton-taches` :** `depotService().verifierJetonTaches`, puis 401 si le jeton est faux. Actions acceptées : `nuit` et `matin`, chaque utilisateur étant traité à part, sans qu'une erreur arrête les autres.
  - `nuit` : figer, puis `assurerHorizon` pour la date locale si l'heure locale est < 12 h, pour le lendemain sinon. Ensuite, s'assurer que les clés VAPID existent (`clesVapid`, sinon `genererCles` + `enregistrerClesVapid`).
  - `matin` : pour chaque `notificationsDues(maintenant)` :
    - figer, `assurerHorizon(aujourdhui)` puis enregistrer ;
    - `resumeDuJour` ;
    - envoi à chaque abonnement, avec `url = '/?jour=<date>'` ;
    - suppression des abonnements `expiree` ;
    - `marquerNotifie`.
  - Réponse : 200 `{ traites, erreurs }`.
- **Sinon, chemin utilisateur :**
  - sans `Authorization: Bearer …` → 401 `non_authentifie` ;
  - `depotUtilisateur(jwt)`, puis la date du jour = `dateLocale(maintenant, fuseau)`. Le fuseau par défaut sert à charger la fenêtre, celui de l'état sert à figer.
  - Actions :
    - `assurer` ;
    - `autre_chose {date, creneau}`, `regenerer {date}` ;
    - `statut {date, creneau, statut, kcal?}` ;
    - `reglages {profil, preferences, reglages}` ;
    - `retour {recetteId, type}` ;
    - `courses {du?, au?}` → `{ listeId, liste }` ;
    - `courses_faites`.
  - Sauf pour `courses`, la réponse est 200 `{ jours, avertissements, achatsEnPlus }`, où `jours` = les jours stockés à partir d'aujourd'hui.
- **Déroulé d'une action :** charger, figer, cas d'usage, `differences`, `enregistrer`. En cas d'`ErreurConflit`, tout est rejoué (au plus 2 essais), puis 409 `conflit`.
- **Correspondance des erreurs :**
  - `ErreurMetier` → 409 (`profil_absent`, `jour_passe`, `jour_hors_horizon`, `repas_absent`, `liste_absente`) ou 400 (`reglages_invalides`, `requete_invalide`), avec `{ erreur: code, details }` ;
  - `ErreurAuth` → 401 ;
  - toute autre erreur → 500 `{ erreur: 'interne' }`, sans pile ni message.
- **Validation des entrées :** dates `YYYY-MM-DD` valides, créneau connu, statut parmi les 3 permis, `kcal` nombre ≥ 0 ou null, type de retour connu. Sinon → 400.

**Entrée Deno (`supabase/functions/cuisine/index.ts`) :**
- Déclare le minimum de `Deno` qu'elle utilise (`serve`, `env.get`) pour que `tsc` passe sans les types Deno.
- Lit `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS` et `SUPABASE_SECRET_KEYS` (JSON, entrée `default`). Si l'une manque, chaque requête reçoit 500 `{ erreur: 'configuration_incomplete', manquantes: [noms] }`, sans aucune valeur.
- Met la référence en cache 10 minutes dans le module.
- Appelle `Deno.serve(creerGestionnaire(…))`.

**`construire-fonctions.ts` :** esbuild produit `supabase/.build/cuisine/index.ts` :
- options `bundle`, `format: 'esm'`, `platform: 'neutral'`, `target: 'es2022'`, `minify` ;
- tout est inclus, sans `external` ;
- bannière `// @ts-nocheck` puis `// Généré par scripts/construire-fonctions.ts — ne pas modifier.` ;
- le script accepte `--sortie <dossier>`.

- [ ] **Step 1 : tests en échec**
  - `depot.test.ts`, avec un faux `fetch` :
    - forme des requêtes `charger_etat` (utilisateur : `Authorization` présent ; service : absent, `apikey` = clé secrète, `p_utilisateur` transmis) ;
    - 401 → `ErreurAuth` ; `{ message: 'conflit' }` → `ErreurConflit` ; `{ message: 'acces_refuse' }` → `ErreurAuth` ; 500 → `ErreurDepot`.
  - `pglite.ts` › `depotPglite(db, { role, sub })` implémente `Depot` en appelant les mêmes fonctions SQL, dans `enTantQue`. Il est réservé aux tests.
  - `http.test.ts`. Base `{ donnees: true }`, utilisateur A, `maintenant` = `2026-12-07T08:00:00Z`, graine fixe ; `depotUtilisateur` = `depotPglite(authenticated, A)`, `depotService` = `depotPglite(service_role)`.
    - `OPTIONS` → 204 et CORS ; `GET` → 405 ; JSON invalide → 400 ; action inconnue → 400 ; sans jeton → 401.
    - `assurer avant réglages` → 409 `profil_absent`.
    - `reglages` (profil A) → 200 et 4 jours ; puis `assurer` → les mêmes jours.
    - `autre_chose` sur le dîner du jour → 200, recette changée ; l'état relu par SQL donne `verifierHorizon` = `[]`.
    - `autre_chose` sur `2026-12-06` → 409 `jour_passe` ; `statut` avec `kcal: -5` → 400.
    - `reglages` invalides → 400 avec `details` ; la version en base est inchangée.
    - `courses` puis `courses_faites` → les jours de la plage sont `approvisionne` en base.
    - `conflit rejoué` : un dépôt enveloppe incrémente la version en base une fois entre le chargement et l'enregistrement. L'action réussit au second essai.
    - `conflit persistant` : à chaque fois → 409 `conflit`.
    - `tâches`. Le jeton est lu dans `vault.secrets` en `postgres`.
      - Mauvais jeton → 401.
      - `nuit` → le plan de A est créé, et les clés VAPID existent.
      - `matin` à `06:35Z`, avec 2 abonnements dont un répond 410 (via `envoyer` injecté) : 2 envois ; l'abonnement expiré est supprimé ; un second `matin` n'envoie rien.
    - `erreur interne` : le dépôt lève `new Error('secret')` → 500 `{ erreur: 'interne' }`, sans le mot `secret` dans le corps.
  - `bundle.test.ts` :
    - construit dans un dossier temporaire (`--sortie`) ;
    - définit `globalThis.Deno = { serve(h) { … }, env: { get } }` et un faux `fetch`, puis importe le bundle ;
    - `OPTIONS` → 204 ;
    - `POST {action:'assurer'}` avec un jeton, et un `fetch` qui répond 401 à `rpc/charger_etat` → 401 ;
    - sans `SUPABASE_SECRET_KEYS` → 500 `configuration_incomplete`, avec `manquantes` = `['SUPABASE_SECRET_KEYS']`.
- [ ] **Step 2 : lancer et voir échouer.**
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : lancer.** `npm test`, `npm run typecheck`, `npm run fonctions:construire` (le fichier est produit).
- [ ] **Step 5 : commit.** `feat(serveur): fonction cuisine — dépôt PostgREST, routes, tâches, bundle Deno`

---

### Task 13 : Déploiement et vérification (contrôleur, connecteur Supabase)

Cette tâche agit sur le projet distant `zqkiwacqihwqjsobofij`. Le contrôleur l'exécute lui-même, puis la fait relire.

**Files :**
- Create : `supabase/README.md`. Il décrit :
  - l'ordre des migrations ;
  - le secret `url_fonction_cuisine` ;
  - la construction et le déploiement de la fonction ;
  - la procédure de vérification ;
  - la règle « jamais de secret dans le dépôt ».

- [ ] **Step 1 : préflight.** `npm test`, `npm run typecheck`, `npm run donnees:valider`, `npm run donnees:seed -- --verifier`, `npm run fonctions:construire`. Tous au vert.
- [ ] **Step 2 : migrations.** `apply_migration` sur chaque fichier de `supabase/migrations/`, dans l'ordre. Le nom est la partie après l'horodatage. Puis `list_tables` : les 11 tables de `public`, avec RLS activée.
- [ ] **Step 3 : URL de la fonction.** `execute_sql` crée le secret Vault `url_fonction_cuisine` = `https://zqkiwacqihwqjsobofij.supabase.co/functions/v1/cuisine`, s'il n'existe pas.
- [ ] **Step 4 : déploiement.** `deploy_edge_function` avec :
  - `name: 'cuisine'`, `entrypoint_path: 'index.ts'` ;
  - `verify_jwt: false` : la fonction authentifie elle-même, par jeton de tâche ou par RLS via PostgREST ;
  - un seul fichier, le bundle.
- [ ] **Step 5 : vérification de bout en bout, par la base** (le conteneur n'atteint pas l'hôte du projet).
  - Créer, par `execute_sql`, un utilisateur de test dans `auth.users` et son `profil`, avec le profil A, les préférences A et `REGLAGES_DEFAUT`.
  - `select prive.appeler_fonction('nuit')`, puis lire `net._http_response` : statut 200.
  - Vérifier : au moins 4 lignes `plan_jour` pour l'utilisateur de test, et les secrets `vapid_publique` et `vapid_privee` présents dans Vault.
  - Un `net.http_post` sans jeton ni `Authorization` → 401.
- [ ] **Step 6 : conseillers.** `get_advisors` (sécurité, puis performance).
  - Toute alerte de niveau ERROR est corrigée par une nouvelle migration, testée d'abord dans PGlite.
  - Les WARN sont listés dans le rapport avec leur justification (par exemple les fonctions `security definer` volontaires).
- [ ] **Step 7 : nettoyage.**
  - Supprimer l'utilisateur de test : la cascade laisse 0 ligne dans toutes les tables d'utilisateur, et `auth.users` est vide.
  - `cron.job` liste les 3 tâches.
- [ ] **Step 8 : commit.** `docs(supabase): procédure de déploiement et de vérification`. Pousser la branche.
