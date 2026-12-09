# Plan 4 — V1 complète de l'appli : plan de travail

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter à l'appli la bibliothèque de recettes, les réglages complets, la correction des prix, l'export et la suppression des données, la page À propos, et passer au budget et aux courses à la semaine.

**Architecture:** Cœur pur TS (`packages/core`) pour les règles (retour `retrait_exclusion`, variété, budgets déduits, panier de la semaine, contrôle de la semaine) ; serveur (`packages/serveur`) pour la validation, la fenêtre de courses de 7 jours et l'horizon ; appli React (`packages/appli`) pour les écrans. Une migration élargit la contrainte `retour.type`.

**Tech Stack:** TypeScript, React 18.3.1, Vite 8.3.8, supabase-js 2.119.1, idb-keyval 6.3.0, Vitest + Testing Library (jsdom), Playwright préinstallé pour l'e2e.

**Spec:** `docs/superpowers/specs/2026-12-09-appli-v1-complete-design.md` (lire §2, §5 et §7 avant toute tâche).

## Global Constraints

- Français partout (textes, noms de code, commits) ; chiffres précédés de « ≈ ».
- Charte Potager et composants de `packages/appli/DESIGN.md` ; thème clair imposé ; cibles ≥ 44 px ; champs ≥ 16 px ; lisible à 320 px et à 200 %.
- Aucune nouvelle dépendance npm.
- Aucun secret ; seule la clé publiable déjà présente dans `packages/appli/src/config.ts`.
- Une migration déjà appliquée n'est jamais modifiée.
- Nouveau CSS : dans un fichier propre à la fonctionnalité (`packages/appli/src/styles/<fonction>.css`) importé par son composant, pas en fin de `styles.css` (évite les conflits de fusion).
- Commandes de vérification à la racine : `npm test`, `npm run typecheck`, `npm run build -w @cuisine/appli`. Tout doit passer à la fin de chaque tâche.
- Commits : message en français, terminé par les deux lignes d'attribution données par l'orchestrateur.

## Review Focus

1. Exclure puis « Ne plus exclure » puis exclure à nouveau la même recette : l'état replié de `retour` suit le dernier retour (test dans T1 côté cœur et T4 côté appli).
2. Budget de la semaine très bas (10 €) : le plan se fait quand même (relâchements), l'avertissement `budget_semaine_depasse` arrive, rien ne boucle (test dans T2).
3. Liste de courses ouverte la veille du jour des courses : les 7 jours de la fenêtre sont planifiés (test dans T3).
4. Saisie de prix « 2,5 », « 0 », « abc », « 1000 » : seul 2,5 est accepté, virgule française comprise (test dans T6).
5. Suppression des données hors connexion ou en échec : rien n'est effacé localement, message clair (test dans T5).

---

## Vagues

- **Vague 1 (parallèle) :** T1, T2, T4, T5.
- **Vague 2 (parallèle) :** T3 (après T2), T6 (après T4), T7 (après T1 et T5).
- **Puis :** T8 déploiement et vérifications (orchestrateur).

---

### Task 1: Retour `retrait_exclusion`, contrôles de réglages, collation

**Files:**
- Modify: `packages/core/src/types.ts` (union `Retour['type']`), `packages/core/src/gout.ts`, `packages/core/src/repartition.ts:48-49`
- Modify: `packages/serveur/src/cas-reglages.ts` (TYPES_RETOUR, validerPreferences, validerSaisie), `packages/serveur/src/http.ts:58`
- Create: `supabase/migrations/20261209100000_retour_retrait_exclusion.sql`
- Test: `packages/core/test/gout.test.ts`, `packages/core/test/repartition.test.ts`, `packages/serveur/test/reglages.test.ts`, `packages/serveur/test/http.test.ts`, `packages/serveur/test/schema.test.ts`

**Interfaces:**
- Produces: `Retour['type']` = `'like' | 'dislike' | 'autre_chose' | 'favori' | 'retrait_favori' | 'exclusion' | 'retrait_exclusion'` ; action `retour` acceptant `retrait_exclusion`.

- [ ] **Step 1: Tests qui échouent**
  - `gout.test.ts` : `retrait_exclusion retire la recette des exclues` — retours `[exclusion r1 (j1), retrait_exclusion r1 (j2)]` → `exclues` = `[]` ; `[exclusion, retrait_exclusion, exclusion]` → `['r1']` ; `retrait_exclusion` seul → `[]`.
  - `repartition.test.ts` : `le plafond de la collation ne passe jamais sous son plancher` — cible jour 1 000 kcal, répartition collation 10 % (base 100 kcal < 120/1,5) : la valeur de la collation est ≥ son plancher.
  - serveur : `retour retrait_exclusion accepté` (http et cas-reglages) ; `validerSaisie` refuse `deficitPct` 4 et 21 (accepte absent et 15), `varieteJoursFavori` 0 et 1,5, `restes.actif` `'oui'` ; un message par problème.
- [ ] **Step 2:** `npm test -w @cuisine/core -w @cuisine/serveur` → ces tests échouent.
- [ ] **Step 3: Code**
  - `gout.ts` : `case 'retrait_exclusion': g.exclues = g.exclues.filter((x) => x !== id);`.
  - `repartition.ts` : pour la collation, `max = Math.max(max, min)`.
  - `cas-reglages.ts` / `http.ts` : ajouter `'retrait_exclusion'` aux deux `TYPES_RETOUR` ; dans `validerSaisie` : `deficitPct` présent ⇒ nombre de 5 à 20 (`'deficitPct doit être entre 5 et 20'`) ; `varieteJoursFavori` entier ≥ 1 (`'varieteJoursFavori doit être au moins 1'`) ; `restes.actif` booléen (`'restes.actif doit être un booléen'`). Un `retrait_exclusion` ne recalcule aucun jour (seule `exclusion` le fait, `cas-reglages.ts:153`).
  - Migration : vérifier d'abord le nom réel de la contrainte dans `supabase/migrations/20261202100100_schema.sql` (contrainte en ligne ⇒ `retour_type_check`) ; puis `alter table public.retour drop constraint retour_type_check, add constraint retour_type_check check (type in ('like','dislike','autre_chose','favori','retrait_favori','exclusion','retrait_exclusion'));`.
  - `packages/serveur/test/schema.test.ts` (PGlite, applique toutes les migrations) : ajouter `retour accepte retrait_exclusion` et `retour refuse un type inconnu`.
- [ ] **Step 4:** `npm test && npm run typecheck` → tout passe.
- [ ] **Step 5: Commit** `feat: retour retrait_exclusion, contrôles de réglages, plafond de collation`

---

### Task 2: Cœur — budget de la semaine, variété, panier, contrôle de la semaine

**Files:**
- Create: `packages/core/src/semaine.ts` (exporté par `index.ts`)
- Modify: `packages/core/src/types.ts` (`Profil.budgetSemaineEur?: number`), `packages/core/src/variete.ts` (règle 1), `packages/core/src/horizon.ts` (`EntreeHorizon.semaine`), `packages/core/src/edition.ts` (`OptionsEdition.semaine`, `replanifier`)
- Test: `packages/core/test/semaine.test.ts`, `packages/core/test/variete.test.ts`, tests existants de `horizon` / `edition` à adapter

**Interfaces:**
- Produces (dans `semaine.ts`) :
  - `export const FACTEUR_PORTIONS = 0.75; export const BONUS_PANIER = 4; export const ESSAIS_SEMAINE = 3; export const SEUIL_SEMAINE = 0.05;`
  - `export interface FenetreCourses { du: string; au: string }` (7 jours inclus).
  - `export function budgetsRepas(profil: Profil): Record<Creneau, number>` — si `budgetSemaineEur` absent : `profil.budgets` ; sinon, avec `budgetJour = budgetSemaineEur / 7 × FACTEUR_PORTIONS`, chaque créneau vaut `Math.round(budgetJour × repartition[c]) / 100` (part en %, somme 100 garantie par la validation ; part 0 ⇒ 0).
  - `export function avecBudgetsDeduits(profil: Profil): Profil` — `{ ...profil, budgets: budgetsRepas(profil) }`.
  - `export function bonusPanier(ctx: ContextePlan, panier: readonly RepasPlanifie[]): (r: Recette) => number` — `BONUS_PANIER × (coût au prorata, facteur 1, des lignes hors placard de r dont l'ingrédient figure dans les repas cuisinés ou accompagnements de panier) ÷ (coût hors placard de r)` ; 0 si ce coût est 0.
  - `export function totalSemaine(ctx: ContextePlan, h: PlanHorizon, f: FenetreCourses): number` — `listeCourses(...)`.totalEur sur la fenêtre (jours approvisionnés exclus, comme le serveur).
  - `export function planifierSemaine(ctx: ContextePlan, e: EntreeHorizon & { semaine: FenetreCourses }): PlanHorizon` — voir Step 3.
- Produces (horizon/édition) : `EntreeHorizon.semaine?: FenetreCourses` ; `OptionsEdition.semaine?: FenetreCourses`.
- Consumes : `listeCourses`, `planifierHorizon`, `evaluerRecette`/`grammes`, `prixEffectif`.

- [ ] **Step 1: Tests qui échouent** (`semaine.test.ts`, fixtures de `packages/core/test/`)
  - `budgetsRepas sans budget de la semaine rend les budgets enregistrés`.
  - `budgetsRepas : 70 €/semaine, répartition 25/35/10/30 → 1,88 / 2,63 / 0,75 / 2,25` (10 € × 0,75 = 7,50 € par jour) ; répartition 0/40/20/40 → petit-déjeuner 0.
  - `bonusPanier vaut 0 pour un panier vide et BONUS_PANIER quand tous les ingrédients hors placard y sont`.
  - `planifierHorizon avec semaine : un candidat qui réutilise le panier passe devant à score égal par ailleurs` (fixture à deux recettes jumelles).
  - `planifierSemaine replanifie avec des budgets réduits quand le total dépasse le budget de plus de 5 %, au plus 3 essais, et garde le moins cher` (compter les appels via un budget artificiellement bas ; vérifier que le total final ≤ total du premier essai).
  - `planifierSemaine avec un budget de 10 € rend un plan complet et l'avertissement budget_semaine_depasse:<total arrondi au centime>`.
  - `planifierSemaine ne fait qu'un passage quand une date de la fenêtre est déjà stockée ou approvisionnée` (pas de boucle sur un horizon partiel).
  - `variete.test.ts` : `petit-déjeuner refusé à J+1 et J+2, accepté à J+3` (`VARIETE_PETITS_JOURS = 3`, sans dépasser `varieteJours`) ; `déjeuner et dîner gardent la règle des N jours`.
  - `horizon.test.ts` : `un reste ne se place jamais le lendemain de la cuisson` (cuisson le 10 : portions possibles le 12 et le 13, jamais le 11 ; `ECART_MIN_RESTE_JOURS = 2`) ; `conservation d'un jour : aucun reste` ; `deplacerReste` et `verifierHorizon` n'acceptent pas de reste à J+1.
  - `planificateur.test.ts` : `variété relâchée : jamais la même recette que la veille ou le lendemain fixé` (sinon créneau vide `aucune_recette`) ; `un créneau impossible (budget 0 €) est signalé, sa part va aux autres repas et ne relâche pas la variété des autres créneaux`.
- [ ] **Step 2:** `npm test -w @cuisine/core` → échecs attendus.
- [ ] **Step 3: Code**
  - `variete.ts` : seuil de la règle 1 au petit-déjeuner et à la collation = `min(VARIETE_PETITS_JOURS, seuil normal)` (mettre à jour la JSDoc et le §5.5 cité).
  - `horizon.ts` : restes au plus tôt à `cuisson + ECART_MIN_RESTE_JOURS` dans `planifierRestes`, `prolonger`, `deplacerReste` et `verifierHorizon` (edition.ts).
  - `planificateur.ts` : dans `compatible`, si `!niv.variete`, refuser encore une recette cuisinée identique à un repas de la veille ou du lendemain (historique, imposés, `lendemain`, `futurs`) ; dans `planifierJour`, retirer de `ordre` tout créneau sans candidat valide au dernier niveau pris seul, recalculer les cibles avec ce créneau désactivé, et le signaler `aucune_recette:<créneau>`.
  - `horizon.ts` : si `e.semaine` est fourni, chaque `planifierJour` d'une date de la fenêtre non approvisionnée reçoit `bonus: bonusPanier(ctx, panier)` où `panier` = repas de la fenêtre déjà connus (conserves + jours déjà planifiés de la boucle) hors date courante.
  - `edition.ts` / `replanifier` : jour approvisionné ⇒ `bonusAchetes` inchangé ; sinon, si `options.semaine` couvre la date ⇒ `bonusPanier` sur les autres repas de la fenêtre.
  - `planifierSemaine` : passage 1 = `planifierHorizon(ctx, e)`. Si `ctx.profil.budgetSemaineEur` est défini ET que les 7 dates de `e.semaine` sont dans `e.dates`, ni approvisionnées ni présentes dans `e.conserves` : tant que `total > budget × (1 + SEUIL_SEMAINE)` et essais < `ESSAIS_SEMAINE`, refaire `planifierHorizon` avec `profil.budgets` multipliés par `budget ÷ total` (cumulé) et un `rng` recréé à l'identique (même graine : l'appelant passe une fabrique — ajouter `ContextePlan.fabriqueRng?: () => () => number`, sinon réutiliser `ctx.rng`). Garder le plan au plus petit total. Si le total retenu dépasse encore `budget × (1 + SEUIL_SEMAINE)`, ajouter `budget_semaine_depasse:<total.toFixed(2)>` aux `avertissements` du `PlanHorizon`.
- [ ] **Step 4:** `npm test -w @cuisine/core && npm run typecheck` → tout passe (adapter les tests existants qui supposaient la variété au petit-déjeuner, en le justifiant dans le message de commit).
- [ ] **Step 5: Commit** `feat(cœur): budget de la semaine, panier de la semaine, variété des repas principaux`

---

### Task 3: Serveur — fenêtre de 7 jours, budgets déduits, validation (après T2)

**Files:**
- Modify: `packages/serveur/src/cas-plan.ts` (`contexte`, `assurerHorizon`, `optionsEdition`), `packages/serveur/src/cas-courses.ts`, `packages/serveur/src/cas-reglages.ts` (`validerSaisie`), `packages/serveur/src/http.ts` (réponse de `courses`)
- Test: tests serveur correspondants dans `packages/serveur/test/`

**Interfaces:**
- Consumes (T2) : `avecBudgetsDeduits`, `planifierSemaine`, `FenetreCourses`, `OptionsEdition.semaine`.
- Produces :
  - `export function fenetreCourses(etat: EtatUtilisateur, aujourdhui: string): FenetreCourses` (dans `cas-courses.ts`) — `du` = premier jour ≥ aujourd'hui non approvisionné (aujourd'hui si aucun jour stocké), `au` = `du + 6`.
  - Réponse de l'action `courses` : `{ listeId, liste, budgetSemaineEur: number | null }`.

- [ ] **Step 1: Tests qui échouent**
  - `contexte déduit les budgets des repas du budget de la semaine` (profil avec `budgetSemaineEur: 70`).
  - `assurer planifie jusqu'à la fin de la fenêtre de courses` : horizonJours 4, aucun jour approvisionné → 7 jours stockés ; jours J..J+6 approvisionnés → J..J+13 stockés.
  - `assurer après courses faites planifie la semaine suivante d'un bloc` (les 7 dates nouvelles passent par `planifierSemaine` : vérifier via un budget bas que l'avertissement `budget_semaine_depasse` remonte).
  - `courses sans dates couvre du premier jour non approvisionné à +6 jours` et la réponse porte `budgetSemaineEur` (null si absent).
  - `courses la veille du jour des courses` : jours J..J+6 approvisionnés, aujourd'hui = J+6 → fenêtre J+7..J+13 entièrement planifiée après `assurer`.
  - `validerSaisie` : `budgetSemaineEur` absent accepté ; 9,99 et 1 000,01 refusés (`'budgetSemaineEur doit être entre 10 et 1000'`).
  - `changer budgetSemaineEur replanifie les jours non approvisionnés` (changement classé `cibles`, déjà le cas : le test le fige).
- [ ] **Step 2:** `npm test -w @cuisine/serveur` → échecs.
- [ ] **Step 3: Code** — `contexte()` passe `profil: avecBudgetsDeduits(etat.profil)` ; `assurerHorizon` prend `dates` = aujourd'hui .. max(aujourd'hui + horizonJours − 1, fenetre.au) et appelle `planifierSemaine(ctx, { ..., semaine: fenetre })` ; `optionsEdition` ajoute `semaine: fenetreCourses(etat, aujourdhui)` (ajouter le paramètre `aujourdhui`) ; `listeDeCourses` prend la fenêtre par défaut ; `http.ts` renvoie `budgetSemaineEur: etat.profil.budgetSemaineEur ?? null`.
- [ ] **Step 4:** `npm test && npm run typecheck && npm run fonctions:construire` → tout passe.
- [ ] **Step 5: Commit** `feat(serveur): courses à la semaine et budget de la semaine`

---

### Task 4: Appli — onglet Recettes

**Files:**
- Create: `packages/appli/src/bibliotheque.ts`, `packages/appli/src/etatRecettes.ts`, `packages/appli/src/ecrans/Recettes.tsx`, `packages/appli/src/styles/recettes.css`
- Modify: `packages/appli/src/composants/Navigation.tsx`, `packages/appli/src/composants/Icones.tsx`, `packages/appli/src/App.tsx`, `packages/appli/src/ecrans/FicheRecette.tsx`, `packages/appli/src/api.ts` (type de retour élargi par T1 : `Retour['type']` du cœur suffit)
- Test: `packages/appli/test/bibliotheque.test.ts`, `packages/appli/test/etatRecettes.test.ts`, `packages/appli/test/recettes.test.tsx`, `packages/appli/test/app.test.tsx` (onglet)

**Interfaces:**
- `bibliotheque.ts` :
  - `export interface FiltresRecettes { texte: string; creneau: Creneau | null; tempsMax: number | null; etiquette: string | null; vue: 'toutes' | 'favoris' | 'exclues' }`
  - `export const normaliser = (s: string): string` — minuscules, sans accents (`normalize('NFD')` puis retrait des diacritiques).
  - `export function filtrerRecettes(recettes: readonly Recette[], f: FiltresRecettes, etat: EtatRecettes): Recette[]` — vue `toutes` masque les exclues ; tri par nom (`localeCompare 'fr'`).
  - `export function etiquettesDe(recettes: readonly Recette[]): string[]` — triées, sans doublon.
  - `export function repasDeBibliotheque(r: Recette, ings: ReadonlyMap<string, Ingredient>, date: string): RepasPlanifie` — facteur 1, `creneau = r.creneaux[0]`, `origine 'cuisine'`, `statut 'prevu'`, nutriments/coût par `evaluerRecette`, satiété par `scoreSatiete`.
- `etatRecettes.ts` :
  - `export interface EtatRecettes { favoris: ReadonlySet<string>; exclues: ReadonlySet<string> }`
  - `export function replier(lignes: readonly { recette_id: string; type: string }[]): EtatRecettes` — lignes déjà triées par `cree_le`, `id`.
  - `export async function chargerEtatRecettes(): Promise<EtatRecettes>` — `supabase.from('retour').select('recette_id,type').in('type', ['favori','retrait_favori','exclusion','retrait_exclusion']).order('cree_le').order('id')` ; cache idb-keyval clé `cuisine-etat-recettes` ; hors ligne ou erreur ⇒ cache, sinon état vide.
  - `export async function envoyerRetourRecette(recetteId: string, type: 'favori' | 'retrait_favori' | 'exclusion' | 'retrait_exclusion'): Promise<ReponsePlan>` — `appelerCuisine({ action: 'retour', ... })`, puis met le cache à jour.
- `Navigation.tsx` : `Onglet = 'aujourdhui' | 'recettes' | 'courses' | 'reglages'`, dans cet ordre.
- `FicheRecette` : nouvelle prop facultative `actionsBibliotheque?: ReactNode` rendue à la place des pouces ; sans `lot`/statut quand elle vient de la bibliothèque.
- `Recettes` : `export function Recettes({ surPlan }: { surPlan: (r: ReponsePlan) => void })`.

- [ ] **Step 1: Tests qui échouent**
  - `normaliser('Crème brûlée') === 'creme brulee'` ; `filtrerRecettes` : recherche « creme » trouve « Crème… » ; filtre créneau, temps max (préparation + cuisson ≤ max), étiquette ; vue `toutes` sans exclues ; vue `exclues` seulement les exclues ; vue `favoris`.
  - `replier` : `[favori a, retrait_favori a]` → favoris vide ; `[exclusion b, retrait_exclusion b, exclusion b]` → exclues `{b}` ; type inconnu ignoré.
  - `chargerEtatRecettes` hors ligne rend le cache ; sans cache rend l'état vide.
  - `recettes.test.tsx` : la liste s'affiche depuis la référence en cache ; toucher une recette ouvre la fiche à facteur 1 avec « Ajouter aux favoris » ; « Exclure » demande confirmation puis appelle `retour` `exclusion` et la recette quitte la vue `toutes` ; dans « Exclues », « Ne plus exclure » appelle `retrait_exclusion` et affiche « Elle pourra revenir dans tes prochains repas. » ; hors ligne, les boutons sont désactivés avec « Il faut du réseau pour ça. ».
  - `app.test.tsx` : quatre onglets dans l'ordre Aujourd'hui, Recettes, Courses, Réglages.
- [ ] **Step 2:** `npm test -w @cuisine/appli` → échecs.
- [ ] **Step 3: Code** — écran : champ de recherche (`type="search"`, 16 px), pastilles de filtres (`composants/Pastilles.tsx`), liste de cartes (nom, temps, ≈ kcal, ≈ €), fiche via `FicheRecette` + `repasDeBibliotheque`. Exclure : `FeuilleActions` de confirmation « Exclure cette recette ? Elle ne sera plus proposée. Tu pourras revenir en arrière dans « Exclues ». ». Après une action réussie, `surPlan(reponse)` (une exclusion recalcule les jours à venir).
- [ ] **Step 4:** `npm test && npm run typecheck && npm run build -w @cuisine/appli` → tout passe.
- [ ] **Step 5: Commit** `feat(appli): onglet Recettes (recherche, filtres, favoris, exclusions)`

---

### Task 5: Appli — Mes données et À propos

**Files:**
- Create: `packages/appli/src/donnees.ts`, `packages/appli/src/ecrans/APropos.tsx`, `packages/appli/src/composants/SectionDonnees.tsx`, `packages/appli/src/styles/donnees.css`
- Modify: `packages/appli/src/ecrans/Reglages.tsx` (bas de page : « Mes données », lien « À propos »), `packages/appli/src/cache.ts` / `reference.ts` si une fonction d'oubli manque
- Test: `packages/appli/test/donnees.test.ts`, `packages/appli/test/mesDonnees.test.tsx`, `packages/appli/test/aPropos.test.tsx`

**Interfaces:**
- `donnees.ts` :
  - `export async function exporterDonnees(): Promise<Blob>` — `supabase.rpc('exporter_donnees')`, JSON indenté, type `application/json`.
  - `export async function partagerExport(b: Blob, aujourdhui: string): Promise<'partage' | 'telechargement'>` — fichier `cuisine-donnees-<aujourdhui>.json` ; `navigator.canShare?.({ files })` ⇒ `navigator.share`, sinon lien `download` temporaire.
  - `export async function supprimerToutesMesDonnees(): Promise<void>` — `navigator.onLine === false` ⇒ `ErreurApi('hors_ligne')` sans rien effacer ; `supabase.rpc('supprimer_mes_donnees')` ; en cas d'erreur, rien n'est effacé ; sinon `oublierDernierEtat()`, `oublierCacheCourses()`, cache de référence, cache `cuisine-etat-recettes`, file des coches, puis `supabase.auth.signOut()` (qui retire `cuisine-session`).
- `APropos` : `export function APropos({ surRetour }: { surRetour: () => void })`.

- [ ] **Step 1: Tests qui échouent**
  - `exporterDonnees` rend un Blob JSON du résultat de la RPC ; `partagerExport` choisit `share` si `canShare` vrai, sinon téléchargement.
  - `supprimerToutesMesDonnees` : hors ligne ⇒ rejet `hors_ligne` et aucun cache effacé ; RPC en erreur ⇒ rejet et aucun cache effacé ; succès ⇒ caches effacés puis `signOut` appelé (ordre vérifié).
  - `mesDonnees.test.tsx` : « Tout supprimer » ouvre un premier écran, puis un second où le bouton reste désactivé tant que le champ ne vaut pas exactement « SUPPRIMER » ; le texte dit « Ton compte sera supprimé. Si les inscriptions sont fermées, il faudra les rouvrir dans Supabase pour en recréer un. ».
  - `aPropos.test.tsx` : la page contient « Anses. Table de composition nutritionnelle des aliments Ciqual 2025 », la licence (Licence Ouverte Etalab), « Comment sont calculés les chiffres ? », l'avertissement médical, la version de l'appli.
- [ ] **Step 2:** `npm test -w @cuisine/appli` → échecs.
- [ ] **Step 3: Code** — textes fidèles au cahier (§5.1 besoin, §5.2 répartition, §4.2 coût au prorata et paquets entiers, §5.4 satiété, §7 de la conception : budget de la semaine et facteur 0,75, §10 avertissement médical). Version : `import.meta.env` ou `package.json` via Vite (`define`).
- [ ] **Step 4:** `npm test && npm run typecheck && npm run build -w @cuisine/appli` → tout passe.
- [ ] **Step 5: Commit** `feat(appli): Mes données (export, suppression) et À propos`

---

### Task 6: Appli — correction des prix (après T4)

**Files:**
- Create: `packages/appli/src/prix.ts`, `packages/appli/src/composants/FeuillePrix.tsx`, `packages/appli/src/composants/SectionPrix.tsx`, `packages/appli/src/styles/prix.css`
- Modify: `packages/appli/src/ecrans/FicheRecette.tsx` (lignes d'ingrédients touchables), `packages/appli/src/ecrans/Courses.tsx` (lignes touchables), `packages/appli/src/ecrans/Reglages.tsx` (section « Prix corrigés »)
- Test: `packages/appli/test/prix.test.ts`, `packages/appli/test/feuillePrix.test.tsx`, ajouts dans `courses.test.tsx` et `ficheRecette.test.tsx`

**Interfaces:**
- `prix.ts` :
  - `export function lirePrix(texte: string): number | null` — accepte `2,5`, `2.5`, ` 2,50 € ` ; refuse vide, `0`, négatif, non numérique, > 999,99 ; arrondi au centime.
  - `export const libelleUnite = (u: Ingredient['unitePrix']): string` — `'€/kg' | '€/L' | '€/unité'`.
  - `export async function chargerPrixUtilisateur(): Promise<Record<string, number>>` — `supabase.from('prix_utilisateur').select('ingredient_id,prix')`.
  - `export async function enregistrerPrix(ingredientId: string, prix: number): Promise<void>` — `upsert({ ingredient_id, prix }, { onConflict: 'utilisateur_id,ingredient_id' })` (clé primaire `(utilisateur_id, ingredient_id)`, `utilisateur_id` par défaut `auth.uid()`).
  - `export async function retablirPrix(ingredientId: string): Promise<void>` — `delete().eq('ingredient_id', ingredientId)`.
- `FeuillePrix` : `{ ingredient: Ingredient; prixActuel: number; surFini: (change: boolean) => void }` — titre « Je le paie plutôt… », champ `inputMode="decimal"` dans l'unité de l'ingrédient, « Prix par défaut : ≈ X €/kg », phrase « Vaut pour tes listes de courses et tes prochains repas. » ; bouton « Revenir au prix par défaut » si corrigé.

- [ ] **Step 1: Tests qui échouent**
  - `lirePrix` : `'2,5'`→2.5, `'2.50 €'`→2.5, `'0'`/`'-1'`/`'abc'`/`''`/`'1000'`→null, `'999,99'`→999.99.
  - `feuillePrix.test.tsx` : saisie invalide ⇒ message « Entre un prix entre 0,01 € et 999,99 €. » et pas d'appel ; valide ⇒ `enregistrerPrix` puis `surFini(true)` ; « Revenir au prix par défaut » ⇒ `retablirPrix` ; hors ligne ⇒ bouton désactivé + « Il faut du réseau pour ça. ».
  - `courses.test.tsx` : toucher une ligne ouvre la feuille ; après enregistrement la liste est rechargée (nouvel appel `courses`) et les coches restent.
  - `ficheRecette.test.tsx` : toucher un ingrédient ouvre la feuille.
  - Réglages : « Prix corrigés » liste nom, prix corrigé, prix par défaut ; « Revenir au prix par défaut » retire la ligne.
- [ ] **Step 2:** `npm test -w @cuisine/appli` → échecs.
- [ ] **Step 3: Code** selon les interfaces ; la feuille réutilise `FeuilleActions` / le style de feuille existant.
- [ ] **Step 4:** `npm test && npm run typecheck && npm run build -w @cuisine/appli` → tout passe.
- [ ] **Step 5: Commit** `feat(appli): correction des prix`

---

### Task 7: Appli — réglages complets et budget de la semaine (après T1 et T5 ; contrat de T3)

**Files:**
- Modify: `packages/appli/src/reglages.ts` (`Formulaire`, `versFormulaire`, `versSaisie`, `Etape`, erreurs), `packages/appli/src/composants/SectionsReglages.tsx` (`SectionBudgets` → budget de la semaine ; nouvelles `SectionRepartition`, `SectionRythme`, `SectionRestes`, `SectionVariete`), `packages/appli/src/ecrans/Reglages.tsx`, `packages/appli/src/ecrans/PremierLancement.tsx` (étape `budgets`), `packages/appli/src/ecrans/Courses.tsx` (en-tête budget), `packages/appli/src/api.ts` (`ReponseCourses.budgetSemaineEur`), `packages/appli/e2e/serveurSimule.ts`
- Create: `packages/appli/src/styles/reglages-complets.css`
- Test: `packages/appli/test/reglages.test.tsx`, `packages/appli/test/erreursReglages.test.ts`, `packages/appli/test/premierLancement.test.tsx`, `packages/appli/test/courses.test.tsx`

**Interfaces:**
- Consumes (T3, contrat) : `Profil.budgetSemaineEur?: number` (10 à 1 000) ; réponse `courses` avec `budgetSemaineEur: number | null`.
- `Formulaire` gagne des champs texte éditables : `budgetSemaine`, `repartition: Record<Creneau, string>`, `deficitPct`, `restesActif: boolean`, `portionsParCuisson`, `conservationMaxJours`, `varieteJours`, `varieteJoursFavori` (sortis de `f.cache` ; `fuseau` et `horizonJours` restent dans le cache).
- `versSaisie` envoie `budgetSemaineEur` et garde `budgets` (valeurs enregistrées inchangées, requises par le serveur).

- [ ] **Step 1: Tests qui échouent**
  - Répartition : la somme s'affiche en direct (« Total : 100 % ») ; 95 % ⇒ « La somme doit faire 100 % » et enregistrement refusé ; 50 % sur un repas ⇒ « 45 % au plus par repas » ; un repas à 0 % ⇒ libellé « désactivé ».
  - Rythme : visible seulement si objectif « perdre » ; 4 et 21 refusés ; 15 par défaut.
  - Restes : interrupteur ; portions 2–4 ; conservation 1–3 jours.
  - Variété : ≥ 1 jour ; favori ≥ 1 jour.
  - Budget : un seul champ « Budget courses par semaine » (€) ; 9 et 1 001 refusés ; plus aucun champ par repas ; premier lancement idem.
  - `versSaisie` porte `budgetSemaineEur`, `deficitPct`, `repartition`, `restes`, `varieteJours*` saisis.
  - Courses : en-tête « ≈ 58 € · budget 60 € » ; à 70 € pour 60 € (> 10 %) une phrase : « Cette semaine dépasse ton budget : les paquets entiers coûtent plus que les portions. Tu peux augmenter le budget ou cuisiner 3 portions d'un coup (Réglages › Restes). » ; sans budget (null) : pas d'en-tête de budget.
- [ ] **Step 2:** `npm test -w @cuisine/appli` → échecs.
- [ ] **Step 3: Code** selon les interfaces ; `serveurSimule.ts` renvoie `budgetSemaineEur` ; mettre à jour `e2e/parcours.e2e.ts` si le premier lancement change de champs.
- [ ] **Step 4:** `npm test && npm run typecheck && npm run build -w @cuisine/appli && npm run e2e -w @cuisine/appli` → tout passe.
- [ ] **Step 5: Commit** `feat(appli): réglages complets et budget de la semaine`

---

### Task 8: Déploiement et vérifications (orchestrateur)

- [ ] Relecture finale de la branche (diff complet depuis 840c351).
- [ ] `node scripts/deploiement/appliquer-migrations.mjs --essai` puis sans `--essai` (migration `20261209100000`).
- [ ] `npm run fonctions:construire && node scripts/deploiement/deployer-fonction.mjs`.
- [ ] Vérifier sur le projet : `insert` d'un `retrait_exclusion` refusé avant, accepté après (transaction annulée) ; conseillers Supabase.
- [ ] Fusion dans main et poussée **avec l'accord de l'utilisateur**.
- [ ] Dire à l'utilisateur de régler son budget de la semaine dans Réglages (son profil n'en a pas encore : budgets par repas 0 / 9 / 3 / 8 €).
