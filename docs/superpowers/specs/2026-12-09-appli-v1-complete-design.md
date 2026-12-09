# Plan 4 : finir la V1 de l'appli — conception

Date : 09/12/2026. Statut : à valider.
Cahier des charges : `docs/superpowers/specs/2026-11-30-cahier-des-charges-idees-repas-design.md` (§4.2, §4.3, §4.8, §10, §11 V1, critère 12).
Plan 3 (fait, en production) : `docs/superpowers/specs/2026-12-07-appli-iphone-quotidien-design.md`.

## 1. Intention

L'appli du quotidien tourne (plan 3). Le plan 4 ajoute ce qui manque à la V1 autour du quotidien, sans changer le
calcul des plans : choisir et écarter des recettes soi-même, régler tout ce que le serveur sait déjà régler, corriger
un prix qui ne colle pas, récupérer ou effacer ses données, et savoir d'où viennent les chiffres.

But de fond inchangé (§1) : limiter les fringales avec des repas rassasiants, dans les calories et le budget, sans
réfléchir à quoi manger. Rien ici ne doit rendre le quotidien plus lourd.

## 2. Objectifs, non-objectifs, anti-objectifs

### Objectifs
1. **Recettes (bibliothèque, §4.8).** Un 4ᵉ onglet « Recettes » dans la barre : Aujourd'hui, Recettes, Courses,
   Réglages.
   - Recherche par nom (sans tenir compte des accents ni de la casse).
   - Filtres : type de repas, temps total maximal, étiquette, « Favoris », « Exclues ».
   - La fiche d'une recette de la bibliothèque, à la portion de base (facteur 1), avec deux boutons : **Favori**
     (bascule favori / retrait du favori) et **Exclure**.
   - **« Ne plus exclure »** : une recette exclue reste visible dans le filtre « Exclues » et peut revenir
     (décision de l'utilisateur du 09/12, option A). Exclure demande une confirmation.
2. **Réglages complets.** En plus des sections du plan 3 (profil, budgets, goûts, temps, matériel, heures) :
   - **Répartition entre les repas** (§5.2) : la part de chaque repas en %, somme = 100, aucune part au-dessus de
     45 %. Une part à 0 désactive ce repas de façon permanente. L'écran affiche la somme en direct et refuse
     d'enregistrer si elle ne fait pas 100.
   - **Rythme de perte** (si l'objectif est « perdre ») : de 5 à 20 %, 15 % par défaut (§5.1).
   - **Restes** (§4.11) : activés ou non, portions par cuisson (2 à 4), conservation (1 à 3 jours).
   - **Variété** : nombre de jours avant de revoir un plat (au moins 1), et pour un favori.
   - **Budget courses par semaine** (§7), à la place des budgets par repas.
   - Le fuseau et l'horizon restent cachés (la semaine de courses décide de l'horizon, §7).
3. **Correction des prix (§4.2).**
   - Toucher un ingrédient dans une fiche recette ou dans la liste de courses ouvre « Je le paie plutôt… » : le prix
     dans l'unité de l'ingrédient (€/kg, €/L ou €/unité), avec le prix par défaut rappelé.
   - Le nouveau prix vaut pour les listes de courses et les **prochains** plans. Les repas déjà planifiés gardent leur
     coût estimé jusqu'à leur prochain recalcul ; l'écran le dit en une phrase.
   - Réglages › « Prix corrigés » : la liste des prix modifiés, chacun avec « Revenir au prix par défaut ».
4. **Mes données (§10, critère 12).** Dans Réglages :
   - **Exporter** : un fichier JSON complet (`exporter_donnees`), proposé par la feuille de partage d'iOS.
   - **Tout supprimer** : double confirmation (le second écran demande de taper « SUPPRIMER »), puis
     `supprimer_mes_donnees`, effacement de tous les caches locaux de l'appli, retour à l'écran de connexion.
5. **À propos.** Une page accessible depuis Réglages :
   - source nutritionnelle : « Anses. Table de composition nutritionnelle des aliments Ciqual 2025 » (citation
     obligatoire, voir `data/README.md`) ; prix moyens estimés pour la France fin 2026, corrigeables ;
   - « Comment sont calculés les chiffres ? » : besoin calorique (§5.1), répartition (§5.2), coût au prorata et liste
     en paquets entiers (§4.2), satiété (§5.4), pourquoi tout est précédé de « ≈ » ;
   - l'avertissement médical (§10) ; la version de l'appli.
6. **Petit correctif reporté du plan 3 :** le plafond de la collation ne doit jamais passer sous son plancher
   (`max = Math.max(max, min)` dans `packages/core/src/repartition.ts`).
7. **Budget et courses à la semaine** (demande de l'utilisateur du 09/12, détail au §7) : un seul budget « courses de
   la semaine » remplace les budgets par repas, la liste de courses couvre 7 jours, et le planificateur réutilise les
   paquets achetés dans la semaine.

### Non-objectifs
- Tout ce qui est en V2 (§11) : génération par IA, « Fringale aujourd'hui ? », rappel de collation, écran « Ce que
  l'appli a compris de tes goûts », ajout manuel de recettes, historique et indicateurs.
- Réutilisation des ingrédients entamés d'un jour à l'autre dans le calcul des coûts (évoquée puis abandonnée par
  l'utilisateur le 09/12).
- Choix du thème : l'appli reste en thème clair imposé (09/12).
- Recalcul des plans existants après une correction de prix.

### Anti-objectifs
- **Perdre des données par erreur** : aucune suppression ni exclusion sans confirmation ; l'exclusion est réversible.
- **Bloquer le quotidien** : les nouveaux écrans ne ralentissent pas l'ouverture de l'écran du jour, et rien de ce
  qui marchait hors connexion ne casse.
- **Chiffres présentés comme exacts** : « ≈ » partout, comme au plan 3.

## 3. Contraintes

- Toutes les contraintes globales du plan 3 restent valables (charte Potager, thème clair, cibles 44 px, police
  ≥ 16 px dans les champs, 320 px et 200 %, « ≈ », français, aucune dépendance de moins de 14 jours, aucun secret,
  seule la clé publiable dans le code).
- **Migrations :** une migration déjà appliquée n'est jamais modifiée ; tout changement de schéma passe par une
  nouvelle migration.
- **Hors connexion :** la bibliothèque se consulte hors ligne (référence en cache) ; favori, exclusion, prix,
  export et suppression exigent le réseau et le disent.
- **Compte unique** : rien ne change.

## 4. Approches

**Favoris et exclusions — retenue : les « retours » existants.** Le serveur gère déjà `favori`, `retrait_favori`
et `exclusion` par l'action `retour`, et en tient compte dans le score ; une exclusion recalcule déjà les jours à venir.
Pour « Ne plus exclure », on ajoute un type `retrait_exclusion` : cœur (`gout.ts` retire la recette des exclues),
serveur (listes de types acceptés), base (nouvelle migration qui élargit la contrainte `check` de `retour.type`),
puis redéploiement de la fonction. Écartée : une table « préférences de recettes » séparée, qui dupliquerait ce que
les retours font déjà.

**État favori / exclu dans l'appli — retenue : lecture de la table `retour`** (RLS : seulement ses lignes), en
rejouant les retours dans l'ordre (dernier favori / retrait l'emporte ; dernière exclusion / retrait l'emporte), mis
en cache pour le hors-ligne. Écartée : ajouter ces listes à chaque réponse de plan (alourdit toutes les réponses).

**Prix — retenue : écriture directe dans `prix_utilisateur`** (RLS déjà en place, `upsert` / `delete`), lue par le
serveur à chaque calcul. Écartée : une action serveur qui recalculerait les plans (hors périmètre, voir non-objectifs).

**Réglages — retenue : exposer les champs via l'action `reglages` existante.** Le serveur valide déjà la répartition,
les restes (portions, conservation), la variété et l'horizon. Trois contrôles manquent et sont ajoutés côté serveur
(`validerSaisie`, `packages/serveur/src/cas-reglages.ts`), puisque la fonction est redéployée de toute façon :
`deficitPct` entre 5 et 20 quand il est présent (aujourd'hui seulement borné en silence par le cœur),
`varieteJoursFavori` entier ≥ 1, `restes.actif` booléen.

**Export / suppression — retenue : RPC existantes** `exporter_donnees` et `supprimer_mes_donnees`.

## 5. Ce qui est décidé

- Onglet « Recettes » en 2ᵉ position ; l'ordre de la barre devient Aujourd'hui, Recettes, Courses, Réglages.
- « Ne plus exclure » : oui (option A).
- Exclusion : avec confirmation ; elle recalcule les jours à venir (comportement serveur existant).
- Prix corrigés : effet sur les listes et les prochains plans seulement.
- Suppression : double confirmation avec saisie de « SUPPRIMER ». Elle efface **aussi le compte** (cahier §10,
  critère 12 ; c'est ce que fait déjà `supprimer_mes_donnees`). Le second écran le dit : « Ton compte sera supprimé.
  Si les inscriptions sont fermées, il faudra les rouvrir dans Supabase pour en recréer un. »
- « Ne plus exclure » ne recalcule pas les jours déjà planifiés : la recette redevient simplement possible pour les
  prochains calculs. Le message le dit : « Elle pourra revenir dans tes prochains repas. »
- Prix corrigé : saisi dans l'unité de prix de l'ingrédient (`unitePrix` : €/kg, €/L ou €/unité, celle que lit
  `prixEffectif` dans `packages/core/src/nutrition.ts`), entre 0,01 € et 999,99 €, prix par défaut rappelé à côté.
  Les ingrédients « placard » se corrigent comme les autres. Dans la liste de courses, une ligne est un paquet entier,
  mais la correction porte sur le prix de l'ingrédient dans son unité. La liste étant recalculée à chaque demande
  (`packages/serveur/src/cas-courses.ts`), son coût estimé change tout de suite ; les coches restent.
- État favori / exclu : lecture de `retour` filtrée sur `favori`, `retrait_favori`, `exclusion`, `retrait_exclusion`,
  triée par `cree_le` puis `id` ; mis en cache (IndexedDB) et mis à jour après chaque action réussie.
- Ordre de déploiement : migration (qui ne fait qu'élargir la contrainte, sans effet sur la fonction en place), puis
  fonction, puis appli (fusion dans main). L'appli en production n'envoie jamais le nouveau type avant la fin.
- Le thème reste clair.

## 6. Laissé au constructeur

- La mise en page exacte des nouveaux écrans, dans la charte et à partir des composants existants (`DESIGN.md`).
- Le découpage de la fiche recette pour servir à la fois le plan du jour et la bibliothèque.
- La façon de proposer l'export sur iOS (feuille de partage avec fichier si disponible, sinon téléchargement).
- La liste des étiquettes proposées en filtre (tirées des recettes).
- Les textes de la page « À propos », fidèles au cahier des charges.
- Le déploiement : nouvelle migration et redéploiement de la fonction avec les scripts de `scripts/deploiement/`,
  puis fusion dans main avec l'accord de l'utilisateur.

## 7. Budget et courses à la semaine (ajout du 09/12)

### Constat (données réelles de l'utilisateur, 09/12)
- La liste du 09 au 12/12 coûte ≈ 60 € alors que ses repas valent ≈ 24,50 € au prorata : la différence vient des
  **paquets entiers**. Exemples : isolat de soja 10 € pour 8 g, pommes de terre 4,50 € (sac de 2,5 kg) pour 100 g, deux
  riz, deux fromages blancs et deux lentilles différents.
- Le budget du petit-déjeuner est à 0 € : aucune recette n'y entre, l'appli ne propose aucun petit-déjeuner et chaque
  journée manque de ≈ 535 kcal (avertissements `aucune_recette:petit_dejeuner`).
- Essais sur son profil (7 jours, 5 tirages, budget ≈ 7 €/jour) : plan actuel ≈ 101 € de courses pour ≈ 45 € de
  portions. Si petit-déjeuner et collation peuvent revenir chaque jour, si l'on cuisine 3 portions et si l'on favorise
  les ingrédients déjà dans le panier de la semaine : ≈ 58 à 65 € (−35 à −43 %), pour ≈ 42 € de portions.

### Ce que voit l'utilisateur
- **Un seul budget : « Budget courses par semaine »** (en €, de 10 à 1 000), dans le premier lancement et dans
  Réglages, à la place des quatre budgets par repas. Il se compare au **total estimé de la liste de la semaine**
  (paquets entiers, ce qu'on paie en caisse), sans les produits du placard (épices, huile…), affichés à part comme
  aujourd'hui.
- **La liste de courses couvre 7 jours** : du premier jour pas encore approvisionné (aujourd'hui au plus tôt) à 6 jours
  plus tard. L'en-tête montre « ≈ X € · budget Y € ». Au-delà de 10 % de dépassement, une phrase explique pourquoi et
  propose d'augmenter le budget ou de cuisiner plus de portions d'un coup.
- **Variété (demande de l'utilisateur du 09/12 : « évite de mettre les mêmes plats plusieurs jours d'affilée, il faut
  varier »)** :
  - jamais le même plat deux jours d'affilée, à aucun repas, même quand la variété est relâchée ;
  - un reste ne se mange jamais le lendemain de la cuisson : au plus tôt le surlendemain, dans la limite de
    conservation (une recette qui se garde moins de 2 jours ne fait plus de restes) ;
  - un même petit-déjeuner ou une même collation ne revient pas avant 3 jours ; le déjeuner et le dîner gardent la
    règle « pas le même plat avant N jours » (7 par défaut) ;
  - un repas impossible à remplir (par exemple un budget de 0 €) ne coupe plus la variété des autres repas du jour :
    il est signalé et sa part de calories va aux autres repas. C'est ce qui avait répété le dhal et la collation.
  - Coût mesuré sur le profil de l'utilisateur : ≈ 71 à 75 € la semaine au lieu de ≈ 65 € sans ces règles, et
    ≈ 100 € avec le planificateur d'avant.

### Ce que fait le planificateur (cœur)
- **Budgets des repas déduits** du budget de la semaine : budget du jour = budget de la semaine ÷ 7 × 0,75, réparti
  entre les repas actifs au prorata de leurs calories. Le facteur 0,75 garde ≈ 25 % pour les restes de paquets ; il
  est cité dans « Comment sont calculés les chiffres ? ». Tant que `budgetSemaineEur` est absent (anciens profils),
  les budgets par repas enregistrés servent comme avant.
- **Panier de la semaine** : en notant un candidat, le planificateur ajoute un bonus égal à 4 × la part (en coût) de
  ses ingrédients hors placard déjà présents dans les autres repas de la même semaine de courses. Il remplace le bonus
  actuel des ingrédients achetés (2 × part en nombre) sur les jours approvisionnés, qui en devient un cas particulier
  (ingrédients achetés = panier de la semaine en cours).
- **Contrôle de la semaine** : quand les 7 jours d'une semaine de courses sont planifiés d'un bloc (premier lancement,
  ou après « Courses faites »), le planificateur calcule le total de la liste. S'il dépasse le budget de plus de 5 %,
  il replanifie le bloc avec des budgets de repas réduits dans le rapport budget ÷ total, jusqu'à 3 essais, et garde
  le plan le moins cher. Si rien ne passe, l'avertissement `budget_semaine_depasse:<total>` est renvoyé.

### Ce que fait le serveur
- `assurer` planifie au moins jusqu'à la fin de la semaine de courses ouverte (premier jour non approvisionné + 6),
  en plus de `horizonJours`. Après « Courses faites » sur 7 jours, la semaine suivante est donc planifiée d'un bloc.
- `courses` sans dates prend cette même fenêtre de 7 jours.
- `validerSaisie` accepte `profil.budgetSemaineEur` (nombre de 10 à 1 000). Un changement de ce budget replanifie
  les jours non approvisionnés, comme un changement de budgets aujourd'hui.

### Non-objectifs de cette partie
- Stock d'une semaine sur l'autre (ce qui reste des paquets la semaine suivante) : V2. Les produits du placard restent
  hors total.
- Péremption des produits frais sur 7 jours : non modélisée (les restes cuisinés gardent leur limite de conservation).
- Le réglage « Jours planifiés à l'avance » n'est pas exposé : la semaine de courses décide de l'horizon.

### Décidé
- Facteur 0,75, bonus 4, 3 essais, seuil de 5 % (avertissement affiché au-delà de 10 %) : valeurs de départ tirées
  des essais, rassemblées dans des constantes nommées du cœur.
- Les portions par cuisson de l'utilisateur ne sont pas changées d'office (2 aujourd'hui) ; l'appli suggère 3 dans
  l'explication de dépassement.
