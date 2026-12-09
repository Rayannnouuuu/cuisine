# Appli iPhone, le quotidien — Plan d'implémentation (plan 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** l'appli iPhone quotidienne (appli web installable). Elle couvre :
- la connexion ;
- le premier lancement guidé ;
- l'écran du jour avec toutes ses actions, y compris « Réactiver » ;
- la fiche recette ;
- la liste de courses hors connexion ;
- la notification du matin.

Elle s'accompagne de trois évolutions du cœur et du serveur (collation plafonnée, reste orphelin, « Réactiver ») et d'étapes de recettes sans quantités écrites en dur.

**Architecture :** un nouveau paquet `@cuisine/appli` (React + Vite + service worker), qui parle :
- à la fonction `cuisine`, pour les actions ;
- à Supabase en direct, pour la session, les lectures autorisées et les petites écritures (coches, abonnement).

L'affichage réutilise `@cuisine/core`. Un fichier `vercel.json` ne publie que l'appli construite.

**Tech Stack :** React 18, TypeScript, Vite, `vite-plugin-pwa` (stratégie `injectManifest`), `@supabase/supabase-js` 2, `@fontsource/plus-jakarta-sans`, `idb-keyval`, Vitest et Testing Library, Playwright (le navigateur préinstallé : ne jamais lancer `playwright install`).

**Spec :** `docs/superpowers/specs/2026-12-07-appli-iphone-quotidien-design.md`, validée le 08/12. Elle s'appuie sur le cahier des charges `docs/superpowers/specs/2026-11-30-cahier-des-charges-idees-repas-design.md` (§3, §4.1, §4.4–§4.7, §4.11, §4.12, §9.1, §9.2, §10, §12). Maquettes : `docs/design/potager/`. Serveur : `supabase/README.md`.

## Global Constraints

**Langue et affichage**
- Français, tutoiement, euros, unités métriques, nombres et dates en `fr-FR`.
- Toute valeur de kcal ou de coût est précédée de « ≈ ».

**Charte Potager (§9.1)**
- Police Plus Jakarta Sans 400 à 700, embarquée avec `@fontsource`, sans Google Fonts. Chiffres tabulaires.
- Modules arrondis à 22 px. Ni ombre, ni filet, ni emoji, ni dégradé.
- Boutons en pilule, d'au moins 44 px de haut.
- Satiété : 3 pastilles avec un libellé (« Cale peu », « Cale bien », « Cale très bien »).
- Couleurs exactes :

| Rôle | Clair | Sombre |
|---|---|---|
| Fond | `#FAF7F2` | `#13120F` |
| Surface | `#FFFFFF` | `#1C1A16` |
| Texte | `#26231F` | `#F1ECE4` |
| Texte secondaire | `#5F5951` | `#B3AA9C` |
| Action | `#2E5E3E` | `#9CC9A6` |
| Petit-déjeuner (avoine) | `#F3E9D2` | `#2B2619` |
| Déjeuner (pistache) | `#E1EAD3` | `#222A1D` |
| Collation (abricot) | `#F8E0CC` | `#2E2119` |
| Dîner (figue) | `#EBDDE5` | `#2A2026` |

- Le mode sombre suit l'iPhone (`prefers-color-scheme`).
- Contrastes WCAG AA. Texte en `rem`, compatible avec la taille de police système.

**Ergonomie et performances (§10)**
- 3 tapotements au plus pour consulter le plan et remplacer un repas.
- Écran du jour en moins de 2 s en 4G.
- Un bouton d'action est désactivé pendant son appel, pour qu'un double tapotement ne parte jamais deux fois.

**Serveur**
- Projet `zqkiwacqihwqjsobofij`, adresse `https://zqkiwacqihwqjsobofij.supabase.co`.
- Clé publiable `sb_publishable_N_KBArrAWnJ4A5HuUZYhkw_AEWmCvZJ` : publique, elle peut figurer dans le code. Aucune autre clé côté client.
- Actions : `POST /functions/v1/cuisine`, avec `Authorization: Bearer <jeton de session>` et `apikey: <clé publiable>`.
- Adresse de production : `https://cuisine-gamma.vercel.app`. Seule origine autorisée à créer un abonnement aux notifications.
- Migrations déjà appliquées : jamais modifiées. Une évolution passe par une nouvelle migration.

**Dépendances** : versions exactes, publiées depuis au moins 2 semaines. Les vérifier avec `npm view <paquet> time`.

**Code**
- `packages/appli/src` peut importer `@cuisine/core`. Les fonctions d'affichage sont pures et testées.
- Identifiants en français.

**Commits** : en français, préfixe conventionnel, terminés par :
```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01EV8JYqnHhimYbgJgHevRpb
```

**Vérifications avant chaque commit**
- `npm test` ;
- `npm run typecheck` ;
- `npm run donnees:valider` ;
- `npm run donnees:seed -- --verifier` ;
- à partir de la Task 3 : `npm run build -w @cuisine/appli`.

## Review Focus

1. **Pas de réseau à l'ouverture, le matin.** Le dernier plan connu s'affiche, avec une bannière « hors ligne ». Jamais d'écran vide. Testé à la Task 8.
2. **Session expirée (réponse 401).** La session est rafraîchie et l'action rejouée une fois. Sinon, retour à l'écran de connexion, sans plantage. Testé à la Task 3.
3. **Double tapotement sur « Autre chose » ou « Courses faites ».** Un seul appel part : le bouton est désactivé pendant l'appel. Testé aux Tasks 5 et 7.
4. **Coches faites hors ligne, puis retour du réseau.** Toutes sont envoyées dans l'ordre (cocher puis décocher donne « décoché »), aucune ne se perd, même si l'appli est fermée entre-temps. Testé à la Task 7.
5. **Très grande police système, ou écran de 320 px.** Aucun débordement horizontal, les cibles tactiles restent d'au moins 44 px. Testé à la Task 8 (bout en bout).

---

## Structure des fichiers

```
packages/core/src/repartition.ts        collation plafonnée (Task 1)
packages/core/src/horizon.ts            reste orphelin d'un jour approvisionné (Task 1)
packages/core/src/edition.ts            changerStatutRepas accepte 'prevu' (Task 1)
packages/serveur/src/cas-plan.ts        changerStatut : 'prevu' (Réactiver) (Task 1)
packages/serveur/src/http.ts            statut 'prevu' accepté (Task 1)
packages/core/src/validation.ts         règle « pas de quantité dans les étapes » (Task 2)
data/recettes/*.json                    étapes réécrites (Task 2)
scripts/generer-seed.ts                 version de données (Task 2)
supabase/migrations/20261208100000_donnees_*_v2.sql   (générées, Task 2)
vercel.json                             construction, publication, réécritures, en-têtes (Task 3)
packages/appli/
  DESIGN.md                             charte détaillée (Task 3)
  package.json  vite.config.ts  tsconfig.json  index.html
  src/
    config.ts         adresse, clé publiable, origine de production
    supabase.ts       client Supabase (session persistée)
    api.ts            appelerCuisine, ErreurApi, rejeu après 401
    affichage.ts      formats, quantités, poids sec, satiété, avertissements
    cache.ts          dernier état, référence, file des coches (IndexedDB)
    reference.ts      chargerReference (cache, rafraîchissement)
    ecrans/           Connexion, PremierLancement, Aujourdhui, FicheRecette, Courses, Reglages
    composants/       ModuleRepas, FeuilleActions, Pastilles, BandeauHorsLigne, Navigation…
    notifications.ts  activerNotifications
    sw.ts             service worker : précache, push, clic
  test/               tests unitaires et de composants
  e2e/                parcours quotidien (Playwright, serveur simulé)
docs/verifications-iphone.md            vérifications manuelles sur l'iPhone (Task 8)
```

---

### Task 1 : Cœur et serveur — collation plafonnée, reste orphelin, « Réactiver »

**Files :**
- Modify : `packages/core/src/repartition.ts`, `packages/core/src/horizon.ts`, `packages/core/src/edition.ts`, `packages/serveur/src/cas-plan.ts`, `packages/serveur/src/http.ts`
- Test : `packages/core/test/repartition.test.ts`, `packages/core/test/horizon.test.ts`, `packages/core/test/recalcul.test.ts`, `packages/core/test/edition.test.ts`, `packages/serveur/test/actions.test.ts`, `packages/serveur/test/http.test.ts`

**Interfaces :**
- Produces :
  - `changerStatutRepas(ctx, h, date, creneau, statut: StatutRepas, historique, options)` : `'prevu'` est désormais permis.
  - `changerStatut(etat, ref, aujourdhui, date, creneau, statut: 'mange' | 'mange_ailleurs' | 'desactive' | 'prevu', kcal, rng, maintenant: Date): Resultat`. Le paramètre `maintenant` est nouveau et obligatoire.
  - L'action HTTP `statut` accepte `statut: 'prevu'`, et ignore `kcal` dans ce cas.

**Règles :**
1. **Collation plafonnée** (`ciblesRepas`). Dans le rééquilibrage, la borne haute de la collation vaut `min(0,45 × cibleJour, 1,5 × part normale de la collation)`. La part normale est `cibleJour × repartition.collation / 100`. Les autres règles sont inchangées : plancher à 70 % (et 120 kcal), plafond de 45 % pour les autres repas. L'excédent va aux autres repas libres.
2. **Reste orphelin** (`planifierHorizon`, bloc `conserves`). Un reste conservé sur un jour **approvisionné** dont le lot n'est pas gardé devient `{ ...sansPreparation(m), origine: 'cuisine' }`, avec son statut inchangé. Il n'est plus conservé tel quel.
3. **« Réactiver »** (`changerStatut` avec `'prevu'`) :
   - **refus :** si `date === aujourdhui` et que `minutes(heuresRepas[c]) + 60 ≤ minutes(heureLocale(maintenant, fuseau))`, l'état est rendu inchangé avec l'avertissement `repas_non_modifiable:<c>` ;
   - **sinon :**
     - le créneau est retiré de `desactives` et de `mangeAilleurs` ;
     - `changerStatutRepas(…, 'prevu')` ;
     - puis le même rééquilibrage qu'aujourd'hui : `reajusterJourDansHorizon`, puis le remplacement des repas prévus hors de ±10 %.
   - Dans le cœur, passer à `'prevu'` ne touche ni au lot ni aux préparations.
   - La route HTTP passe `d.maintenant()`.

- [ ] **Step 1 : tests en échec**
  - `repartition.test.ts` › `collation plafonnée à 1,5 fois sa part`. Avec 2 760 kcal, la répartition par défaut, le petit-déjeuner désactivé et le déjeuner mangé ailleurs à 300 kcal : la cible de la collation est ≤ 414, la cible du dîner ≤ 1 242, et la somme des cibles plus 300 vaut 2 760 à ±1, ou un écart est signalé.
  - Les tests existants qui attendent `{ dejeuner: 1242, collation: 380, diner: 1139 }` (petit-déjeuner sauté) passent toujours : 380 ≤ 414.
  - `horizon.test.ts` › `reste d'un jour approvisionné dont la cuisson est replanifiée`. Le scénario est celui de la sonde du plan 2 : cuisson sur un jour non approvisionné, reste sur le jour suivant approvisionné, changement de réglages. Après `recalculerApresReglages`, `verifierHorizon` vaut `[]` et le repas du jour approvisionné est présent, avec `origine: 'cuisine'`, sans `preparationId` et avec son statut inchangé.
  - `edition.test.ts` › `changerStatutRepas vers prevu`. Un repas désactivé redevient `prevu`, le reste de l'horizon est inchangé et `verifierHorizon` vaut `[]`.
  - `actions.test.ts` (serveur), avec le profil A et des données réelles :
    - `réactiver un petit-déjeuner désactivé demain` : statut `prevu`, ajustements du jour sans le créneau, et cibles du jour revenues à `{ petit_dejeuner: 690, dejeuner: 966, collation: 276, diner: 828 }` ;
    - `réactiver un repas passé` : aujourd'hui à 09:00 locale, le petit-déjeuner de 07:30 est marqué `desactive` à la main, puis réactivé. Résultat : avertissement `repas_non_modifiable:petit_dejeuner` et état inchangé.
  - `http.test.ts` › `statut prevu accepté` (200), et `statut inconnu` toujours en 400.
- [ ] **Step 2 : lancer et voir échouer.** `npm exec -w @cuisine/core -- vitest run repartition horizon edition recalcul`, puis `npm exec -w @cuisine/serveur -- vitest run actions http`.
- [ ] **Step 3 : implémenter les 3 règles.**
- [ ] **Step 4 : lancer.** Les commandes des Global Constraints. Puis `npm run fonctions:construire`, qui doit produire le fichier.
- [ ] **Step 5 : commit.** `feat(core,serveur): collation plafonnée, reste orphelin détaché, « Réactiver » un repas`. Le redéploiement est fait par le contrôleur (Task 9).

---

### Task 2 : Données — étapes sans quantités écrites en dur

**Files :**
- Modify : `data/recettes/*.json`, `packages/core/src/validation.ts`, `packages/core/test/validation.test.ts`, `scripts/generer-seed.ts`, `supabase/donnees-empreintes.json`
- Create (générés) : `supabase/migrations/20261208100000_donnees_ingredients_v2.sql`, `supabase/migrations/20261208100000_donnees_recettes_v2.sql`

**Interfaces :**
- Produces :
  - `validerRecette` signale `etape_quantite:<n>` quand l'étape `n` (à partir de 1) contient une quantité d'ingrédient. Motif, insensible à la casse : un nombre (entier ou décimal à virgule ou point) suivi de `g`, `kg`, `mg`, `ml`, `cl`, `dl`, `l`, `c. à s.`, `c. à c.`, `cuillère(s)`, `pincée(s)`, `gousse(s)`, `tranche(s)`.
  - Les durées (`min`, `minutes`, `h`) et les températures (`°C`) restent permises.
- **Version de données :**
  - `generer-seed.ts` écrit la **dernière** version, `VERSION_DONNEES = { horodatage: '20261208100000', suffixe: '_v2' }`, dans `<horodatage>_donnees_ingredients<suffixe>.sql` et `<horodatage>_donnees_recettes<suffixe>.sql`.
  - Les fichiers des versions précédentes ne sont plus touchés.
  - `--verifier` contrôle la dernière version et `donnees-empreintes.json`.
  - Les insertions restent des `upsert`, donc la base finale égale la dernière version.

- [ ] **Step 1 : test en échec.** `validation.test.ts` :
  - `étape avec quantité` : « Verser 300 ml d'eau » donne `etape_quantite:1` ;
  - `étape avec durée ou température` : « Cuire 6 minutes à 180 °C » donne `[]`.
- [ ] **Step 2 : lancer.** `npm run donnees:valider` liste les recettes en erreur (la quarantaine attendue).
- [ ] **Step 3 : réécrire les étapes en erreur sans quantité.** Exemple : « Verser l'eau » ; la quantité reste dans la liste d'ingrédients. Ne changer ni les lignes d'ingrédients, ni les temps, ni le sens des étapes. Puis adapter le générateur et lancer `npm run donnees:seed`.
- [ ] **Step 4 : lancer.** Toutes les vérifications. `donnees:valider` donne 0 erreur. `reference.test.ts` passe sur la base finale, après toutes les migrations.
- [ ] **Step 5 : commit.** `feat(donnees): étapes de recettes sans quantités écrites en dur (version v2)`.

---

### Task 3 : Appli — socle, charte, connexion, API, publication Vercel

**Files :**
- Create :
  - `packages/appli/` : `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `DESIGN.md` ;
  - dans `src/` : `main.tsx`, `App.tsx`, `config.ts`, `supabase.ts`, `api.ts`, `affichage.ts`, `styles.css` (jetons) ;
  - les écrans de connexion et la navigation ;
  - `vercel.json` (racine) ;
  - tests : `packages/appli/test/affichage.test.ts`, `api.test.ts`, `connexion.test.tsx`.
- Modify : `package.json` racine, pour ajouter `@cuisine/appli` à `test`, `typecheck` et `build`.

**Interfaces :**
- Produces (`api.ts`) :
```ts
export type ActionCuisine =
  | { action: 'assurer' } | { action: 'autre_chose'; date: string; creneau: Creneau }
  | { action: 'regenerer'; date: string }
  | { action: 'statut'; date: string; creneau: Creneau; statut: 'mange' | 'mange_ailleurs' | 'desactive' | 'prevu'; kcal?: number | null }
  | { action: 'reglages'; profil: Profil; preferences: Preferences; reglages: Reglages }
  | { action: 'retour'; recetteId: string; type: Retour['type'] }
  | { action: 'courses'; du?: string; au?: string } | { action: 'courses_faites' };
export interface ReponsePlan { jours: JourStocke[]; avertissements: string[]; achatsEnPlus: string[] }
export interface ReponseCourses { listeId: string | null; liste: ListeCourses }
export class ErreurApi extends Error { constructor(readonly statut: number, readonly code: string, readonly details: string[]) }
export async function appelerCuisine<T>(a: ActionCuisine): Promise<T>
// 401 → refreshSession puis un seul rejeu ; encore 401 → ErreurApi(401,'non_authentifie') (l'appli renvoie à la connexion).
// Réseau absent → ErreurApi(0,'hors_ligne').
```
  `JourStocke`, `Reglages` et `ListeCourses` sont les types du serveur (`@cuisine/serveur` pour les types seulement, ou leurs copies dans `src/types.ts`). `Profil`, `Preferences`, `Retour` et `Creneau` viennent de `@cuisine/core`.
- Produces (`affichage.ts`) :
  - `nombre(n, decimales = 0): string` ;
  - `kcal(n): string` → `« ≈ 2 760 kcal »` ;
  - `euros(n): string` → `« ≈ 6,80 € »` ;
  - `satiete(score): { niveau: 1 | 2 | 3; libelle: 'Cale peu' | 'Cale bien' | 'Cale très bien' }`, à partir de `niveauSatiete` du cœur ;
  - `quantite(ligne: LigneRecette, ing: Ingredient, facteur: number): string` :
    - les lignes ajustables sont multipliées par le facteur ;
    - unités entières : arrondi à l'unité la plus proche, au moins 1 ;
    - grammes et ml : arrondi à 5 au-delà de 50, à 1 en dessous ;
    - au-delà de 1 000 : en kg ou en L, avec une décimale ;
  - `poidsSec(ing, grammes): string | null` : pour les protéines de soja texturées (identifiant contenant `pst` ou famille `soja` avec `pst` dans l'identifiant), `« ≈ 40 g sec »`, soit le poids ÷ 2,5 ; `null` sinon ;
  - `avertissement(code): string` : phrase française pour chaque code de la spec (§5). Un code inconnu donne « Remarque : <code> ».
- Produces (`config.ts`) : `URL_SUPABASE`, `CLE_PUBLIABLE`, `ORIGINE_PRODUCTION = 'https://cuisine-gamma.vercel.app'`.

**`vercel.json` :**
- `installCommand` `npm ci`, `buildCommand` `npm run build -w @cuisine/appli`, `outputDirectory` `packages/appli/dist`, `framework` `null` ;
- réécriture de toute adresse hors fichiers vers `/index.html` ;
- en-têtes :
  - `Content-Security-Policy` : `default-src 'self'; connect-src 'self' https://zqkiwacqihwqjsobofij.supabase.co; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'` ;
  - `X-Content-Type-Options: nosniff` ;
  - `Referrer-Policy: strict-origin-when-cross-origin` ;
  - `Cache-Control: no-cache` pour `/sw.js` et `/index.html`.

**Écrans :**
- **Connexion :** e-mail et mot de passe, avec « Créer mon compte » (inscription Supabase ; message « confirme ton adresse dans l'e-mail reçu, puis connecte-toi »). Erreurs en français.
- **Après connexion :** `assurer`. Une réponse 409 `profil_absent` mène au premier lancement (Task 4), un 200 à l'écran du jour (Task 5). Ces écrans sont des emplacements vides dans cette tâche.
- **Navigation :** barre flottante arrondie avec « Aujourd'hui », « Courses », « Réglages ».
- **Bannière :** « Hors ligne », visible quand `navigator.onLine` est faux.
- **`DESIGN.md` :** échelle typographique, espacements, rayons, jetons clairs et sombres (Global Constraints), composants (module de repas, pastilles, pilule, feuille, bannière), tirés des maquettes `docs/design/potager/`.

- [ ] **Step 1 : tests en échec.**
  - `affichage.test.ts` :
    - `kcal(2759.6)` donne `≈ 2 760 kcal`, avec l'espace fine insécable de `fr-FR` (` `) ;
    - `euros(6.8)` donne `≈ 6,80 €` ;
    - `quantite` donne `2 œufs` pour 2,7 œufs au facteur 1 sur une ligne non ajustable (unités : au moins 1, arrondi) ;
    - `quantite` donne `415 g` pour 276 g au facteur 1,5, et `1,2 kg` pour 1 200 g ;
    - `poidsSec` d'une ligne de protéines de soja à 100 g donne `≈ 40 g sec` ;
    - `avertissement('journee_allegee:120')` donne une phrase contenant « 120 kcal » ;
    - un code inconnu donne `Remarque : x`.
  - `api.test.ts`, avec un `fetch` simulé :
    - en-têtes `Authorization` et `apikey` ;
    - 401 puis rafraîchissement puis 200 : résultat renvoyé ;
    - deux 401 : `ErreurApi(401)` ;
    - erreur réseau : `ErreurApi(0, 'hors_ligne')` ;
    - `{ erreur: 'jour_passe', details: [] }` en 409 : `ErreurApi(409, 'jour_passe')`.
  - `connexion.test.tsx` : saisie puis connexion appelle `signInWithPassword`, et une erreur s'affiche en français.
- [ ] **Step 2 : lancer et voir échouer.** `npm exec -w @cuisine/appli -- vitest run`
- [ ] **Step 3 : implémenter.** Installer les dépendances (versions exactes, ≥ 2 semaines) et écrire le socle.
- [ ] **Step 4 : lancer.** Toutes les vérifications, plus `npm run build -w @cuisine/appli` : le dossier `dist/` ne contient que l'appli, sans `data/` ni `docs/`.
- [ ] **Step 5 : commit.** `feat(appli): socle, charte Potager, connexion, client de la fonction, publication Vercel`.

---

### Task 4 : Premier lancement, réglages, installation et notifications

**Files :**
- Create : `packages/appli/src/ecrans/PremierLancement.tsx` (étapes), `Reglages.tsx`, `Installation.tsx`, `packages/appli/src/notifications.ts`, `packages/appli/test/premierLancement.test.tsx`, `notifications.test.ts`

**Interfaces :**
- Consumes : `appelerCuisine({ action: 'reglages', … })`, `ErreurApi` (Task 3).
- Produces :
  - `activerNotifications(): Promise<'active' | 'refuse' | 'non_installee' | 'non_production' | 'non_supporte'>` dans `notifications.ts` ;
  - `estInstallee(): boolean` : `display-mode: standalone` ou `navigator.standalone`.

**Comportement :**
- **Avertissement médical (§10)**, texte du cahier des charges. Puis les étapes, préremplies avec les valeurs par défaut :
  - **Profil :** sexe, âge, taille, poids, activité, objectif. Le besoin s'affiche avec `besoinCalorique` du cœur, et un champ facultatif permet de saisir sa propre cible.
  - **Budgets :** 5 € par repas, avec le budget du jour affiché.
  - **Goûts** (passable) :
    - régime ;
    - familles exclues, prises dans `FAMILLES` du cœur, avec des libellés français ;
    - aliments refusés et aimés : recherche dans les ingrédients de la référence ;
    - cuisines.
  - **Temps maximal en semaine et le week-end :** les valeurs par défaut de `TEMPS_MAX_DEFAUT`.
  - **Matériel :** tout coché par défaut.
  - **Jours de déjeuner à emporter :** du lundi au vendredi par défaut.
  - **Heures :** notification et repas, par défaut 07:30 / 12:30 / 16:30 / 19:30.
  - **Valeurs non affichées :** horizon 4, restes `{ actif: true, portionsParCuisson: 2, conservationMaxJours: 3 }`, variété 7 et 4, fuseau `Europe/Paris`, notifications actives.
- **Envoi :** une action `reglages`. Une réponse 400 `reglages_invalides` affiche chaque raison sous l'étape concernée (correspondance par mot-clé : `age`, `taille`, `repartition`, `fuseau`…), ou en liste en tête si rien ne correspond.
- **Installation :** si l'appli n'est pas installée, un pas à pas iOS (Partager, puis « Sur l'écran d'accueil ») avec des icônes dessinées. Ensuite, le bouton « Activer les notifications » :
  1. refusé hors de l'origine de production (`non_production`) ou hors de l'appli installée (`non_installee`) ;
  2. sinon : `Notification.requestPermission()`, puis `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: <clé publique de rpc('cle_publique_vapid')> })` ;
  3. puis `upsert` de `{ endpoint, p256dh, auth }` dans `abonnement_push`, sur le conflit `(utilisateur_id, endpoint)`.
- **Réglages :** les mêmes formulaires, préremplis à partir de la table `profil`, avec « Enregistrer » (action `reglages`) et « Se déconnecter ».

- [ ] **Step 1 : tests en échec.**
  - `premierLancement.test.tsx` :
    - les valeurs par défaut sont envoyées telles quelles, avec les budgets à 5 ;
    - un 400 `reglages_invalides` avec `["age : …"]` affiche le message sous le champ âge ;
    - « Passer » sur les goûts envoie des listes vides.
  - `notifications.test.ts`, avec les API navigateur simulées :
    - une origine qui n'est pas la production donne `non_production`, et aucun abonnement n'est créé ;
    - une appli installée sur la bonne origine avec autorisation donne `active`, et l'`upsert` reçoit l'endpoint et les clés ;
    - une autorisation refusée donne `refuse`.
- [ ] **Step 2 : lancer et voir échouer.**
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : lancer.** Toutes les vérifications et le build.
- [ ] **Step 5 : commit.** `feat(appli): premier lancement guidé, réglages, installation et notifications`.

---

### Task 5 : Écran du jour, jours suivants et actions

**Files :**
- Create : `packages/appli/src/ecrans/Aujourdhui.tsx`, `packages/appli/src/composants/ModuleRepas.tsx`, `FeuilleActions.tsx`, `Pastilles.tsx`, `packages/appli/test/aujourdhui.test.tsx`

**Interfaces :**
- Consumes : `appelerCuisine`, `ReponsePlan`, `affichage.ts` (Task 3) ; `chargerReference()` (`reference.ts`), créé ici. Son contrat : il renvoie `{ ingredients: Map, recettes: Map, accompagnements: Map }` depuis le cache IndexedDB s'il a moins de 24 h, sinon par `rpc('charger_reference')`, et retombe sur le cache hors ligne.
- Produces : `ouvrirRecette(date, creneau)`, la navigation vers la fiche (Task 6).

**Comportement :**
- **Mise en page** fidèle à `docs/design/potager/potager-aujourdhui.dc.html` :
  - **date et titre ;**
  - **résumé :** kcal du jour, ≈ €, protéines, fibres, et écart à la cible s'il dépasse 5 % ;
  - **le prochain repas** (selon les `heuresRepas`) en grand module, les autres en petits modules couleur. Chacun montre :
    - nom et accompagnement (« + 2 tranches de pain complet ») ;
    - kcal, ≈ €, temps total ;
    - satiété ;
    - badges « Reste · k/n », « À emporter », « Mangé » ou « Désactivé ».
- **Jours suivants :** un défilement horizontal (puces de dates), ou la liste en dessous. Au choix du constructeur, dans le respect de la charte.
- **Paramètre `?jour=YYYY-MM-DD`** (notification) : ouvre ce jour.
- **Feuille d'actions d'un repas** :
  - **les actions :**
    - « Autre chose » ;
    - « Mangé » ;
    - « Mangé ailleurs », avec un champ de kcal facultatif ;
    - « Désactiver aujourd'hui » ;
    - « Réactiver », seulement si le repas n'est pas prévu et que son heure plus 60 minutes n'est pas passée ;
    - pouces « J'aime » / « Je n'aime pas » (`retour like` / `dislike`) ;
    - « Voir la recette ».
  - **Pendant l'appel :** tous les boutons sont désactivés.
  - **Au retour :** le plan est mis à jour, les avertissements sont traduits dans un bandeau, et les `achatsEnPlus` s'affichent en liste « À acheter en plus : … ».
- **Sur le jour :** « Régénérer la journée », avec une confirmation en un tapotement.
- **Erreurs :**
  - 409 `jour_passe` et `jour_hors_horizon` : message clair ;
  - `hors_ligne` : actions grisées et « Il faut du réseau pour ça ».

- [ ] **Step 1 : tests en échec** (`aujourdhui.test.tsx`, API et référence simulées) :
  - les 4 repas sont affichés avec leurs kcal précédées de « ≈ », et le prochain repas (à 10:00 locale, le déjeuner) est en grand ;
  - « Autre chose » donne **un seul** appel `autre_chose`, même avec deux clics rapides, et le nouveau nom s'affiche ;
  - « Mangé ailleurs » avec 900 envoie `statut mange_ailleurs kcal 900` ;
  - « Réactiver » n'apparaît que pour un repas désactivé à venir, et envoie `statut prevu` ;
  - l'avertissement `journee_allegee:120` s'affiche en phrase ;
  - `achatsEnPlus: ['pain_complet']` affiche « Pain complet » ;
  - hors ligne, « Autre chose » est désactivé avec le message.
- [ ] **Step 2 : lancer et voir échouer.**
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : lancer.** Toutes les vérifications et le build.
- [ ] **Step 5 : commit.** `feat(appli): écran du jour, jours suivants et actions sur les repas`.

---

### Task 6 : Fiche recette

**Files :**
- Create : `packages/appli/src/ecrans/FicheRecette.tsx`, `packages/appli/test/ficheRecette.test.tsx`

**Interfaces :**
- Consumes : `chargerReference`, `quantite`, `poidsSec`, `euros`, `kcal`, `satiete` ; le `RepasPlanifie` et les `preparations` du jour, transmis par la navigation (Task 5).

**Comportement**, d'après `docs/design/potager/potager-recette.dc.html` :
- **En-tête :** nom, créneau et portion (facteur).
- **Ingrédients :**
  - quantités avec `quantite(ligne, ing, facteur)`, et le poids sec des protéines de soja à côté ;
  - l'accompagnement dosé en dernière ligne.
- **Plat en plusieurs portions** (`preparationId`) : un encadré « À cuisiner : quantité totale », avec la somme des `facteurs` de la préparation multipliée par les lignes, et « k boîtes d'environ N g » (§4.5, §4.11).
- **Étapes** numérotées.
- **Infos :** temps de préparation et de cuisson, matériel, kcal, protéines, glucides, lipides, fibres, ≈ €, étiquettes, « Recette de base ».
- **Pouces** j'aime / je n'aime pas.

- [ ] **Step 1 : tests en échec** (`ficheRecette.test.tsx`) :
  - au facteur 1,5, une ligne ajustable de 200 g affiche `300 g`, et une ligne non ajustable reste telle quelle ;
  - une ligne de protéines de soja à 100 g affiche `≈ 40 g sec` ;
  - un lot de facteurs `[1, 1.2]` affiche la quantité totale (2,2 fois les lignes ajustables) et « 2 boîtes » ;
  - un accompagnement s'affiche avec sa dose ;
  - les kcal sont précédées de « ≈ ».
- [ ] **Step 2 : lancer et voir échouer.**
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : lancer.** Toutes les vérifications et le build.
- [ ] **Step 5 : commit.** `feat(appli): fiche recette avec portions, lots et poids sec`.

---

### Task 7 : Liste de courses hors connexion

**Files :**
- Create : `packages/appli/src/ecrans/Courses.tsx`, `packages/appli/src/cache.ts` (file des coches ; si le fichier existe déjà depuis la Task 5, le compléter), `packages/appli/test/courses.test.tsx`, `coches.test.ts`

**Interfaces :**
- Consumes : `appelerCuisine({ action: 'courses', du?, au? })` → `ReponseCourses` ; `appelerCuisine({ action: 'courses_faites' })`.
- Produces (`cache.ts`) :
  - `mettreEnFileCoche(listeId: string, ingredientId: string, coche: boolean): Promise<void>` ;
  - `viderFileCoches(envoyer: (op) => Promise<void>): Promise<number>`. Les opérations partent dans l'ordre, une opération réussie sort de la file, et le premier échec arrête le vidage.
  - Une coche s'envoie en `upsert` dans `article_coche` (`liste_id`, `ingredient_id`) ; une décoche en `delete`.

**Comportement :**
- **Plage :** par défaut celle du serveur ; deux sélecteurs de date permettent de la changer.
- **Lignes :** regroupées par rayon, avec des titres en français (Fruits et légumes, Boucherie, Frais, Boulangerie, Épicerie, Surgelés). Chaque ligne montre :
  - nom ;
  - quantité lisible : grammes en g ou kg, sinon le nombre de conditionnements (« 2 paquets de 500 g ») ;
  - ≈ €.
- **Placard :** les articles « placard » sont masqués derrière « Afficher le placard ».
- **Total estimé,** avec l'explication « on achète des paquets entiers ».
- **Coches :** l'état local est optimiste. Les coches existantes sont lues dans `article_coche` (`liste_id`). La liste et les coches restent en cache pour le mode hors ligne.
- **File d'envoi :** vidée au démarrage, à l'événement `online` et après chaque coche.
- **« Courses faites » :** une confirmation, un seul appel, puis le message « Jours approvisionnés : du … au … ».

- [ ] **Step 1 : tests en échec.**
  - `coches.test.ts` :
    - cocher, décocher puis cocher hors ligne, puis vider : 3 opérations envoyées dans l'ordre ;
    - un échec au deuxième envoi : 1 envoyée, 2 restantes ;
    - la file survit à une nouvelle instance (IndexedDB simulé).
  - `courses.test.tsx` :
    - le regroupement par rayon et l'ordre des rayons ;
    - les articles « placard » masqués puis affichés ;
    - le total précédé de « ≈ » ;
    - « Courses faites » cliqué deux fois rapidement ne fait qu'**un** appel.
- [ ] **Step 2 : lancer et voir échouer.**
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : lancer.** Toutes les vérifications et le build.
- [ ] **Step 5 : commit.** `feat(appli): liste de courses par rayon, coches hors connexion`.

---

### Task 8 : Hors connexion, notification, bout en bout

**Files :**
- Create : `packages/appli/src/sw.ts`, `packages/appli/e2e/parcours.spec.ts` (ou un équivalent sous Vitest qui pilote Playwright), `docs/verifications-iphone.md`
- Modify : `packages/appli/vite.config.ts` (`injectManifest`), `cache.ts` (dernier état), l'écran du jour (affichage depuis le cache).

**Comportement :**
- **Service worker :**
  - précache de l'appli construite, polices comprises ;
  - `push` : affiche `titre` et `corps` (charge utile JSON `{ titre, corps, url }`) ;
  - `notificationclick` : met au premier plan une fenêtre existante, ou en ouvre une, à `url` (`/?jour=…`).
- **Manifeste :**
  - nom `Cuisine`, `display: standalone` ;
  - couleurs `#FAF7F2` et `#2E5E3E` ;
  - icônes 192, 512 et `apple-touch-icon` 180, en monogramme sobre aux couleurs de la charte.
- **Dernier état :** chaque `ReponsePlan` est mise en cache (`dernierEtat`, avec horodatage). Au démarrage, l'écran du jour s'affiche aussitôt depuis le cache, puis se met à jour par `assurer` si le réseau le permet.
- **Hors ligne :** la bannière apparaît, et l'appli ne montre jamais d'écran vide s'il existe un cache.
- **Parcours de bout en bout,** sur un téléphone de 390 × 844, serveur simulé par interception des requêtes vers l'adresse Supabase. Les cas :
  1. connexion, `profil_absent`, premier lancement, puis l'écran du jour ;
  2. « Autre chose » sur le dîner ;
  3. fiche recette ;
  4. courses, cocher, puis hors ligne (`context.setOffline(true)`) : la liste reste lisible, une coche se met en file. Retour du réseau : la coche est envoyée ;
  5. relancer la page hors ligne : le dernier plan s'affiche ;
  6. police à 200 % (`html { font-size: 200% }`) et écran de 320 px : aucun défilement horizontal (`scrollWidth ≤ clientWidth`) ; les boutons principaux font au moins 44 px de haut.
- **`docs/verifications-iphone.md` :** la liste de ce que seul l'iPhone peut vérifier.
  - créer le compte dans Safari, confirmer l'e-mail, ajouter à l'écran d'accueil, se connecter dans l'appli ;
  - activer les notifications, recevoir la notification du lendemain à l'heure (±5 min), la toucher pour ouvrir le jour (critère 10) ;
  - en mode avion : plan, recette et liste lisibles, coches gardées puis synchronisées (critère 9) ;
  - mode sombre ; grande police ;
  - fermer les inscriptions dans Supabase.

- [ ] **Step 1 : écrire le parcours.** Il doit échouer sur ce qui manque (cache, service worker).
- [ ] **Step 2 : lancer et voir échouer.**
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : lancer.** Toutes les vérifications, le build et le parcours de bout en bout, avec le Chromium préinstallé, sans `playwright install`.
- [ ] **Step 5 : commit.** `feat(appli): hors connexion, notification du matin, parcours de bout en bout`.

---

### Task 9 : Déploiement et vérification (contrôleur)

- [ ] **Serveur :**
  - `node scripts/deploiement/appliquer-migrations.mjs` : les données v2 ;
  - `node scripts/deploiement/verifier-reference.mjs` ;
  - `npm run fonctions:construire && node scripts/deploiement/deployer-fonction.mjs` ;
  - `node scripts/deploiement/verification-bout-en-bout.mjs`. Il ne marche que tant que le vrai compte n'existe pas.

  Le jeton est demandé à l'utilisateur au moment voulu, par le formulaire sécurisé ou les réglages de l'environnement.
- [ ] **Aperçu Vercel de la branche :** le statut du commit est « success » (`gh api repos/Rayannnouuuu/cuisine/commits/<sha>/status`).
- [ ] **Publication :** fusion dans `main` et poussée, avec l'accord de l'utilisateur. Puis la production `https://cuisine-gamma.vercel.app`.
- [ ] **Passage de relais :** l'utilisateur suit `docs/verifications-iphone.md`.
