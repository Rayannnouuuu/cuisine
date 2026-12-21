# Plan 5 — Nutritionniste perso : plan de travail

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Faire de l'appli un nutritionniste de perte de poids : objectif chiffré, pesées et courbe, cible adaptative expliquée, bilan de la semaine avec conseils, priorité aux protéines, fringales et « J'ai craqué », plats plaisir simples, onglet Progrès en tête.

**Architecture:** Le cœur (`packages/core`) porte tous les calculs, purs et testés : tendance, pente, décision de cible, objectif protéines, bilan, conseils, vue de Progrès, et les règles protéines et plats plaisir du planificateur. Une migration ajoute quatre tables (`pesee`, `fringale`, `ecart`, `ajustement_cible`) et étend `charger_etat`, `enregistrer_etat` et `exporter_donnees`. Le serveur ajoute six actions et le contrôle du lundi dans la tâche de nuit ; chaque réponse de plan porte en plus `suivi` et `progres`, gardés hors ligne avec le plan. L'appli ajoute l'écran Progrès et les gestes du jour.

**Tech Stack:** TypeScript, React 18.3.1, Vite, supabase-js 2.119.1, idb-keyval 6.3.0, Vitest + Testing Library (jsdom), PGlite pour le SQL.

**Spec:** `docs/superpowers/specs/2026-12-21-nutritionniste-perso-design.md` (lire §3, §6 et §7 avant toute tâche).

## Global Constraints

- Français partout (textes, noms de code, commits). Toute estimation est précédée de « ≈ » (poids de tendance, date, cible, kcal d'un écart).
- Mention fixe dans Progrès et dans la feuille d'objectif : « Repères généraux, pas un avis médical. »
- Ton bienveillant, jamais de reproche ; aucune compensation après un écart.
- Valeurs fixées par la conception : rythmes 0,25 / 0,5 / 0,75 kg par semaine (0,5 par défaut) ; 7 700 kcal par kg ; lissage 10 % par jour ; pente sur 21 jours ; contrôle le lundi si au moins 3 pesées sur au moins 14 jours et aucun changement depuis 14 jours ; pas de 100 kcal ; seuils 0,5 × et 1,5 × le rythme, et 1 % du poids par semaine ; écarts petit 200, moyen 500, gros 1 000 kcal ; protéines 1,6 g × poids visé bornées à 90–180 g (sans objectif : 1,2 g × poids) ; pesée de 30 à 300 kg, une décimale, corrigeable 7 jours.
- La cible n'est jamais sous le plancher = plus petit multiple de 10 ≥ métabolisme de base (MB) au poids de tendance.
- Plats plaisir : étiquette `plaisir` ; au plus 4 étapes, 10 min de préparation, 30 min au total, 8 lignes ; `portionsMax` 1 (jamais de restes) ; jamais deux jours de suite, jamais deux le même jour.
- Une migration déjà appliquée n'est jamais modifiée. Ordre de déploiement : migration, puis fonction, puis appli ; l'appli installée reste compatible.
- Aucune donnée personnelle dans le dépôt (les simulations sur le profil réel restent dans le scratchpad de l'orchestrateur).
- Aucune nouvelle dépendance npm. Nouveau CSS dans `packages/appli/src/styles/<fonction>.css`, importé par son composant.
- Cibles tactiles ≥ 44 px, champs ≥ 16 px, lisible à 320 px.
- Vérifications à la racine, à la fin de chaque tâche : `npm test`, `npm run typecheck`, `npm run build -w @cuisine/appli` (et `npm run donnees:valider` si `data/` change).
- Commits : message en français, terminé par les deux lignes d'attribution données par l'orchestrateur.

**Interprétation retenue (§6.1, « grisé ») :** un rythme dont la cible tomberait sous le MB reste choisissable ; sa cible est bornée au plancher et il porte la mention « limité par ton métabolisme de base », avec le rythme effectif ≈ (dépense − cible) × 7 ÷ 7 700. Un rythme au-delà de 1 % du poids par semaine est désactivé.

## Review Focus

1. Pesée corrigée (J−3) ou saisie deux fois le même jour : la dernière remplace, la tendance et la pente sont recalculées (tests T1 et T6).
2. Une seule pesée, ou un trou de 30 jours entre deux pesées : tendance interpolée sans erreur, aucune décision, date estimée issue du rythme prévu (test T1).
3. Prise de poids alors que la cible est déjà au plancher : cible inchangée, raison `plancher`, jamais sous le MB ; poids en hausse qui remonte le plancher : la cible remonte au plancher (test T1).
4. Plan gardé sur le téléphone avant la mise à jour (sans `suivi` ni `progres`) : Aujourd'hui s'affiche, Progrès montre « Fixe ton objectif » ou un état d'attente, rien ne plante (test T7).
5. Réglages enregistrés par l'ancienne appli pendant le déploiement (profil sans `objectifPoids`) : l'objectif est conservé (test T6).

---

## Vagues

- **Vague 1 (parallèle) :** T1, T4, T5.
- **Vague 2 (parallèle) :** T2 (après T1), T3 (après T4).
- **Vague 3 :** T6 (après T1, T2, T3, T5).
- **Vague 4 :** T7, puis T8.
- **Puis :** T9 (orchestrateur) : simulations sur le profil réel, relecture de la branche, déploiement.

---

### Task 1: Cœur — objectif, tendance et cible adaptative

**Files:**
- Modify: `packages/core/src/types.ts`, `packages/core/src/index.ts`
- Create: `packages/core/src/suivi.ts`
- Test: `packages/core/test/suivi.test.ts`

**Interfaces:**
- Produces (types.ts) :
  - `type RythmePerte = 0.25 | 0.5 | 0.75`
  - `interface ObjectifPoids { poidsViseKg: number; rythmeKgSemaine: RythmePerte; poidsDepartKg: number; dateDepart: string }` ; `Profil.objectifPoids?: ObjectifPoids`
  - `interface Pesee { date: string; poidsKg: number }`
  - `type MomentFringale = 'matin' | 'apres_midi' | 'soir'` ; `interface Fringale { date: string; moments: MomentFringale[] }` (`[]` = « Non »)
  - `type TailleEcart = 'petit' | 'moyen' | 'gros'` ; `interface Ecart { id: string; date: string; taille: TailleEcart }`
  - `type RaisonAjustement = 'depart' | 'manuel' | 'lente' | 'plancher' | 'dans_le_rythme' | 'rapide'`
  - `interface AjustementCible { date: string; ancienneKcal: number; nouvelleKcal: number; raison: RaisonAjustement; penteKgSemaine: number | null; rythmeKgSemaine: number }`
- Produces (suivi.ts) :
  - constantes `RYTHMES`, `RYTHME_DEFAUT = 0.5`, `KCAL_PAR_KG = 7700`, `LISSAGE_TENDANCE = 0.1`, `JOURS_PENTE = 21`, `DELAI_AJUSTEMENT_JOURS = 14`, `PAS_AJUSTEMENT_KCAL = 100`, `PESEES_MIN = 3`, `KCAL_ECART: Record<TailleEcart, number> = { petit: 200, moyen: 500, gros: 1000 }`
  - `suiviActif(p: Profil): boolean` — `objectif === 'perte'` et `objectifPoids` présent
  - `plancherKcal(p: Pick<Profil, 'sexe' | 'age' | 'tailleCm' | 'poidsKg'>): number` — `Math.ceil(metabolismeBase(p) / 10) * 10`
  - `cibleDepart(p: Profil, rythme: RythmePerte): { kcal: number; limiteeParMb: boolean; rythmeEffectifKgSemaine: number }`
  - `optionsRythme(p: Profil): { rythme: RythmePerte; kcal: number; limiteeParMb: boolean; autorise: boolean }[]` — `autorise` faux si rythme > 1 % de `p.poidsKg`
  - `serieTendance(pesees: readonly Pesee[], jusquAu: string): Pesee[]` — une valeur par jour, de la première pesée à `jusquAu`
  - `penteKgSemaine(tendance: readonly Pesee[], jusquAu: string): number | null`
  - `assezDePesees(pesees: readonly Pesee[], depuis: string): boolean`
  - `dernierChangement(ajustements: readonly AjustementCible[], o: ObjectifPoids): string`
  - `decisionCible(e: { aujourdhui: string; profil: Profil; pesees: readonly Pesee[]; ajustements: readonly AjustementCible[] }): { ajustement: AjustementCible; poidsTendanceKg: number } | null`
  - `objectifProteines(p: Profil): number`
  - `arriveeEstimee(e: { aujourdhui: string; objectif: ObjectifPoids; poidsTendanceKg: number; penteKgSemaine: number | null; assez: boolean; rythmeEffectifKgSemaine: number }): string | null`

- [ ] **Step 1: Tests qui échouent** (`suivi.test.ts`, profil de test homme 35 ans, 180 cm, 90 kg, sédentaire)
  - `cibleDepart` : 0,25 → `kcal` = arrondi10(dépense − 275), `limiteeParMb` faux ; un rythme dont la cible passerait sous le MB → `kcal` = `plancherKcal`, `limiteeParMb` vrai, `rythmeEffectifKgSemaine` = (dépense − kcal) × 7 / 7700 ; `kcal` toujours multiple de 10.
  - `optionsRythme` : à 60 kg, 0,75 a `autorise` faux (> 0,6 kg) ; à 90 kg les trois sont autorisés.
  - `serieTendance` : une pesée → la série vaut ce poids chaque jour jusqu'à `jusquAu` ; pesées 90 (J0) et 88 (J10) → le jour J5 sert 89 en entrée (interpolation) et la tendance suit `t = t + 0,1 × (x − t)` ; deux pesées le même jour → la dernière du tableau compte ; trou de 30 jours sans erreur.
  - `penteKgSemaine` : tendance qui baisse exactement de 0,1 kg par jour → −0,7 ; moins de 2 points dans les 21 derniers jours → `null`.
  - `assezDePesees` : 3 pesées sur 14 jours → vrai ; 3 pesées sur 13 jours → faux ; 2 pesées sur 20 jours → faux ; pesées avant `depuis` ignorées.
  - `decisionCible` — un cas par issue, rythme 0,5, cible manuelle 2 200 (au-dessus du plancher), départ 28 jours avant, pesées tous les 3 jours :
    - perte 0,2 kg/sem → `nouvelleKcal` 2 100, raison `lente` ;
    - prise de poids → `lente` (−100) ;
    - perte 0,5 → `dans_le_rythme`, inchangée ;
    - perte 0,9 → `rapide`, +100 ;
    - perte de 1,2 % du poids par semaine avec rythme 0,75 → `rapide` ;
    - lente mais cible − 100 < plancher → inchangée, raison `plancher` ;
    - poids de tendance qui remonte le plancher au-dessus de la cible → `nouvelleKcal` = plancher ;
    - dernier changement il y a 13 jours → `null` ; changement `manuel` il y a 10 jours → `null` ; décision `dans_le_rythme` il y a 7 jours (pas un changement) → décision rendue ;
    - 2 pesées seulement depuis le dernier changement → `null` ;
    - tendance ≤ poids visé (atteint) → `null` ; `objectif` du profil `maintien` (pause) → `null`.
  - `decisionCible` — simulation de 26 semaines (pesées quotidiennes synthétiques, alternant perte lente, rapide et prise ; on applique chaque décision au profil avant le lundi suivant) : jamais deux changements à moins de 14 jours, jamais une cible sous le plancher.
  - `objectifProteines` : visé 80 → 128 ; visé 50 → 90 ; visé 120 → 180 ; sans objectif, 90 kg → 108.
  - `arriveeEstimee` : 90 → 80 à 0,5 kg/sem sans assez de pesées → départ + 140 jours ; avec `assez` et une pente de −0,8 → aujourd'hui + 10 ÷ 0,8 × 7 jours (arrondi au jour) ; pente nulle ou positive avec `assez` → rythme prévu ; rythme effectif plus lent que le prévu → le plus lent des deux.
- [ ] **Step 2:** `npm test -w @cuisine/core -- suivi` → échec (module absent).
- [ ] **Step 3: Code**
  - `serieTendance` : entrées quotidiennes = pesée du jour, sinon interpolation linéaire entre les pesées voisines, après la dernière pesée sa valeur ; tendance initiale = première pesée ; valeurs arrondies à 0,01.
  - `penteKgSemaine` : régression linéaire (moindres carrés) des points de tendance datés dans `]jusquAu − 21, jusquAu]`, pente par jour × 7.
  - `decisionCible` : `null` si `!suiviActif`, si tendance ≤ `poidsViseKg`, si `ecartJours(dernierChangement, aujourdhui) < 14`, ou si `!assezDePesees(pesees, dernierChangement)`. Sinon `ancienne = besoinCalorique(profil).cible`, `plancher = plancherKcal({ ...profil, poidsKg: tendance })`, `p = −pente`, `r = rythme` :
    - `p > 1,5 r` ou `p > 0,01 × tendance` → `ancienne + 100`, `rapide` ;
    - `p < 0,5 r` → `ancienne − 100` si ≥ plancher (`lente`), sinon `max(ancienne, plancher)` (`plancher`) ;
    - sinon `max(ancienne, plancher)`, `dans_le_rythme`.
  - `dernierChangement` : max(`dateDepart`, date du dernier ajustement dont `nouvelleKcal ≠ ancienneKcal` ou raison `depart` / `manuel`).
- [ ] **Step 4:** `npm test -w @cuisine/core`, `npm run typecheck` → vert.
- [ ] **Step 5: Commit** `feat(cœur): objectif de poids, tendance, pente et cible adaptative`

---

### Task 2: Cœur — bilan de la semaine, conseils et vue de Progrès

**Files:**
- Create: `packages/core/src/bilan.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/bilan.test.ts`

**Interfaces:**
- Consumes: T1 (types, `serieTendance`, `penteKgSemaine`, `assezDePesees`, `decisionCible`, `dernierChangement`, `cibleDepart`, `plancherKcal`, `objectifProteines`, `arriveeEstimee`, `suiviActif`).
- Produces:
  - `interface EntreeSuivi { profil: Profil; jours: readonly { date: string; plan: PlanJour }[]; pesees: readonly Pesee[]; fringales: readonly Fringale[]; ecarts: readonly Ecart[]; ajustements: readonly AjustementCible[] }`
  - `debutSemaine(date: string): string` — le lundi de la semaine de `date`
  - `type CodeConseil = 'fringales_soir' | 'fringales_apres_midi' | 'fringales_matin' | 'ecarts' | 'proteines' | 'creneau_saute' | 'pesee_ancienne' | 'perte_rapide' | 'encouragement'`
  - `interface Conseil { code: CodeConseil; creneau?: Creneau; motif?: 'poids' | 'repas' | 'proteines'; valeur?: number }`
  - `interface BilanSemaine { du: string; au: string; partiel: boolean; poids: { debutKg: number; finKg: number; ecartKg: number } | null; repas: { commePrevu: number; mangesAilleurs: number; desactives: number }; ecarts: Record<TailleEcart, number>; fringales: { jours: number } & Record<MomentFringale, number>; proteines: { moyenneG: number; joursAtteints: number; jours: number }; fibresMoyenneG: number; cible: AjustementCible | null; conseils: Conseil[] }`
  - `bilanSemaine(e: EntreeSuivi, du: string, aujourdhui: string): BilanSemaine`
  - `interface VueProgres { aujourdhui: string; objectif: (ObjectifPoids & { etat: 'actif' | 'pause' | 'atteint'; poidsActuelKg: number | null; perduKg: number; totalKg: number; pourcent: number; arriveeEstimee: string | null; rythmeEffectifKgSemaine: number }) | null; pesees: Pesee[]; tendance: Pesee[]; penteKgSemaine: number | null; cibleKcal: number; plancherKcal: number; ajustements: AjustementCible[]; prochainControle: string | null; objectifProteinesG: number; poidsActuelKg: number; optionsRythme: ReturnType<typeof optionsRythme>; bilanPrecedent: BilanSemaine | null; bilanEnCours: BilanSemaine }` — `poidsActuelKg` = tendance du jour, sinon poids du profil ; `optionsRythme` calculé au poids actuel (la feuille d'objectif n'a pas le profil complet)
  - `vueProgres(e: EntreeSuivi, aujourdhui: string): VueProgres`

- [ ] **Step 1: Tests qui échouent** (`bilan.test.ts`, jours construits avec des repas de statuts connus)
  - `debutSemaine('2026-12-21')` (lundi) → lui-même ; `'2026-12-27'` (dimanche) → `'2026-12-21'`.
  - `bilanSemaine` : 2 repas `mange`, 1 `mange_ailleurs`, 1 `desactive` → `repas` = `{ commePrevu: 2, mangesAilleurs: 1, desactives: 1 }` ; protéines = somme des repas `mange` par jour, moyenne sur les jours écoulés qui ont au moins un repas, jour atteint si ≥ `objectifProteines(profil)` ; écarts et fringales comptés par taille et par moment ; `poids` = tendance du premier et du dernier jour de la semaine (null sans pesée) ; semaine en cours → `partiel` vrai et seuls les jours avant aujourd'hui comptent pour repas et protéines ; `cible` = l'ajustement daté dans la semaine dont la cible change, sinon null.
  - Conseils, dans l'ordre de priorité, au plus deux :
    - fringales le soir 3 jours → `fringales_soir` en premier ; soir 3 jours et après-midi 3 jours → ces deux, dans cet ordre ; matin 3 jours seul → `fringales_matin` ;
    - 3 écarts → `ecarts` ; protéines manquées 4 jours → `proteines` ;
    - dîner désactivé ou mangé ailleurs 3 fois → `{ code: 'creneau_saute', creneau: 'diner' }` ;
    - objectif actif et dernière pesée il y a 10 jours → `pesee_ancienne` ; sans objectif, jamais ;
    - ajustement `rapide` dans la semaine → `perte_rapide` ;
    - rien de tout ça → un seul `encouragement` : `motif: 'poids'` et `valeur` = kg perdus si le poids a baissé, sinon `motif: 'repas'` et `valeur` = repas comme prévu ;
    - jamais plus de deux conseils, jamais `encouragement` avec un autre.
  - `vueProgres` :
    - sans `objectifPoids` → `objectif` null, `bilanEnCours` présent ;
    - objectif actif → `perduKg` = départ − tendance du jour, `pourcent` borné 0–100, `etat` `actif` ;
    - tendance ≤ visé → `etat` `atteint` ;
    - profil `maintien` avec objectif → `etat` `pause` ;
    - `bilanPrecedent` = semaine du lundi précédent, null si elle n'a ni repas ni pesée ;
    - `ajustements` du plus récent au plus ancien, 10 au plus ;
    - `prochainControle` = premier lundi ≥ demain et ≥ dernier changement + 14 jours, null sans objectif actif.
- [ ] **Step 2:** `npm test -w @cuisine/core -- bilan` → échec.
- [ ] **Step 3: Code** — conseils par règles fixes dans l'ordre du §6.5 : chaque règle rend un `Conseil` ou rien, on garde les deux premiers, et `encouragement` seulement si aucune autre règle ne s'applique.
- [ ] **Step 4:** `npm test -w @cuisine/core`, `npm run typecheck` → vert.
- [ ] **Step 5: Commit** `feat(cœur): bilan de la semaine, conseils et vue de Progrès`

---

### Task 3: Cœur — protéines et plats plaisir dans le planificateur

**Files:**
- Modify: `packages/core/src/satiete.ts`, `packages/core/src/planificateur.ts`
- Test: `packages/core/test/satiete.test.ts`, `packages/core/test/planificateur.test.ts`, `packages/core/test/acceptation.test.ts`

**Interfaces:**
- Consumes: les recettes `plaisir` de T4 (acceptation seulement).
- Produces:
  - `objectifsJour(repas: readonly RepasPlanifie[], proteinesMinG: number)` (le second paramètre était le poids) ; tous les appelants passent `ctx.objectifProteinesG ?? 1.2 × profil.poidsKg`.
  - `ContextePlan.objectifProteinesG?: number` et `ContextePlan.prioriteProteines?: boolean`.
  - `estPlaisir(r: Recette): boolean` ; constantes `BONUS_PLAISIR`, `POIDS_PROTEINES`, `PLAISIR_MAX_7_JOURS = 3`.

- [ ] **Step 1: Tests qui échouent**
  - `satiete.test.ts` : `objectifsJour(repas, 100)` vrai à 100 g, faux à 99 g.
  - `planificateur.test.ts` (fixtures existantes plus deux recettes `plaisir` de dîner) :
    - plaisir planifié la veille (historique) → aucun plaisir ce jour, même au niveau de variété relâché ;
    - plaisir au lendemain (`lendemain`) → aucun ce jour ;
    - jamais deux plaisirs le même jour ;
    - 3 plaisirs (`PLAISIR_MAX_7_JOURS`) dans les 6 jours précédents → aucun ;
    - aucun plaisir dans les 6 jours précédents → le plaisir reçoit `BONUS_PLAISIR` (avec un catalogue où il est à égalité, il est choisi).
  - `planificateur.test.ts` : `prioriteProteines` vrai et `objectifProteinesG` 150 → somme des protéines du jour ≥ celle du même jour sans priorité (même graine), écart à la cible du jour toujours dans la tolérance.
  - `acceptation.test.ts`, nouveau cas `A-perte` = PROFIL_A avec `objectif: 'perte'` et `objectifPoids` (visé 72 kg, rythme 0,5), 28 jours, même graine :
    - avec `objectifProteinesG = objectifProteines(profil)` et `prioriteProteines` vrai, la moyenne des protéines par jour ≥ 1,10 × celle du même cas sans ces deux champs ;
    - repas manquants (`aucune_recette:`) pas plus nombreux ;
    - `planifierSemaine` avec `budgetSemaineEur` 60 : pas d'avertissement `budget_semaine_depasse` de plus ;
    - plats plaisir : moyenne par semaine entre 1 et 3, jamais deux jours de suite, jamais deux le même jour.
- [ ] **Step 2:** `npm test -w @cuisine/core` → ces tests échouent.
- [ ] **Step 3: Code**
  - `compatible()` : refuse un candidat plaisir si un repas plaisir actif est daté de la veille, du jour (imposés, choix) ou du lendemain (`lendemain`, `futurs`), ou si l'historique compte déjà `PLAISIR_MAX_7_JOURS` plaisirs actifs dans les 6 jours précédents ; règle appliquée à tous les niveaux, comme le plancher de variété.
  - `candidats()` : + `BONUS_PLAISIR` pour une recette plaisir quand l'historique n'a aucun plaisir actif dans les 6 jours précédents ; si `prioriteProteines`, + `POIDS_PROTEINES × borne01(protéines du repas ÷ (objectifProteinesG × cible du créneau ÷ cible du jour))`. La cible du jour est passée à `candidats`.
  - `completerSatiete` : `objectifsJour(…, ctx.objectifProteinesG ?? 1.2 * ctx.profil.poidsKg)`.
  - Réglez `BONUS_PLAISIR` et `POIDS_PROTEINES` sur le test d'acceptation ; notez les valeurs retenues et les moyennes obtenues dans le commentaire des constantes.
- [ ] **Step 4:** `npm test -w @cuisine/core`, `npm run typecheck` → vert (les anciens tests d'acceptation aussi).
- [ ] **Step 5: Commit** `feat(cœur): priorité aux protéines pendant la perte, plats plaisir espacés`

---

### Task 4: Données — plats plaisir

**Files:**
- Modify: `data/recettes/plats.json`, `data/ingredients.json`, `packages/core/src/validation.ts`, `scripts/generer-seed.ts` (`VERSION_DONNEES`)
- Create: migrations générées `supabase/migrations/20261221100100_donnees_*_v3.sql` (par `npm run donnees:seed`)
- Test: `packages/core/test/validation.test.ts`

**Interfaces:**
- Produces: au moins 7 recettes avec l'étiquette `plaisir`, dont ces trois identifiants : `plat-steak-a-cheval-frites`, `plat-tartare-boeuf-frites-salade`, `plat-steak-frites-salade`. Les autres : poulet-frites, kebab maison au poulet (pain pita), croque-monsieur et salade, pizza express sur pain pita. Pas de fish and chips : le catalogue n'a aucun poisson.

- [ ] **Step 1: Tests qui échouent** (`validation.test.ts`) — une recette `plaisir` est refusée avec un message par règle : 5 étapes ; préparation 11 min ; total 31 min ; 9 lignes ; `portionsMax` 2 ; matériel hors `four`, `airfryer`, `plaques`, `micro_ondes`. Une recette non plaisir avec 9 lignes reste acceptée.
- [ ] **Step 2:** `npm test -w @cuisine/core -- validation` → échec.
- [ ] **Step 3: Code et données**
  - `validerRecette` : règles ci-dessus quand `etiquettes` contient `plaisir`.
  - Ingrédients ajoutés, avec un code Ciqual de `data/ciqual-extrait.json` : `frites_four` (4044, « Frites surgelées pour le four »), `jambon_blanc_degraisse` (28906), `capres` (11040, facultatif). Prix et conditionnement réalistes, comme les ingrédients voisins.
  - Recettes, versions saines (§6.8) : bœuf haché 5 % (`boeuf_hache_5`) ; frites au four ou à l'airfryer ; une portion de légumes ou de salade (≥ 100 g) ; sauce allégée (yaourt ou fromage blanc, moutarde). Le tartare : `boeuf_hache_5` cru, moutarde, cornichons, échalote ou oignon, câpres si ajoutées, `conservationJours` 0, et une étape qui dit « bœuf haché frais acheté le jour même ».
  - Toutes : `portionsMax` 1 ; dîner (et déjeuner si le temps le permet) ; kcal à facteur 1 dans la bande du créneau ; étapes sans quantité.
  - `VERSION_DONNEES = { horodatage: '20261221100100', suffixe: '_v3' }`, puis `npm run donnees:seed`.
- [ ] **Step 4:** `npm run donnees:valider`, `npm test`, `npm run typecheck` → vert.
- [ ] **Step 5: Commit** `feat(données): plats plaisir en version saine (steak à cheval, tartare, steak-frites…)`

---

### Task 5: Base — tables du suivi, chargement, enregistrement, export

**Files:**
- Create: `supabase/migrations/20261221100000_suivi.sql`
- Test: `packages/serveur/test/schema.test.ts`, `packages/serveur/test/rpc.test.ts`

**Interfaces:**
- Produces (SQL) :
  - Tables. Chacune a `utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade`, la RLS propriétaire (même forme que `retour`), les droits de `20261207100000_droits_api.sql`, et rien pour `anon`.
    - `pesee` : clé `(utilisateur_id, date)` ; `poids_kg numeric not null check (poids_kg between 30 and 300)`.
    - `fringale` : clé `(utilisateur_id, date)` ; `moments text[] not null check (moments <@ array['matin','apres_midi','soir'])`.
    - `ecart` : clé `(utilisateur_id, id)` ; `id text` ; `date date not null` ; `taille text not null check (taille in ('petit','moyen','gros'))`.
    - `ajustement_cible` : `id bigint generated always as identity primary key` ; `date` ; `ancienne_kcal` et `nouvelle_kcal` (int) ; `raison` (check sur les six raisons de T1) ; `pente_kg_semaine numeric null` ; `rythme_kg_semaine numeric not null`.
  - `create or replace` de `charger_etat` (même signature, mêmes contrôles d'accès), avec en plus :
    - `pesees` : toutes, triées par date ;
    - `ajustementsCible` : toutes, triées par date puis id ;
    - `fringales` et `ecarts` : `date >= p_du`.
    Les clés JSON sont celles des types de T1.
  - `create or replace` de `enregistrer_etat`, qui accepte en plus :
    - `pesees` : upsert par date ;
    - `peseesSupprimees` : liste de dates ;
    - `fringales` : upsert par date ;
    - `ecarts` : upsert par id ;
    - `ecartsSupprimes` : liste d'ids ;
    - `ajustementsCible` : insertion.
    Chaque clé absente vaut `[]` : la fonction déjà déployée continue de marcher.
  - `create or replace` de `exporter_donnees`, avec en plus `pesees`, `fringales`, `ecarts` et `ajustementsCible`.

- [ ] **Step 1: Tests qui échouent**
  - `schema.test.ts` : les quatre tables ont la RLS ; un utilisateur ne lit ni n'écrit les lignes d'un autre ; `anon` n'a aucun droit ; supprimer l'utilisateur supprime ses lignes ; les contraintes refusent un poids de 29 kg, un moment `nuit` et une taille `enorme`.
  - `rpc.test.ts` :
    - aller-retour complet `enregistrer_etat` puis `charger_etat` des quatre listes ;
    - upsert d'une pesée du même jour (la dernière remplace) ; suppression par date et par id ;
    - fringale et écart datés avant `p_du` absents, pesée ancienne présente ;
    - écritures sans les nouvelles clés (forme de l'ancienne fonction) toujours acceptées ;
    - `service_role` avec `p_utilisateur` ;
    - `exporter_donnees` contient les quatre listes.
- [ ] **Step 2:** `npm test -w @cuisine/serveur -- schema rpc` → échec.
- [ ] **Step 3:** écrire la migration (reprendre le corps actuel des trois fonctions depuis `20261202100200_rpc.sql` et n'ajouter que les nouvelles parties).
- [ ] **Step 4:** `npm test -w @cuisine/serveur`, `npm run typecheck` → vert.
- [ ] **Step 5: Commit** `feat(base): tables pesée, fringale, écart, ajustement de cible ; RPC et export étendus`

---

### Task 6: Serveur — état, actions du suivi, contrôle du lundi

**Files:**
- Modify: `packages/serveur/src/etat.ts`, `differences.ts`, `cas-plan.ts` (`contexte`), `cas-reglages.ts`, `http.ts`, `index.ts`
- Create: `packages/serveur/src/cas-suivi.ts`
- Test: `packages/serveur/test/suivi.test.ts` (nouveau), `differences.test.ts`, `reglages.test.ts`, `http.test.ts`, `taches.test.ts`

**Interfaces:**
- Consumes: T1, T2, T3 (`ContextePlan.objectifProteinesG`, `prioriteProteines`), T5 (SQL).
- Produces:
  - `EtatUtilisateur` reçoit `pesees: Pesee[]`, `fringales: Fringale[]`, `ecarts: Ecart[]` et `ajustementsCible: AjustementCible[]`. `Ecritures` reçoit `pesees`, `peseesSupprimees: string[]`, `fringales`, `ecarts`, `ecartsSupprimes: string[]` et `ajustementsCible` ; `aEcrire` en tient compte.
  - `completerEtat(e: EtatUtilisateur | null): EtatUtilisateur | null` (etat.ts) : listes absentes → `[]`. Appelée sur chaque état chargé.
  - `interface SuiviJour { aujourdhui: string; fringales: Fringale[]; ecarts: Ecart[]; objectifProteinesG: number }` : fringales d'aujourd'hui et d'hier, écarts d'aujourd'hui.
  - `vueSuivi(etat: EtatUtilisateur, aujourdhui: string): { suivi: SuiviJour; progres: VueProgres }`.
  - cas-suivi.ts, chaque fonction rend un `Resultat` :
    - `enregistrerPesee(etat, aujourdhui, date, poidsKg: number | null)` ;
    - `repondreFringale(etat, aujourdhui, date, moments)` ;
    - `ajouterEcart(etat, aujourdhui, taille)` ;
    - `annulerEcart(etat, aujourdhui, id)` ;
    - `fixerObjectif(etat, ref, aujourdhui, o: { poidsViseKg: number; rythmeKgSemaine: RythmePerte }, rng, fabriqueRng?)` ;
    - `terminerObjectif(etat, ref, aujourdhui, rng, fabriqueRng?)` ;
    - `controlerCible(etat, ref, aujourdhui, rng, fabriqueRng?)`.
  - Actions HTTP (corps validé dans `lireAction`, `requete_invalide` sinon) :
    - `{ action: 'pesee', date, poidsKg: number | null }` ;
    - `{ action: 'fringale', date, moments }` ;
    - `{ action: 'ecart', taille }` ;
    - `{ action: 'ecart_annuler', id }` ;
    - `{ action: 'objectif', poidsViseKg, rythmeKgSemaine }` ;
    - `{ action: 'objectif_fin' }`.
    Chaque réponse de plan (`repondre`, toutes actions) devient `{ jours, avertissements, achatsEnPlus, suivi, progres }`.

- [ ] **Step 1: Tests qui échouent**
  - `differences.test.ts` :
    - pesée ajoutée, modifiée ou supprimée → `pesees` / `peseesSupprimees` ;
    - écart ajouté ou annulé → `ecarts` / `ecartsSupprimes` ;
    - ajustement ajouté → `ajustementsCible` (les nouveaux seulement) ;
    - rien de changé → `aEcrire` faux.
  - `suivi.test.ts`, règles de chaque action :
    - pesée : aujourd'hui et J−6 acceptés ; J−7 → `jour_passe` ; demain → `requete_invalide` ; 29,9 et 300,1 kg refusés ; 72,46 → 72,5 ; `null` supprime ; deux pesées le même jour → une seule ligne.
    - fringale : aujourd'hui et hier acceptés ; avant-hier → `jour_passe` ; moment inconnu → `requete_invalide` ; `[]` enregistré tel quel (réponse « Non »).
    - écart : id `AAAA-MM-JJ:n` unique dans le jour ; annuler un écart d'hier → `jour_passe` ; id inconnu → `repas_absent` ; aucune replanification (jours inchangés).
    - objectif :
      - à la création : `profil.objectif` passe à `perte` ; `poidsDepartKg` = la pesée la plus récente des 7 derniers jours, sinon le poids du profil ; `dateDepart` = aujourd'hui ; `cibleManuelleKcal` = `cibleDepart({ ...profil, poidsKg: poidsDepartKg }, rythme).kcal` (même calcul que `progres.optionsRythme`) ; ajustement `depart` ajouté ; jours non approvisionnés replanifiés.
      - visé ≥ poids de départ → `requete_invalide` ; rythme autre que les trois → `requete_invalide` ; rythme non `autorise` (> 1 % du poids) → `requete_invalide`.
      - modification du seul poids visé : départ et cible inchangés, aucun ajustement.
      - modification du rythme : cible recalculée, ajustement `depart`.
    - `terminerObjectif` : `objectif` passe à `maintien`, `objectifPoids` et `cibleManuelleKcal` sont retirés, la cible redevient le calcul, replanification.
    - `controlerCible` :
      - un mardi : rien ;
      - un lundi sans assez de pesées : rien n'est écrit ;
      - un lundi avec une décision `lente` : `cibleManuelleKcal` − 100, `poidsKg` = tendance arrondie à 0,1, ajustement ajouté, jours non approvisionnés replanifiés, jours approvisionnés inchangés ;
      - décision `dans_le_rythme` : ajustement ajouté, `poidsKg` mis à jour, jours inchangés ;
      - deuxième appel le même lundi : aucun nouvel ajustement.
  - `reglages.test.ts` :
    - saisie sans `objectifPoids` (ancienne appli) → l'objectif enregistré est conservé ; saisie avec un autre `objectifPoids` → ignoré ;
    - objectif actif et `cibleManuelleKcal` changée → ajustement `manuel` ;
    - sans objectif → aucun ajustement.
  - `http.test.ts` :
    - chaque nouvelle action, corps valide (200 avec `suivi` et `progres`) et corps invalide (400) ;
    - `assurer` renvoie `suivi.objectifProteinesG` et `progres.bilanEnCours` ;
    - état chargé sans les nouvelles listes (ancienne migration) → `completerEtat`, 200.
  - `taches.test.ts` :
    - tâche `nuit` un lundi à 02:00 UTC → `controlerCible` est appliqué avant l'horizon (ajustement écrit) ;
    - la même nuit à 20:00 UTC (lundi soir) → rien de plus ;
    - dimanche 20:00 UTC → rien.
- [ ] **Step 2:** `npm test -w @cuisine/serveur` → ces tests échouent.
- [ ] **Step 3: Code**
  - `contexte()` : `objectifProteinesG: objectifProteines(profil)`, `prioriteProteines: suiviActif(profil)`.
  - `appliquerReglages` : `objectifPoids` repris de l'état enregistré (jamais de la saisie) ; un nouvel état part avec les quatre listes vides ; ajustement `manuel` quand `suiviActif` et que `besoinCalorique(...).cible` change par la cible manuelle.
  - Objectif, fin d'objectif et changement de cible : `recalculerApresReglages(…, ['cibles'], …)` puis `assurerHorizon`, comme `appliquerReglages`.
  - `controlerCible` ne s'applique que si `jourSemaine(aujourdhui) === 1` et qu'aucun ajustement d'une raison hebdomadaire (`lente`, `plancher`, `dans_le_rythme`, `rapide`) n'est daté d'aujourd'hui.
  - `assurerPour(…, 'nuit')` : `controlerCible` sur l'état figé, à la date locale du jour, avant `assurerHorizon`.
  - `index.ts` exporte les nouveaux types ; `npm run fonctions:construire` passe.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run fonctions:construire` → vert.
- [ ] **Step 5: Commit** `feat(serveur): pesées, fringales, écarts, objectif, contrôle du lundi et vue de Progrès`

---

### Task 7: Appli — contrat, onglet Progrès et courbe

**Files:**
- Modify: `packages/appli/src/api.ts`, `cache.ts`, `affichage.ts`, `App.tsx`, `composants/Navigation.tsx`, `composants/Icones.tsx`
- Create: `packages/appli/src/ecrans/Progres.tsx`, `composants/CourbePoids.tsx`, `composants/FeuillePesee.tsx`, `composants/FeuilleObjectif.tsx`, `styles/progres.css`
- Test: `packages/appli/test/progres.test.tsx`, `affichage.test.ts`, `dernierEtat.test.ts`, `app.test.tsx`

**Interfaces:**
- Consumes: T6 (actions, `SuiviJour`, `VueProgres` via `@cuisine/serveur` et `@cuisine/core`, en types seulement).
- Produces:
  - `ActionCuisine` couvre les six actions de T6 ; `ReponsePlan.suivi?: SuiviJour` et `ReponsePlan.progres?: VueProgres`, facultatifs (plans gardés d'avant).
  - `type Onglet = 'progres' | 'aujourdhui' | 'recettes' | 'courses' | 'reglages'`. L'appli s'ouvre sur `progres`, sauf si l'URL porte `jour=` (notification du matin) : elle s'ouvre alors sur `aujourdhui`.
  - `FeuilleObjectif({ progres, surPlan, surFermer }: { progres: VueProgres; surPlan: (r: ReponsePlan) => void; surFermer: () => void })` : rythmes et cibles lus dans `progres.optionsRythme` ; réutilisée par Réglages (T8).
  - Phrases dans affichage.ts :
    - `phraseAjustement(a: AjustementCible): string` ;
    - `phraseConseil(c: Conseil): string` ;
    - `arriveeTexte(date: string): string` (« ≈ début mai », « ≈ mi-mai », « ≈ fin mai » : jours 1–10, 11–20, 21+) ;
    - `poidsTexte(kg)` (« 82,4 kg »).

- [ ] **Step 1: Tests qui échouent**
  - `affichage.test.ts` :
    - `phraseAjustement` : une phrase par raison, avec la pente arrondie à 0,1 (« Tu perds ≈ 0,2 kg par semaine pour 0,5 prévu : cible baissée de 100 kcal. », « … déjà à ton plancher : cible inchangée. », `manuel`, `depart`) ;
    - `phraseConseil` : une phrase par code, sans « tu dois » ;
    - `arriveeTexte('2027-05-15')` → « ≈ mi-mai ».
  - `dernierEtat.test.ts` : un plan gardé sans `suivi` ni `progres` est relu ; un `progres` de forme inattendue est ignoré, et le plan reste.
  - `progres.test.tsx` :
    - sans objectif → carte « Fixe ton objectif », ni barre ni bilan ;
    - avec objectif → « ≈ −X kg sur Y kg », barre à `pourcent`, arrivée estimée, cible, phrase du dernier ajustement, mention « Repères généraux, pas un avis médical. » ;
    - « Me peser » → champ kg (clavier décimal, virgule acceptée) et le conseil « Le matin, à jeun, une fois par semaine suffit. » ; 29 refusé localement, 72,4 envoie `{ action: 'pesee', date: aujourd'hui, poidsKg: 72.4 }` en deux tapotements au plus après la saisie ;
    - hors ligne → « Il faut du réseau pour ça », rien n'est envoyé ;
    - pesée des 7 derniers jours : corriger, supprimer (`poidsKg: null`) ;
    - feuille d'objectif : rythmes de `optionsRythme`, 0,5 par défaut, rythme non autorisé désactivé, mention « limité par ton métabolisme de base » ; cible actuelle → cible proposée avant d'enregistrer ; envoie `objectif` ;
    - objectif atteint → félicitations et bouton « Passer en maintien » (`objectif_fin`) ;
    - bilan : la semaine écoulée (si présente) se déplie, la semaine en cours est marquée partielle ; au plus deux conseils ;
    - en tête, le résumé du jour (kcal et prochain repas) ouvre Aujourd'hui.
  - `CourbePoids` (dans `progres.test.tsx`) : un point par pesée, une ligne de tendance, la ligne pointillée du rythme prévu depuis le départ ; 8 semaines par défaut, « Tout » affiche toute la période ; aucune pesée → pas de SVG.
  - `app.test.tsx` : ouverture sur Progrès ; ouverture avec `?jour=2026-12-21` → Aujourd'hui ; la barre a 5 onglets dans l'ordre Progrès, Aujourd'hui, Recettes, Courses, Réglages.
- [ ] **Step 2:** `npm test -w @cuisine/appli` → échec.
- [ ] **Step 3: Code** — courbe en SVG maison, aux couleurs du thème, axes en kg et en dates courtes. Les envois passent par `appelerCuisine` et leur réponse par `surPlan`, comme les autres actions (le plan et Progrès se mettent à jour ensemble et sont gardés hors ligne).
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run build -w @cuisine/appli`, `npm run e2e -w @cuisine/appli` → vert.
- [ ] **Step 5: Commit** `feat(appli): onglet Progrès (objectif, pesées, courbe, cible, bilan)`

---

### Task 8: Appli — fringale, « J'ai craqué », protéines, objectif dans Réglages et au premier lancement, filtre Plaisir

**Files:**
- Modify: `packages/appli/src/ecrans/Aujourdhui.tsx`, `ecrans/Reglages.tsx`, `ecrans/PremierLancement.tsx`, `ecrans/Recettes.tsx`, `bibliotheque.ts`
- Create: `packages/appli/src/composants/QuestionFringale.tsx`, `composants/FeuilleEcart.tsx`, `styles/suivi-jour.css`
- Test: `packages/appli/test/aujourdhui.test.tsx`, `reglages.test.tsx`, `premierLancement.test.tsx`, `recettes.test.tsx`

**Interfaces:**
- Consumes: T7 (`ActionCuisine`, `ReponsePlan.suivi`, `FeuilleObjectif`).

- [ ] **Step 1: Tests qui échouent**
  - `aujourdhui.test.tsx` :
    - résumé « Protéines ≈ 112 / 144 g » avec `suivi.objectifProteinesG` ; sans `suivi`, l'affichage actuel ;
    - question « Fringale aujourd'hui ? » affichée à partir de l'heure du dîner si aujourd'hui est sans réponse ; avant le dîner, la question d'hier s'il n'y a pas de réponse (« Fringale hier ? ») ;
    - Matin, Après-midi et Soir se cochent à plusieurs ; « Non » envoie `moments: []` ;
    - une fois répondue, la question devient une ligne avec « Modifier » ;
    - « J'ai craqué » → feuille Petit (≈ 200 kcal), Moyen (≈ 500 kcal), Gros (≈ 1 000 kcal), chacune avec un exemple ; un tapotement envoie `ecart` ; ensuite, message « Pas de souci : on reprend au prochain repas, rien à compenser. » ;
    - les kcal des écarts du jour s'ajoutent au total du jour ; « Annuler » envoie `ecart_annuler` ;
    - hors ligne → « Il faut du réseau pour ça ».
  - `reglages.test.tsx` : `Reglages` reçoit `progres?: VueProgres` (App passe `plan.progres`) ; section « Objectif » en tête :
    - avec objectif : visé, rythme et départ, bouton « Modifier » (ouvre `FeuilleObjectif`) ;
    - sans objectif : « Fixer un objectif » ;
    - enregistrer les réglages n'envoie jamais `objectifPoids`.
  - `premierLancement.test.tsx` : avec l'objectif de profil « perte », une étape « Ton objectif » après le profil (poids visé, rythmes de `optionsRythme` calculés sur le profil saisi, « Plus tard ») ; « Terminer » envoie `reglages` puis `objectif` ; si `objectif` échoue, le plan s'affiche quand même ; avec « maintien », pas d'étape.
  - `recettes.test.tsx` : filtre « Plaisir » ; la puce « Plaisir » apparaît sur les fiches.
- [ ] **Step 2:** `npm test -w @cuisine/appli` → échec.
- [ ] **Step 3: Code** — libellé `plaisir: 'Plaisir'` dans `bibliotheque.ts` ; exemples d'écarts (petit : une viennoiserie ; moyen : un burger ; gros : une pizza entière, apéritif compris) ; un drapeau `enCours` par geste, comme les actions existantes.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run build -w @cuisine/appli`, `npm run e2e -w @cuisine/appli` → vert.
- [ ] **Step 5: Commit** `feat(appli): fringale du soir, « J'ai craqué », objectif protéines, objectif dans Réglages et au premier lancement, filtre Plaisir`

---

### Task 9 (orchestrateur): simulations, relecture, déploiement

- [ ] Simulation sur 4 semaines du profil réel (scratchpad, hors dépôt), à partir de l'état sauvegardé, avec un objectif à 0,5 kg/sem :
  - protéines moyennes ≥ +10 % par rapport au planificateur de `main` ;
  - pas de repas manquant de plus, pas de dépassement du budget de la semaine ;
  - plats plaisir entre 1 et 3 par semaine, jamais deux jours de suite.
  Si un critère n'est pas tenu : régler les constantes de T3 et refaire le test d'acceptation.
- [ ] Relecture de toute la branche (superpowers:requesting-code-review), corrections, puis `npm test`, typecheck, build, e2e, `fonctions:construire`.
- [ ] Déploiement :
  1. appliquer `20261221100000_suivi.sql` et les migrations de données v3 par l'API de gestion ;
  2. vérifier la RLS des quatre tables par une insertion annulée ;
  3. déployer la fonction `cuisine` ;
  4. relancer les conseillers de sécurité.
- [ ] Fusion dans `main` et push : **seulement avec l'accord explicite de l'utilisateur**. Puis vérifier le déploiement Vercel. Mettre à jour le registre `.superpowers/sdd/…/progress.md`.
