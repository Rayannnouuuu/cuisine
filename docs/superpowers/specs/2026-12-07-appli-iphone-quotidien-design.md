# Appli iPhone, le quotidien (plan 3) — conception

*Date : 07/12/2026 · Statut : relu, à valider par l'utilisateur · S'appuie sur le cahier des charges `docs/superpowers/specs/2026-11-30-cahier-des-charges-idees-repas-design.md`, qui fait autorité (§3, §4, §9.1, §9.2, §10, §12), et sur le serveur livré par le plan 2.*

## 1. Intention

L'appli que l'utilisateur ouvre chaque jour sur son iPhone :
- la notification du matin ;
- le plan du jour en un coup d'œil ;
- « Autre chose » en un tapotement ;
- la recette ;
- la liste de courses en magasin, même sans réseau.

**But de fond (§1) :** limiter les fringales avec des repas rassasiants, dans les calories et le budget, sans réfléchir à quoi manger.

Le serveur (plan 2) fait déjà tous les calculs. L'appli affiche, déclenche les actions, et garde de quoi fonctionner hors connexion.

**Découpage, choisi le 07/12 :**
- **Plan 3, le quotidien (ce document).**
- **Plan 4, le reste de la V1 :**
  - bibliothèque de recettes, favoris et exclusions depuis la bibliothèque ;
  - réglages complets ;
  - correction des prix ;
  - export et suppression des données ;
  - page « À propos » (source Ciqual), « Comment sont calculés les chiffres ? ».

## 2. Objectifs, non-objectifs, anti-objectifs

### Objectifs du plan 3

1. **Deux corrections du cœur, reportées du plan 2** (`docs/superpowers/notes/2026-12-07-plan-2-decisions-et-reports.md`) :
   - **Collation plafonnée** (option A, choisie le 07/12) : dans le rééquilibrage d'un jour modifié, la cible de la collation ne dépasse jamais 1,5 fois sa part normale (≈ 414 kcal pour un besoin de 2 760). L'excédent est réparti sur les repas principaux actifs selon les règles du §5.2 (plafond de 45 %, accompagnement au besoin). La règle « pas d'accompagnement à la collation » reste.
   - **Reste orphelin :** un reste prévu un jour approvisionné, dont la cuisson est replanifiée par un changement de réglages, est détaché de son lot. Il reste en place comme repas autonome, comme pour la correction I-1 du plan 2.
   - **Les trois autres reports du plan 2 :**
     - **cibles des jours conservés :** inutiles tant que l'appli n'affiche pas de cible par repas ; reportées ;
     - **frontière des 14 jours :** ne touche que l'historique ; reportée ;
     - **« Réactiver »** (option A, choisie le 07/12) : voir l'objectif 1 bis.
   - **Étapes de recettes, choix du concepteur :** une quarantaine de recettes écrivent des quantités dans leurs étapes (« 300 ml d'eau »), qui ne suivraient pas la portion. Ces étapes sont réécrites sans quantité ; les quantités restent dans la liste d'ingrédients, mise à l'échelle.

     Les données de référence sont alors republiées : nouvelle migration de données générée, empreintes mises à jour, déploiement par `scripts/deploiement/`. Le cache de l'appli est invalidé par un marqueur de version.
1 bis. **« Réactiver » un repas** (option A, choisie le 07/12).
   - **Quand :** un repas « désactivé », « mangé ailleurs » ou « mangé » redevient « prévu », s'il est sur un jour à venir ou si son heure plus 60 minutes n'est pas encore passée aujourd'hui (§9.2).
   - **Effet :**
     - les ajustements du créneau sont retirés ;
     - la journée se rééquilibre comme après un changement de statut : portions recalculées, puis remplacement de ce qui sort de ±10 %. Le repas d'origine peut donc être remplacé par un équivalent ;
     - un repas passé reste refusé (`repas_non_modifiable`).
   - **Ce qu'il faut construire :** une évolution du cœur (`changerStatutRepas` accepte le retour à `prevu`), du serveur (action `statut` avec `prevu`) et un redéploiement de la fonction par `scripts/deploiement/`.
2. **Connexion** par e-mail et mot de passe, un seul compte, session gardée sur l'iPhone.
3. **Premier lancement guidé** (§4.1, §10 avertissement, §14 iPhone). Tout est préparé avec les valeurs par défaut du cahier des charges ; chaque étape se valide en un tapotement si les valeurs conviennent.
   - Avertissement médical (§10).
   - Profil : sexe, âge, taille, poids, activité, objectif. Le besoin calculé est affiché, avec la possibilité de saisir sa propre cible.
   - Budgets par repas, préremplis à 5 € (profil réel, §14), et budget du jour affiché.
   - Goûts et contraintes (§4.3), passables et modifiables plus tard :
     - régime ;
     - allergies, par familles d'ingrédients ;
     - aliments refusés et aimés ;
     - cuisines ;
     - temps maximal en semaine et le week-end ;
     - matériel ;
     - jours de déjeuner à emporter.
   - Heures de la notification et des repas, par défaut 07:30 / 12:30 / 16:30 / 19:30.
   - Installation sur l'écran d'accueil, expliquée pas à pas, puis autorisation des notifications.
4. **Écran « Aujourd'hui »** fidèle à la maquette Potager (`docs/design/potager/potager-aujourdhui.dc.html`) :
   - le résumé du jour : kcal, ≈ €, protéines, fibres, écart à la cible ;
   - le prochain repas en grand module, les autres en petits modules couleur ;
   - les jours suivants de l'horizon, accessibles en faisant défiler.
5. **Actions sur un repas**, en 3 tapotements au plus depuis l'ouverture (§10) :
   - **Autre chose ;**
   - **Mangé ;**
   - **Mangé ailleurs**, avec des kcal facultatives ;
   - **Désactiver aujourd'hui ;**
   - **Réactiver** sur un repas qui n'est plus prévu et dont l'heure n'est pas passée ;
   - **J'aime / Je n'aime pas** (pouces dessinés : la charte exclut les emoji, §9.1).

   **Sur la journée :** « Régénérer ».

   **Retours du serveur :**
   - ses avertissements, traduits en phrases claires ;
   - les achats en plus d'un jour approvisionné.
6. **Fiche recette** (§4.5, maquette `potager-recette.dc.html`) :
   - les quantités mises à l'échelle de la portion ;
   - pour un plat en plusieurs portions : la quantité totale à cuisiner et le poids de chaque boîte ;
   - l'accompagnement dosé ;
   - le poids sec des protéines de soja (÷ 2,5) ;
   - des unités arrondies proprement, sans « 2,7 œufs » ;
   - les étapes, les temps, le matériel, les macros, le coût et les étiquettes.
7. **Liste de courses** (§4.6, critère 9) :
   - **Plage :** par défaut, du premier jour non approvisionné à la fin de l'horizon ; modifiable.
   - **Présentation :**
     - regroupement par rayon ;
     - quantités et conditionnements lisibles ;
     - coût total estimé, avec l'explication « paquets entiers » ;
     - articles « placard » masqués par défaut, mais affichables.
   - **Coches :** enregistrées hors connexion puis synchronisées.
   - **« Courses faites »** ferme la liste.
8. **Notification du matin** (§4.7, critère 10) :
   - abonnement push enregistré côté serveur ;
   - affichage du titre et du résumé ;
   - un tapotement ouvre le jour concerné.
9. **Hors connexion** (§10) :
   - l'appli s'ouvre sans réseau ;
   - le dernier plan connu, les recettes de ce plan et la liste de courses sont consultables ;
   - une bannière discrète indique le mode hors ligne ;
   - les actions qui exigent le serveur, comme « Autre chose », sont désactivées avec une explication.
10. **Réglages minimum :** rouvrir les écrans du premier lancement pour modifier son profil, ses goûts, ses budgets et ses heures, puis enregistrer, ce qui recalcule selon le tableau du §4.4. Plus une déconnexion.
11. **Mise en ligne Vercel :**
    - seule l'appli construite est publiée, sans les fichiers du dépôt ;
    - chaque étape de travail a son adresse d'aperçu pour tester sur l'iPhone.

### Non-objectifs (plan 3)

Tout ce qui est en V2 (§11) et dans le plan 4 :
- génération par IA ;
- question « Fringale aujourd'hui ? » et rappel de collation ;
- écran « Ce que l'appli a compris de tes goûts » ;
- ajout manuel de recettes ;
- historique ;
- bibliothèque, correction des prix, export et suppression, page « À propos ».

Pas d'appli native, pas d'Android comme cible de test (§14).

### Anti-objectifs (échec même si « ça marche »)

- **Écran vide le matin** (§10) : si le réseau ou le serveur manque, l'appli montre le dernier plan connu.
- **Chiffres présentés comme exacts :** toute valeur de calories ou de coût est précédée de « ≈ ».
- **Plus de 3 tapotements** pour consulter le plan et remplacer un repas.
- **Une appli lourde, criarde ou chargée.** La charte Potager est sobre : ni ombre, ni filet, ni emoji, ni dégradé.
- **Un mode sombre bâclé ou des contrastes insuffisants** (WCAG AA dans les deux modes).
- **Des données de l'utilisateur ou un secret exposés** sur Vercel ou dans le code.

## 3. Contraintes

- **Plateforme :**
  - Safari sur iOS, appli ajoutée à l'écran d'accueil, iOS 16.4 ou plus pour les notifications ;
  - conçue pour un écran de 390 pt de large, utilisable sur ordinateur.
- **Particularités iOS à respecter :**
  - **Stockage séparé :** l'appli installée a un stockage distinct de Safari. Il faut donc se reconnecter dans l'appli installée.
  - **Lien magique impossible :** un lien reçu par e-mail s'ouvre dans Safari, pas dans l'appli. D'où la connexion par mot de passe.
  - **Notification :** la demande d'autorisation doit suivre un tapotement de l'utilisateur.
  - **Encoches :** les zones sûres (`safe-area-inset`) sont respectées.
- **Charte Potager (§9.1, maquettes `docs/design/potager/`) :**
  - police Plus Jakarta Sans, embarquée avec l'appli plutôt que chargée depuis Google, pour marcher hors connexion ;
  - modules arrondis à 22 px, couleur par repas, boutons en pilule d'au moins 44 px ;
  - pastilles de satiété avec un libellé (« Cale bien ») ;
  - le mode sombre suit l'iPhone ;
  - la taille de police système est respectée (texte en unités relatives).
- **Langue et formats :** français, euros, unités métriques ; dates et nombres au format `fr-FR`.
- **Performances (§10) :** écran du jour en moins de 2 s en 4G ; « Autre chose » en moins de 1 s, hors réseau lent.
- **Serveur existant** (`supabase/README.md`, projet `zqkiwacqihwqjsobofij`) :
  - **Actions :** `POST /functions/v1/cuisine` avec le jeton de l'utilisateur. Les actions sont `assurer`, `autre_chose`, `regenerer`, `statut`, `reglages`, `retour`, `courses` et `courses_faites`. Les réponses sont `{ jours, avertissements, achatsEnPlus }` ou `{ listeId, liste }`, et les erreurs `{ erreur, details }` (401, 409 `profil_absent` / `jour_passe` / `jour_hors_horizon` / `repas_absent` / `liste_absente` / `conflit`, 400 `requete_invalide` / `reglages_invalides`).
  - **Lectures directes,** protégées ligne par ligne :
    - les réglages enregistrés : table `profil`, colonnes `profil`, `preferences`, `reglages` ;
    - la référence : RPC `charger_reference`, qui renvoie les ingrédients, les recettes et les accompagnements ;
    - la clé publique de notification : RPC `cle_publique_vapid`.
  - **Écritures directes :**
    - coches de la liste : table `article_coche` ;
    - abonnement push : table `abonnement_push`.
  - **Clé :** la clé publiable `sb_publishable_…` est publique par nature et peut figurer dans le code. Aucune autre clé n'est côté client.
- **Le compte unique :**
  - la base refuse un second compte ;
  - **par défaut, Supabase exige la confirmation de l'adresse e-mail.** Le premier compte se crée donc dans Safari, puis on confirme l'e-mail et on se connecte dans l'appli installée ;
  - une fois le compte créé, l'utilisateur ferme les inscriptions dans le tableau de bord (`supabase/README.md`).
- **Qualité (§10) :**
  - tests unitaires des composants et des calculs d'affichage ;
  - tests de bout en bout du parcours quotidien sur un écran de téléphone, avec un serveur simulé ;
  - une liste de vérifications manuelles sur l'iPhone pour ce qu'un test automatique ne peut pas couvrir : installation, notification réelle, mode avion.
- **Sécurité :**
  - pas de secret dans le code ;
  - la session est gérée par Supabase Auth ;
  - les en-têtes de sécurité usuels côté Vercel : interdiction d'intégrer l'appli dans un cadre, et politique de contenu limitée au projet Supabase et à l'appli elle-même.

## 4. Approches envisagées

| | Approche | Avantages | Inconvénients |
|---|---|---|---|
| **A (retenue)** | React + TypeScript + Vite, appli web installable (service worker, manifeste), dans un nouveau paquet du dépôt | C'est le choix validé au cahier des charges (§9). Réutilise le planificateur pour l'affichage. Écosystème mûr pour le hors connexion et les tests. | Un peu plus lourde qu'une appli sans framework |
| B | Svelte | Appli plus légère | Sort du choix validé, sans gain visible pour l'utilisateur |
| C | Appli native iPhone | Intégration iOS maximale | Compte développeur Apple, App Store, autre langage : hors de propos pour un seul utilisateur |

Choix confirmés par l'utilisateur le 07/12 : l'approche A et le découpage en plans 3 et 4.

## 5. Ce qui est décidé

**Hébergement :**
- Vercel, déjà relié au dépôt (`https://cuisine-gamma.vercel.app`) ;
- publication automatique de `main`, et aperçus pour les autres branches ;
- un fichier `vercel.json` à la racine fixe la construction de l'appli seule, le dossier publié, la redirection de toutes les adresses vers l'appli (navigation côté client) et les en-têtes de sécurité.

**Aperçus et tests, choix du concepteur :**
- Les aperçus Vercel utilisent le seul projet Supabase et le vrai compte. Aucun second projet n'est créé.
- **Sur les aperçus,** dans Safari, se vérifient l'aspect et les actions.
- **Sur l'adresse principale, après chaque fusion,** se vérifient l'installation, les notifications et le mode avion.
- L'appli n'accepte l'abonnement aux notifications que depuis l'adresse principale. Un aperçu ne crée donc jamais d'abonnement en double.

**Connexion :** e-mail et mot de passe, par Supabase Auth.

**Collation :** plafond à 1,5 fois la part normale (option A).

**Actions :**
- **Mangé ailleurs :** les kcal sont facultatives.
- **Désactiver** concerne le jour concerné seulement. La désactivation permanente d'un repas relève des réglages (§5.2).

**Avertissements à traduire en phrases :**
- relâchements : variété, budget, calories ;
- `journee_allegee`, `journee_depassee`, `journee_hors_tolerance` ;
- `aucune_recette`, `repas_non_modifiable`, `reste_perdu`, `restes_replanifies` ;
- `portions_achetees_perdues`.

Un avertissement inconnu s'affiche sous une forme générique, sans faire planter l'écran.

## 6. Laissé au constructeur

- L'organisation du code de l'appli : routage, gestion d'état, cache. La stratégie de cache hors connexion doit tenir les anti-objectifs.
- La forme exacte des écrans qui n'ont pas de maquette : premier lancement, liste de courses, feuille d'actions d'un repas, réglages, installation. Ils suivent la charte, avec un `DESIGN.md` écrit en début de plan à partir des maquettes et du §9.1.
- Le rafraîchissement des données de référence (≈ 500 Ko, compressées à ≈ 80 Ko) : les mettre en cache et les recharger rarement.
- L'outillage de test : bibliothèque de composants, outil de bout en bout, simulation du serveur.
- Les libellés exacts, en français clair, au tutoiement comme dans le reste de l'appli.
