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
   - **Jours planifiés à l'avance** (horizon, 1 à 7).
   - Le fuseau reste caché (Europe/Paris).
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
