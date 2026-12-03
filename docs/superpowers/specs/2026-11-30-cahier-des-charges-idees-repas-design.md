# Cahier des charges — Appli d'idées de repas anti-fringales

*Date : 30/11/2026 · Statut : validé le 01/12/2026, complété le 02/12/2026 (§4.12, §9.2) · Nom de code : `cuisine`*

---

## 1. Contexte et intention

Chaque jour, l'appli propose à son utilisateur (une seule personne, le propriétaire du projet) **les repas de la journée**. Elle respecte :

- son **besoin calorique** ;
- un **budget par repas** ;
- ses **goûts**.

**Pourquoi.** Le but premier est de **limiter les fringales**. On les évite moins en comptant les calories qu'en mangeant des repas qui calent, à heures régulières, sans en sauter. L'appli supprime aussi la charge mentale du « qu'est-ce que je mange ? » : l'idée arrive toute prête, réaliste, dans le budget, et elle donne envie.

Le succès, pour l'utilisateur, ressemble à ceci :

- il suit le plan proposé la plupart des jours, sans effort de saisie ;
- les fringales diminuent ;
- il ne dépasse pas son budget nourriture ;
- il ne se lasse pas des plats proposés.

---

## 2. Objectifs, non-objectifs, anti-objectifs

### Objectifs

1. **Un plan de journée complet :** petit-déjeuner, déjeuner, collation et dîner. Chaque repas peut être désactivé ou marqué « mangé ailleurs ».
2. **Les calories :** le total de la journée tient dans le besoin calorique calculé ou saisi, avec une tolérance.
3. **Le budget :** le coût estimé de chaque repas reste sous le budget fixé pour ce repas, avec une tolérance.
4. **La satiété :** chaque repas est choisi aussi pour sa capacité à caler (protéines, fibres, faible densité énergétique, peu de sucres rapides isolés).
5. **La personnalisation :**
   - les goûts déclarés (aliments aimés ou refusés, allergies, cuisines, temps de préparation, matériel) ;
   - les goûts appris à partir des retours (👍/👎, « autre chose »).
6. **La variété :** pas de répétition rapprochée du même plat ou de la même protéine principale.
7. **La liste de courses** pour les jours planifiés à l'avance.
8. **Une notification le matin** avec le plan du jour.

### Non-objectifs (hors périmètre)

- **Plusieurs utilisateurs**, partage, comptes publics, publication sur les stores.
- **Le suivi alimentaire détaillé** (journal de tout ce qu'on mange, pesée de chaque aliment).
- **Les prix exacts en temps réel** ou la comparaison entre enseignes. Une estimation suffit, de l'aveu même de l'utilisateur.
- **Le conseil médical**, les régimes thérapeutiques et le suivi des troubles du comportement alimentaire.
- **La commande en ligne** ou le drive.

### Anti-objectifs (échec même si « ça marche »)

- **L'appli devient une corvée de saisie.** Au quotidien, l'interaction doit tenir en quelques tapotements.
- **Elle propose des plats irréalistes :** ingrédients introuvables en supermarché classique, 1 h de préparation un mardi soir, matériel absent.
- **Elle pousse à un déficit trop fort.** Une restriction excessive *augmente* les fringales.
- **Elle affiche des chiffres faux comme s'ils étaient exacts.** Calories et prix sont des estimations et doivent être présentés comme tels (« ≈ 3,50 € »).
- **Elle devient monotone.** Le même dîner trois fois dans la semaine fait abandonner l'appli.

---

## 3. Usage cible : une journée type

1. **Matin (≈ 7 h 30, réglable).** Une notification arrive : « Ton plan du jour : flocons d'avoine, skyr et fruits rouges · Bowl poulet, riz complet et légumes · Pomme et amandes · Omelette aux épinards et pain complet ».
2. **Sur l'écran du jour,** l'utilisateur voit les 4 repas. Pour chacun : le nom, les kcal, le coût estimé, le temps de préparation et un indicateur de satiété.
3. **Il ouvre une recette** et voit les ingrédients avec leurs quantités, les étapes, les macros et le coût.
4. **Un repas ne lui dit rien ?** Il tape **« Autre chose »**. L'appli propose un remplaçant qui respecte toujours les contraintes de la journée et note que ce plat a été écarté.
5. **Il déjeune au restaurant ?** Il marque le déjeuner **« mangé ailleurs »** (avec une estimation en kcal facultative). L'appli rééquilibre la collation et le dîner si besoin.
6. **Après un repas,** il peut mettre **👍 ou 👎**. C'est facultatif.
7. **Le soir, en option,** une question en un tapotement : « Fringale aujourd'hui ? Non / Oui, matin / après-midi / soirée ». Ce signal sert à ajuster la répartition des repas et le poids donné à la satiété (voir §5.7).
8. **Une à deux fois par semaine,** il ouvre la **liste de courses** des jours à venir, regroupée par rayon avec un coût total estimé, et coche les articles en magasin.

---

## 4. Périmètre fonctionnel

### 4.1 Premier lancement et profil

À la première ouverture, l'appli collecte :

- **Les données de base :** sexe (pour la formule), âge, taille (cm), poids (kg), niveau d'activité (5 niveaux), objectif (perdre, maintenir, prendre).
- **Le besoin calorique :** calculé automatiquement (voir §5.1) et affiché, avec la possibilité de **saisir sa propre valeur**, qui remplace alors le calcul.
- **Les repas actifs et leur répartition :** voir §5.2. Par défaut, les 4 repas sont actifs.
- **Le budget par type de repas,** par exemple petit-déjeuner 1,50 €, déjeuner 4 €, collation 1 €, dîner 4 €. Les valeurs sont saisies par l'utilisateur, et le budget journalier est affiché comme leur somme.
- **Les goûts** (voir §4.3). Un questionnaire court, que l'on peut passer et compléter plus tard.
- **L'heure de la notification du matin** et les **heures habituelles des repas** (par défaut 7 h 30, 12 h 30, 16 h 30, 19 h 30). Elles servent à savoir quels repas sont « déjà passés » et à programmer le rappel de collation.

Tout reste modifiable ensuite dans les Réglages. Quand le poids change, l'appli met à jour le besoin calculé, sauf si l'utilisateur a saisi sa propre valeur.

### 4.2 Budget et estimation des prix

- **Chaque ingrédient de la base a un prix moyen** : en €/kg, €/L ou €/unité (œuf, citron…), avec en option une taille de conditionnement courante (par exemple « sachet de 500 g »).
- **Coût d'un repas** = somme des (quantité utilisée × prix unitaire). On compte au prorata de ce qui est utilisé, pas le paquet entier.
- **Coût de la liste de courses** = somme des conditionnements à acheter, arrondis à l'unité de vente supérieure. Ce montant est donc plus élevé que la somme des coûts des repas, et l'écran l'explique.
- **Affichage toujours approximatif :** « ≈ 3,40 € ».
- **L'utilisateur peut corriger le prix** d'un ingrédient (« je le paie plutôt 2,20 € »). Sa valeur remplace alors la valeur par défaut.
- **Valeurs initiales :** une table d'environ 200 à 300 ingrédients courants avec des prix moyens estimés pour la France, fournie au démarrage (voir §6.2).

### 4.3 Goûts et contraintes

**Ce que l'utilisateur déclare :**

| Élément | Type | Effet |
|---|---|---|
| Allergies et intolérances | Liste d'ingrédients ou de familles (gluten, lactose, fruits à coque…) | **Exclusion stricte** : jamais proposés |
| Aliments refusés | Liste d'ingrédients | **Exclusion stricte** |
| Régime | Aucun, végétarien, pescétarien, végan, sans porc… | **Exclusion stricte** |
| Aliments aimés | Liste d'ingrédients | Bonus de score |
| Cuisines préférées | Française, italienne, asiatique, mexicaine, libanaise… | Bonus de score |
| Temps de préparation max | Par type de repas, avec une valeur **semaine** et une valeur **week-end**. Par défaut, en semaine : petit-déj 10 min, déjeuner 20, collation 5, dîner 30. Le week-end : petit-déj 20, déjeuner 45, collation 5, dîner 45 | **Exclusion stricte** au-delà |
| Matériel disponible | Four, micro-ondes, airfryer, mixeur, plaques… | **Exclusion stricte** des recettes qui demandent un matériel absent |
| Déjeuner à emporter | Oui/non, **jour par jour** (par exemple du lundi au vendredi seulement) | Les jours concernés, le déjeuner doit être transportable et se manger froid ou réchauffé au micro-ondes |

*Choix du concepteur :* les réglages semaine et week-end évitent d'imposer un déjeuner froid à emporter le samedi, ou un dîner de 30 minutes maximum le dimanche.

**Ce que l'appli apprend :**

- **👍 / 👎 sur un plat :**
  - effet fort sur ce plat ;
  - effet faible sur ses ingrédients principaux et ses étiquettes (cuisine, type de plat).
- **« Autre chose » :** signal négatif léger. Le plat écarté n'est pas reproposé pendant quelques jours, mais n'est pas banni.
- **Favoris ⭐ :** un plat favori revient plus souvent, tout en respectant la règle de variété.
- **Exclure un plat :** il n'est plus jamais proposé.
- **Le profil de goût reste lisible :** un écran « Ce que l'appli a compris de tes goûts » liste les ingrédients et cuisines favorisés ou évités, et permet de corriger ou réinitialiser.

### 4.4 Plan du jour

- **Plans à l'avance :** l'appli tient à jour les plans des **N prochains jours** (N = 4 par défaut, réglable de 1 à 7) pour que la liste de courses ait du sens. L'écran principal montre **aujourd'hui**, et on fait défiler pour voir les jours suivants.
- **Pour chaque repas :**
  - le nom ;
  - les kcal ;
  - les protéines et les fibres ;
  - le coût estimé ;
  - le temps total ;
  - un indicateur de satiété (par exemple 3 niveaux : 🔋🔋🔋) ;
  - un bouton « Autre chose ».
- **Récapitulatif de la journée :**
  - total en kcal et en euros ;
  - écart à la cible ;
  - total de protéines et de fibres.
- **Actions possibles :**
  - **Autre chose** sur un repas : l'appli remplace ce repas seul, en tenant compte des autres repas du jour pour respecter les cibles de la journée.
  - **Régénérer la journée.**
  - **Mangé ailleurs**, avec des kcal estimées facultatives : les repas restants **non encore passés** sont rééquilibrés selon les règles du §5.2.
  - **Désactiver ce repas aujourd'hui** (par exemple pas de petit-déjeuner ce jour-là) : son énergie est redistribuée selon les règles du §5.2.
- **Quand aucune combinaison ne respecte toutes les contraintes,** l'appli relâche les contraintes souples dans cet ordre et **le signale à l'utilisateur** :
  1. variété ;
  2. tolérance de budget (jusqu'à +25 %) ;
  3. tolérance de calories par repas (jusqu'à ±20 %).

  Les exclusions strictes ne sont **jamais** relâchées. Si rien ne convient malgré tout, l'appli affiche un message clair et propose de lancer la génération de nouvelles recettes (V2).
- **Recalcul des jours déjà planifiés après un changement de réglage.** Un jour est **approvisionné** quand ses courses sont faites (§4.6).

  | Changement | Jours futurs non approvisionnés | Jours approvisionnés |
  |---|---|---|
  | Nouvelle exclusion stricte (allergie, aliment refusé, régime, matériel) ou plat exclu | Recalculés immédiatement | Seuls les repas devenus interdits sont remplacés, avec la liste des achats en plus |
  | Cible calorique, répartition, poids | Recalculés | Mêmes recettes, portions recalculées (entre ×0,75 et ×1,5) |
  | Budgets | Recalculés | Inchangés |
  | Préférences « aimé », cuisines | Prises en compte aux prochains calculs, sans tout recalculer | Inchangés |

  Un repas **déjà passé** n'est jamais modifié.

### 4.5 Fiche recette

La fiche recette affiche :

- le nom, le type de repas et la portion de l'utilisateur. Pour un plat cuisiné en plusieurs portions : la quantité totale à cuisiner et le poids de chaque boîte (§4.11) ;
- les ingrédients avec leurs quantités en grammes, ou en unités quand c'est naturel (1 œuf) ;
- les étapes numérotées, courtes ;
- le temps de préparation, le temps de cuisson et le matériel ;
- les kcal, protéines, glucides, lipides et fibres, recalculés par l'appli (voir §6.1) ;
- le coût estimé ;
- les étiquettes (végétarien, à emporter, cuisine…) ;
- la source (« base » ou « générée par IA ») et la date d'ajout.

### 4.6 Liste de courses

- **Une liste correspond à une sortie de courses.** L'utilisateur choisit la plage de jours. Par défaut : du premier jour pas encore approvisionné jusqu'à la fin de l'horizon.
- **Quand il marque la liste « courses faites »,** les jours couverts passent à l'état **approvisionné**. La liste suivante ne reprend que les jours non approvisionnés. On n'achète donc jamais deux fois pour le même jour, même quand les sorties se chevauchent.
- **Sur un jour approvisionné,** « Autre chose » et « Régénérer » favorisent fortement les recettes dont les ingrédients sont déjà achetés. S'il faut acheter quelque chose en plus, l'appli l'affiche.
- **Les quantités sont additionnées par ingrédient,** puis converties en conditionnements à acheter quand l'information existe.
- **Regroupée par rayon :** fruits et légumes, frais, épicerie, surgelés, boucherie et poisson, boulangerie…
- **Cases à cocher.** Elle fonctionne **hors connexion** (en magasin).
- **Coût total estimé.**
- **Articles « déjà au placard » :** l'utilisateur peut les masquer, par exemple pour les épices, l'huile ou le sel. Les ingrédients de base (sel, poivre, huile en petite quantité) sont marqués « placard » par défaut.
- **Quand un repas est remplacé,** la liste se met à jour et les articles déjà cochés restent cochés.

### 4.7 Notifications

- **Le matin, à l'heure choisie :** le résumé du plan du jour. Un tapotement ouvre l'écran du jour.
- **Facultatif :** un rappel de collation à une heure choisie (par défaut 16 h 30), utile si les fringales arrivent l'après-midi.
- **Facultatif :** la question du soir « Fringale aujourd'hui ? » (§3, étape 7).
- **Contrainte technique iOS :** les notifications d'une appli web ne fonctionnent que si l'appli est **ajoutée à l'écran d'accueil** (iOS 16.4 ou plus). Le premier lancement doit guider l'utilisateur pour cette étape.

### 4.8 Bibliothèque de recettes

- **Parcourir et chercher les recettes de la base,** avec des filtres par type de repas, temps, étiquette et favoris.
- **Mettre en favori, exclure, consulter une fiche.**
- **Ajouter une recette à la main.** Nice-to-have en V1, obligatoire en V2. L'utilisateur saisit des ingrédients pris dans la table des ingrédients, et l'appli recalcule les valeurs nutritionnelles et le coût.

### 4.9 Génération de recettes par IA (approche hybride)

Voir §7 pour le détail. En résumé :

- **L'IA propose des recettes, l'appli les vérifie.** L'IA fournit des recettes structurées. L'appli **recalcule** calories, macros et coût à partir de ses propres tables, ajuste les quantités et **rejette** ce qui ne passe pas.
- **V1 :** l'IA sert **une fois**, à l'amorçage de la base (environ 150 à 300 recettes).
- **V2 :** génération **à la demande** quand la base ne suffit plus (contraintes trop serrées, lassitude), et **renouvellement périodique** (par exemple 5 à 10 nouvelles recettes par semaine, orientées par les goûts appris).

### 4.10 Historique

- **Historique des plans passés et des retours** (👍/👎, fringales), consultable sur une page simple.
- **Indicateurs légers sur 7 ou 30 jours :** nombre de jours avec fringale, budget moyen dépensé (estimé), taux de plans suivis.

  Un plan est compté comme « suivi » quand aucun repas n'a été marqué « mangé ailleurs » ou désactivé.

### 4.11 Plats en plusieurs portions (restes planifiés)

C'est une demande de l'utilisateur : un plat peut servir plusieurs jours.

- **Réglages :**
  - activé (oui par défaut) ;
  - portions par cuisson : 2 par défaut, de 2 à 4 ;
  - conservation maximale : 3 jours.
- **Concerne seulement le déjeuner et le dîner,** et les recettes marquées comme se prêtant aux restes (nombre de portions maximal ≥ 2 et durée de conservation indiquée).
- **Quand le planificateur choisit une telle recette pour un repas principal,** il la cuisine en plusieurs portions s'il existe, dans la fenêtre de conservation, des repas principaux compatibles (créneau autorisé, transportable si c'est un déjeuner à emporter).
- **Placement des portions restantes :**
  - sur les prochains repas principaux compatibles ;
  - **jamais deux fois le même jour** ;
  - en priorité sur les déjeuners à emporter.
- **Chaque portion a sa propre taille,** calculée selon la cible de son repas (facteur entre ×0,75 et ×1,5). La fiche recette indique la quantité totale à cuisiner et le poids de chaque boîte.
- **Coût :** chaque repas compte le coût de sa portion.
- **Liste de courses :** elle reprend la quantité totale cuisinée.
- **« Autre chose » sur une portion de reste :** la portion est déplacée sur le prochain repas compatible de la fenêtre. Sinon, elle est perdue et l'appli l'indique.
- **Variété :** les portions d'une même cuisson ne comptent pas dans la règle des 7 jours.

### 4.12 Accompagnement ajustable (décidé le 02/12)

C'est la réponse au cas du petit-déjeuner sauté : le déjeuner doit alors monter à environ 1 240 kcal (45 % de la journée), ce qu'aucun plat n'atteint, même à ×1,5.

- **Principe :** quand un plat, même à sa portion maximale, reste à plus de 10 % sous la cible de son repas, l'appli ajoute **un** accompagnement dosé pour combler l'écart. Exemple : « Chili de bœuf + 2 tranches de pain complet (60 g) ».
- **Catalogue :** une dizaine d'accompagnements simples, sans cuisson ou presque :
  - pain complet ;
  - fruits (pomme, banane, clémentines) ;
  - fromage blanc, skyr, yaourt grec ;
  - compote ;
  - semoule ;
  - pois chiches en conserve.

  Chacun se dose par pas (une tranche, un fruit, 100 g…), entre un minimum et un maximum, d'environ 60 à 360 kcal. Le catalogue est un fichier de données versionné (`data/accompagnements.json`).
- **Seulement si nécessaire :** un plat qui tient la cible tout seul n'en reçoit jamais.
- **Créneaux :** petit-déjeuner, déjeuner et dîner, jamais la collation.
- **Règles :**
  - mêmes exclusions strictes que les recettes (régime, familles, aliments refusés) ;
  - le coût de l'accompagnement compte dans le budget du repas ;
  - jamais deux fois le même accompagnement dans la journée ;
  - il apparaît sur la fiche du repas et dans la liste de courses.
- **Restes :** une boîte déjà cuisinée ne change plus de taille. Si sa cible monte, c'est l'accompagnement qui comble l'écart.

---

## 5. Règles métier

> Les valeurs ci-dessous sont des **valeurs par défaut réglables**. Ce sont des repères nutritionnels courants, **pas des prescriptions médicales**. L'appli affiche un avertissement à ce sujet au premier lancement.

### 5.1 Besoin calorique

**Métabolisme de base (formule de Mifflin-St Jeor) :**

- homme : `10 × poids(kg) + 6,25 × taille(cm) − 5 × âge + 5`
- femme : `10 × poids(kg) + 6,25 × taille(cm) − 5 × âge − 161`

**Facteur d'activité :**

| Niveau | Facteur |
|---|---|
| Sédentaire | 1,2 |
| Légère | 1,375 |
| Modérée | 1,55 |
| Intense | 1,725 |
| Très intense | 1,9 |

**Objectif :**

- maintien : ×1,00 ;
- perte : −15 % par défaut, **−20 % au maximum** ;
- prise : +10 %.

**Plancher.** La cible n'est **jamais inférieure au métabolisme de base**, même avec une valeur saisie à la main. Si c'est le cas, l'appli refuse la valeur et explique pourquoi. Cette règle relève des anti-objectifs : un déficit trop fort entretient les fringales.

Le résultat est arrondi à 10 kcal près.

### 5.2 Répartition entre les repas

**Par défaut :**

| Repas | Part des calories |
|---|---|
| Petit-déjeuner | 25 % |
| Déjeuner | 35 % |
| Collation | 10 % |
| Dîner | 30 % |

L'utilisateur peut régler ces parts ; la somme doit faire 100 %.

**Repas sauté ou mangé ailleurs.** C'est un choix du concepteur, déduit du but anti-fringales : mieux vaut un repas qui cale qu'une journée pile à la cible. Les règles s'appliquent dans cet ordre de priorité :

1. **Chaque repas restant reste un vrai repas.** Il ne descend jamais sous **70 % de sa cible normale**.
2. **Aucun repas ne dépasse 45 % de la cible de la journée.**
3. **La cible de la journée vient ensuite.** Un jour modifié peut finir au-dessus ou en dessous ; l'écran l'indique sans culpabiliser. Il n'y a **jamais de compensation les jours suivants**.

**Comment ça s'applique :**

- **Repas désactivé pour la journée** (par exemple pas de petit-déjeuner) : sa part est redistribuée au prorata des repas restants, sans dépasser 45 % chacun. Avec la répartition par défaut, sauter le petit-déjeuner donne environ 45 % au déjeuner, 14 % à la collation et 41 % au dîner : la journée reste à la cible. Si le plafond empêche de tout répartir et que la collation est désactivée, l'appli propose de l'activer. Sinon, la journée finit en dessous de la cible et l'écran l'indique (« journée allégée d'environ X kcal »).
- **« Mangé ailleurs » avec des kcal saisies :** ces kcal sont déduites de la cible du jour, et les repas restants se partagent le reste au prorata, sans descendre sous 70 % de leur cible normale. Après un déjeuner au restaurant de 1 500 kcal, le dîner reste donc un vrai dîner, et la journée peut dépasser la cible.
- **« Mangé ailleurs » sans kcal saisies :** l'appli considère que ce repas a consommé sa part.
- **Repas désactivé de façon permanente** (dans les Réglages) : sa part est redistribuée au prorata. Si une part dépasse alors 45 %, l'appli refuse la configuration et propose d'ajuster la répartition à la main.

### 5.3 Tolérances

| Contrainte | Tolérance normale | Relâchement maximal (§4.4) |
|---|---|---|
| Calories d'un repas | ±10 % de sa cible | ±20 % |
| Calories de la journée | ±5 % | ±10 % |
| Budget d'un repas | jusqu'à +10 % | jusqu'à +25 % |

- **Le budget se contrôle repas par repas**, comme l'utilisateur l'a demandé. Le budget de la journée est la somme des budgets des repas actifs, et il est respecté automatiquement. Un repas « mangé ailleurs » ne compte pas dans le budget.
- **Le budget se mesure sur le coût estimé des portions,** c'est-à-dire ce que l'algorithme contrôle. Le total de la liste de courses est affiché à part, avec l'explication de l'écart (on achète des paquets entiers).
- **Les tolérances de la journée** (calories ±5 %) ne s'appliquent qu'aux jours non modifiés. Les jours avec un repas sauté ou mangé ailleurs suivent le §5.2.

### 5.4 Satiété (cœur du « anti-fringales »)

**Objectifs par défaut :**

| | Protéines | Fibres | Autre |
|---|---|---|---|
| Petit-déjeuner | ≥ 15 g | ≥ 5 g | |
| Déjeuner et dîner | ≥ 25 g | ≥ 7 g | Au moins une portion de légumes (≥ 150 g) |
| Collation | ≥ 8 g, **ou** fibres ≥ 4 g | — | Sa part de la journée (10 % par défaut), 120 kcal minimum |
| Journée | ≥ 1,2 g par kg de poids | ≥ 30 g | |

- **Sucres :** les repas dont l'essentiel de l'énergie vient de sucres sans protéines ni fibres associées (viennoiserie seule, jus de fruits, biscuits…) sont pénalisés.
- **Densité énergétique :** à calories égales, les repas à plus faible densité (kcal/g) sont favorisés, car ils offrent plus de volume dans l'assiette.

**Indicateur de satiété.** Chaque repas reçoit un score de satiété de 0 à 100, calculé à partir de :

- protéines par 100 kcal ;
- fibres par 100 kcal ;
- densité énergétique ;
- pénalité de sucres.

L'indicateur visible (1 à 3 🔋) en découle. **La formule exacte et ses poids sont laissés au constructeur**, avec une exigence : des tests sur des cas types. Par exemple, « poulet, riz complet, brocolis » doit obtenir un meilleur score que « pâtes au beurre » à calories égales.

Les objectifs par repas sont des **contraintes souples à forte pondération**. Les objectifs de la journée en protéines et en fibres comptent dans le score de la journée.

### 5.5 Variété

- **Le même plat** ne revient pas avant **7 jours** (réglable). Un favori peut revenir après 4 jours.
- **La même protéine principale** (poulet, bœuf, œufs, lentilles…) n'apparaît pas à deux repas principaux consécutifs.
- **Sur l'horizon planifié,** l'appli limite à 2 les plats d'une même cuisine par jour.
- **Les portions d'une même cuisson** (§4.11) sont exemptées de ces règles.

### 5.6 Algorithme de sélection

Pour chaque jour à planifier :

1. **Filtre strict.** On écarte les recettes qui violent une exclusion stricte : allergies, aliments refusés, régime, matériel, temps maximal, transportabilité si elle est demandée.
2. **Ajustement de la portion.** Chaque recette peut être mise à l'échelle entre ×0,75 et ×1,5 pour se rapprocher de la cible calorique du repas. Cette mise à l'échelle change aussi le coût et les macros.

   **À décider par le constructeur :** mettre à l'échelle tous les ingrédients, ou seulement ceux marqués « ajustables » (féculents, matières grasses, protéines). Les épices et certains ingrédients ne doivent pas suivre.
3. **Score de chaque recette candidate,** pour chaque créneau de repas, en combinant :
   - le goût : préférences déclarées et apprises ;
   - la satiété ;
   - la variété (pénalité de répétition) ;
   - la marge de budget ;
   - l'adéquation calorique après ajustement ;
   - une petite part d'aléatoire, pour ne pas toujours proposer les mêmes plats « optimaux ».
4. **Choix de la combinaison de la journée** qui maximise le score total, tout en respectant les cibles de la journée (§5.3) et les objectifs de satiété de la journée.

   **À décider par le constructeur :** la méthode de recherche. Avec quelques centaines de recettes, une recherche gloutonne avec quelques passes d'amélioration suffit. L'exigence est de produire une journée en **moins d'une seconde** côté serveur.
5. **Si aucune combinaison ne passe,** on applique le relâchement progressif (§4.4), puis en V2 on déclenche la génération IA.
6. **Le plan est enregistré** avec, pour chaque repas, les valeurs calculées : kcal, macros, coût et facteur de portion. Les valeurs ne sont donc pas recalculées si les tables évoluent.

### 5.7 Boucle de rétroaction « fringales » (V2)

À partir des réponses à « Fringale aujourd'hui ? » sur 7 à 14 jours :

- **Fringales récurrentes l'après-midi :** l'appli propose d'activer ou d'avancer la collation, ou de déplacer 5 % de calories du dîner vers le déjeuner.
- **Fringales récurrentes le soir :** elle augmente le poids de la satiété au dîner et à la collation, ou propose une collation du soir.
- **Fringales récurrentes en matinée :** elle renforce les protéines du petit-déjeuner.

Les ajustements sont **proposés** à l'utilisateur, jamais appliqués en silence. Il les accepte ou les refuse d'un tapotement.

---

## 6. Données

### 6.1 Nutrition : table Ciqual (ANSES)

- **Source :** la table de composition nutritionnelle Ciqual de l'ANSES, en open data.
  - Version 2025 : environ 3 400 aliments et 74 constituants.
  - Téléchargeable sur ciqual.anses.fr et data.gouv.fr.
  - **La source doit être citée** (« Anses. Table de composition nutritionnelle des aliments Ciqual »), sur une page « À propos » de l'appli.
- **Chaque ingrédient de l'appli est relié à un aliment Ciqual** (code Ciqual). Pour les besoins de l'appli, on en retient :
  - l'énergie (kcal/100 g) ;
  - les protéines, glucides, lipides, sucres et fibres (g/100 g).
- **Point de vigilance :** Ciqual distingue les aliments crus et cuits (riz cru ou cuit, par exemple). La convention est d'**exprimer les quantités des recettes à l'état acheté (cru)** et de relier l'ingrédient à l'entrée crue. Le constructeur documente les exceptions.
- **Les valeurs nutritionnelles d'une recette sont toujours calculées par l'appli à partir de Ciqual,** jamais reprises d'une source externe ou de l'IA.

### 6.2 Prix : table de prix moyens

- **V1 :** une table de prix moyens maintenue dans le projet, sous forme de fichier de données versionné chargé en base. Pour chaque ingrédient :
  - le prix moyen ;
  - l'unité (kg, L, unité) ;
  - le conditionnement courant ;
  - le rayon.

  Les valeurs initiales sont estimées pour un supermarché français moyen, fin 2026. Elles sont produites lors de l'amorçage (IA puis relecture) et **corrigeables par l'utilisateur** (§4.2).
- **Plus tard (facultatif) :** compléter les prix avec **Open Prices**, la base collaborative de prix d'Open Food Facts. Elle dispose d'une API publique, et ses données sont sous licence ODbL (attribution et partage à l'identique des modifications de la base). Open Prices travaille sur des produits de marque (codes-barres) et non sur des ingrédients génériques. Il faudrait donc une étape d'agrégation, ce qui n'est pas prioritaire puisque l'estimation suffit.

### 6.3 Entités principales

Liste indicative. Le schéma exact est laissé au constructeur.

| Entité | Contenu essentiel |
|---|---|
| `profil` | Sexe, âge (ou date de naissance), taille, poids, activité, objectif, cible calorique saisie (facultative), répartition des repas, budgets par repas, heure de notification, horizon N |
| `preferences` | Exclusions (allergies, refus, régime), aliments aimés, cuisines, temps maximal par repas, matériel, déjeuner à emporter |
| `ingredient` | Nom, code Ciqual, valeurs pour 100 g (copiées de Ciqual), prix moyen, unité, conditionnement, rayon, indicateur « placard », indicateur « ajustable », allergènes ou familles |
| `prix_utilisateur` | Prix corrigé par l'utilisateur pour un ingrédient |
| `recette` | Nom, types de repas possibles, étapes, temps, matériel, étiquettes, transportable, source (amorçage / IA / manuelle), statut (active / exclue), date |
| `recette_ingredient` | Recette, ingrédient, quantité pour 1 portion (g ou unité), ajustable oui/non |
| `plan_jour` | Date, cibles du jour, totaux calculés, relâchements appliqués |
| `preparation` | Recette, date de cuisson, nombre de portions, date limite de consommation (plats en plusieurs portions, §4.11) |
| `repas_planifie` | Plan, créneau (petit-déj, déjeuner, collation, dîner), recette, préparation (si le plat est cuisiné en plusieurs portions), origine (cuisiné ce jour / reste), facteur de portion, kcal, macros, coût, statut (prévu / mangé / mangé ailleurs / désactivé), kcal saisies si mangé ailleurs |
| `retour` | Recette, date, type (👍 / 👎 / autre chose / favori / exclusion) |
| `fringale` | Date, réponse (aucune / matin / après-midi / soir) |
| `liste_courses` + `article_liste` | Plage de dates, ingrédient, quantité, conditionnements, coché, masqué |
| `abonnement_push` | Abonnement Web Push de l'appareil |
| `journal_ia` | Date, objet de l'appel, nombre de recettes proposées, acceptées et rejetées (avec le motif), tokens et coût, pour suivre la consommation |

---

## 7. Génération de recettes par IA

- **Modèle :** l'API Claude d'Anthropic. Modèle par défaut **Claude Opus 5.5** (`claude-opus-5-5`), avec réflexion adaptative. Passer à un modèle moins cher (Sonnet 5.5, Haiku 5.5) est une décision de l'utilisateur ; prévoir un paramètre pour changer de modèle.
- **Toujours côté serveur.** La clé API n'est **jamais** dans le code du navigateur : elle est stockée comme secret de la fonction serveur.
- **Sortie structurée.** On utilise les sorties structurées de l'API (`output_config.format` avec un schéma JSON) pour obtenir des recettes au format attendu :
  - nom ;
  - types de repas ;
  - ingrédients avec quantités pour 1 portion ;
  - étapes ;
  - temps ;
  - matériel ;
  - étiquettes ;
  - transportable.
- **Contenu du prompt :**
  - la liste des ingrédients autorisés (ceux de la table) ;
  - les exclusions strictes ;
  - les goûts déclarés et appris ;
  - les cibles du type de repas (kcal, protéines, fibres, budget) ;
  - les recettes déjà en base, pour éviter les doublons ;
  - le niveau de difficulté et de temps visé.
- **Validation par l'appli,** obligatoire et non contournable :
  1. Chaque ingrédient doit correspondre à un ingrédient de la table. Sinon, l'appli tente une correspondance par nom, puis rejette la recette.
  2. L'appli recalcule les kcal, les macros et le coût.
  3. Elle vérifie les exclusions strictes. Une seule violation entraîne le rejet.
  4. Elle vérifie que la recette peut entrer dans les cibles de son type de repas avec une portion entre ×0,75 et ×1,5. Sinon : rejet.
  5. Elle détecte les doublons proches (même nom ou mêmes ingrédients principaux).
  6. Elle enregistre le résultat et les motifs de rejet dans `journal_ia`.
- **Erreurs à gérer :**
  - refus du modèle : `stop_reason: "refusal"`, avec repli sur un autre modèle ;
  - limite de débit (429) : réessai avec attente ;
  - réponse tronquée.

  Une erreur de l'IA ne doit **jamais** empêcher l'affichage d'un plan : l'appli retombe sur la base existante.
- **Coût :** un plafond mensuel configurable (par défaut 5 €/mois). Au-delà, plus de génération jusqu'au mois suivant, et une notification l'indique. La consommation est visible dans les Réglages.
- **Amorçage (V1) :** environ 200 recettes, réparties entre les 4 types de repas et plusieurs cuisines. Elles sont pensées pour le **profil réel de l'utilisateur** (§14), avec au moins 30 recettes compatibles par type de repas (dont une dizaine de recettes « découverte » aux protéines de soja texturées), tout en restant assez variées pour supporter un changement de goûts. Ces recettes sont **rédigées pendant les sessions de développement avec Claude Code**, donc sans coût d'API, puis passent par **le même script de validation** que la génération à la volée. Le résultat est **versionné dans le dépôt** comme fichier de données d'amorçage, relu à la main par échantillonnage, puis chargé en base. La table des prix et la liste des ingrédients suivent le même chemin.

  *Choix du concepteur :* avec cette méthode, la V1 n'a **pas besoin de clé API Anthropic**. La clé et le plafond mensuel ne concernent que la génération à la volée de la V2. Si des allergies sérieuses sont déclarées, les étiquettes d'allergènes des ingrédients sont vérifiées à la main.

---

## 8. Approches envisagées

| | Approche | Points forts | Points faibles |
|---|---|---|---|
| A | Base de recettes fixe + algorithme de sélection | Chiffres fiables, aucun coût de fonctionnement, marche hors ligne | Variété limitée à la base, il faut la constituer |
| B | Tout par IA : l'IA invente les repas chaque jour | Variété illimitée, adaptation naturelle aux goûts | Calories et prix approximatifs, parfois faux, alors que c'est la promesse principale ; coût et connexion nécessaires |
| **C** | **Hybride : l'IA propose, l'appli vérifie et recalcule ; le choix quotidien se fait sur la base validée** | **Chiffres fiables *et* variété ; la base s'enrichit avec les goûts** | **Plus de pièces à construire** |

**Choix : C,** validée par l'utilisateur, livrée en deux temps :

- V1 : la base amorcée par l'IA et l'algorithme ;
- V2 : la génération IA à la demande et le renouvellement.

L'approche B est écartée parce que la fiabilité des calories est le cœur de la promesse. L'approche A seule finirait par lasser.

---

## 9. Architecture technique

C'est le choix du concepteur, fait à la place de l'utilisateur ; on peut le revoir.

- **Interface :** une **PWA**, c'est-à-dire une appli web installable sur l'écran d'accueil.
  - React + TypeScript, construite avec Vite (plugin PWA pour le manifeste et le service worker).
  - Conçue d'abord pour le téléphone, utilisable sur ordinateur.
  - Fonctionne **hors connexion** pour le plan des jours déjà calculés, les fiches recettes de ces plans et la liste de courses.
- **Serveur :** **Supabase**.
  - **Postgres** pour toutes les données.
  - **Auth** avec un seul compte, celui de l'utilisateur (lien magique par e-mail ou mot de passe). L'appli n'a qu'un utilisateur, mais l'authentification protège ses données, qui restent accessibles depuis Internet.
  - **Row Level Security** activée sur toutes les tables.
  - **Edge Functions** (TypeScript/Deno) pour :
    - le calcul des plans (algorithme du §5.6) ;
    - les appels à l'API Claude ;
    - l'envoi des notifications Web Push.
  - **pg_cron**, ou un équivalent planifié, pour :
    - générer chaque soir les plans manquants de l'horizon ;
    - déclencher la notification du matin.
  - **Région** UE (par exemple Paris ou Francfort), parce que les données de poids et d'objectif sont des données de santé. On crée un **projet dédié** à l'appli.
  - **Mise en pause de l'offre gratuite :** Supabase peut mettre en pause un projet gratuit inactif. L'usage quotidien suffit normalement à l'éviter. Si une pause arrive quand même, la PWA affiche le dernier plan en cache, et la relance se fait depuis le tableau de bord Supabase.
- **Algorithme :** un module TypeScript **pur** (sans accès réseau ni base), partagé entre le serveur et les tests. Il prend en entrée le profil, les recettes et l'historique, et produit en sortie un plan. Il est développé en TDD.
- **Hébergement de l'interface :** un hébergeur statique gratuit (Vercel, Netlify ou Cloudflare Pages). Laissé au constructeur.
- **Coût de fonctionnement visé :** 0 € d'infrastructure (offres gratuites), plus l'API Claude sous le plafond mensuel (§7).

### 9.1 Identité visuelle : direction « Potager » (choisie le 01/12)

L'utilisateur a choisi la direction C parmi trois propositions. Planche de référence : https://claude.ai/artifact/2YhHCeiPZ887SgirtW6Xhg (charte et écrans Aujourd'hui, Recette et mode sombre).

- **Esprit :** doux, généreux, de saison. Sobre et épuré : ni ombre, ni filet, ni emoji, ni dégradé.
- **Police :** Plus Jakarta Sans (Google Fonts, licence OFL), graisses 400 à 700, chiffres tabulaires.
- **Couleur par repas :** chaque repas a sa teinte, sur des modules arrondis de 22 px. Le prochain repas est toujours le plus grand module.

| Rôle | Clair | Sombre |
|---|---|---|
| Fond | `#FAF7F2` | `#13120F` |
| Surface | `#FFFFFF` | `#1C1A16` |
| Texte | `#26231F` | `#F1ECE4` |
| Texte secondaire | `#5F5951` | `#B3AA9C` |
| Action (vert potager) | `#2E5E3E` (texte blanc) | `#9CC9A6` (texte foncé) |
| Petit-déjeuner (avoine) | `#F3E9D2` | `#2B2619` |
| Déjeuner (pistache) | `#E1EAD3` | `#222A1D` |
| Collation (abricot) | `#F8E0CC` | `#2E2119` |
| Dîner (figue) | `#EBDDE5` | `#2A2026` |

- **Formes :** boutons en pilule (au moins 44 px de haut), puces d'information blanches sur les modules, barre de navigation flottante arrondie.
- **Indicateur de satiété :** 3 pastilles arrondies, toujours accompagnées d'un libellé (« Cale bien »).
- **Mode sombre :** il suit le réglage de l'iPhone.
- **Accessibilité :** contrastes conformes WCAG AA dans les deux modes.

Un fichier `DESIGN.md` détaillé (échelle typographique, espacements, composants) sera écrit au début du plan 3 (PWA).

### 9.2 Contrat du serveur (précisé le 02/12)

Choix du concepteur, pour le plan 2 :

- **Stockage :** les objets du cœur métier sont stockés tels quels en JSON (`jsonb`), une ligne par jour planifié, par préparation, par ingrédient et par recette. Ils ne sont jamais recalculés après coup (§5.6, étape 6).
  - Par jour : le plan, ses ajustements (repas sautés, mangés ailleurs) et l'indicateur « approvisionné ».
  - Le modèle de goût n'est pas stocké : il se reconstruit à partir des retours.
- **Fenêtres :** l'état chargé couvre les 14 jours passés (variété, restes) et les jours planifiés à venir.
- **Repas passés :** à chaque appel, un repas encore « prévu » devient « mangé » une heure après son heure habituelle (décidé le 03/12). On peut ainsi encore remplacer le petit-déjeuner juste après la notification du matin. Un repas passé n'est plus jamais modifié par « Autre chose » ou « Régénérer », mais on peut encore le déclarer « mangé ailleurs ».
- **Une seule fonction serveur** (`cuisine`) :
  - appelée par l'appli avec le jeton de l'utilisateur, qui passe par la sécurité par ligne (RLS) ;
  - appelée par les tâches planifiées avec un jeton gardé dans le coffre-fort de la base (Vault).
- **Clés :**
  - l'appli utilise la clé publiable (`sb_publishable_…`) ;
  - le serveur utilise la clé secrète, fournie par Supabase dans l'environnement de la fonction ;
  - les anciennes clés `anon` et `service_role` ne servent pas (fin de vie fin 2026).
- **Clés de notification (VAPID) :** générées par le serveur au premier passage, gardées dans le coffre-fort, jamais dans le dépôt.
- **Tâches planifiées :**
  - deux passages chaque nuit (20 h et 2 h UTC) pour compléter l'horizon, le second rattrapant le premier ;
  - un contrôle toutes les 5 minutes pour la notification du matin.
- **Conflits :** chaque écriture vérifie un numéro de version. Deux actions simultanées (double tapotement) ne peuvent donc pas s'écraser : la seconde est rejouée sur l'état à jour.
- **Compte unique :** la base refuse la création d'un second compte.

---

## 10. Exigences non fonctionnelles

| Domaine | Exigence |
|---|---|
| Performance | L'écran du jour s'affiche en moins de 2 s sur un téléphone en 4G. Un remplacement « Autre chose » sans IA répond en moins de 1 s. |
| Hors connexion | Le plan déjà calculé, les recettes concernées et la liste de courses sont consultables sans réseau. Les coches de la liste sont synchronisées au retour du réseau. |
| Fiabilité | Si la génération du soir échoue, l'appli la retente et, à défaut, calcule le plan à l'ouverture. Elle ne montre jamais un écran vide le matin. |
| Sécurité | Clé API côté serveur uniquement. RLS sur toutes les tables. Aucun secret dans le dépôt. Dépendances à jour. |
| Confidentialité | Un seul utilisateur et des données hébergées dans l'UE. **Export** de toutes les données (JSON) et **suppression complète** depuis les Réglages. Seuls les goûts et contraintes sont envoyés à l'IA, jamais le poids ni l'identité. |
| Ergonomie | Le parcours quotidien se fait en 3 tapotements au plus pour consulter le plan et remplacer un repas. Interface en français, unités métriques, euros. |
| Accessibilité | Contrastes WCAG AA, cibles tactiles ≥ 44 px, compatible avec la taille de police système. |
| Honnêteté des chiffres | Toutes les valeurs de calories et de coût sont présentées comme des estimations (« ≈ »). Une page « Comment sont calculés les chiffres ? ». |
| Avertissement | Au premier lancement : l'appli n'est pas un dispositif médical. En cas de pathologie, de grossesse ou de trouble du comportement alimentaire, consulter un professionnel. |
| Qualité | Tests unitaires de l'algorithme et des calculs (besoin calorique, répartition, coût, satiété, relâchement). Tests de bout en bout du parcours quotidien. |

---

## 11. Découpage en versions

### V1 : utilisable au quotidien

- Premier lancement, profil, besoin calorique, répartition, budgets.
- Goûts déclarés.
- Tables des ingrédients (Ciqual) et des prix moyens.
- Base de recettes amorcée par l'IA (environ 200), validée et versionnée.
- Algorithme de plan : filtres, ajustement des portions, score, variété, relâchement.
- Écran du jour et jours à venir ; actions « Autre chose », « Mangé ailleurs », « Désactiver aujourd'hui », « Régénérer ».
- Fiche recette.
- 👍/👎, favoris, exclusion, et leur effet sur le score.
- Liste de courses (hors connexion, par rayon, coût estimé), jours approvisionnés sans double achat.
- Réglages semaine et week-end (temps de préparation, déjeuner à emporter).
- Plats en plusieurs portions (restes planifiés, §4.11).
- PWA installable et notification du matin.
- Correction des prix par l'utilisateur.
- Export et suppression des données ; avertissement ; page « À propos » (source Ciqual).

### V2 : s'enrichir et s'adapter

- Génération IA à la demande et renouvellement hebdomadaire de recettes, avec plafond de coût.
- Question « Fringale aujourd'hui ? » et boucle d'ajustement (§5.7).
- Rappel de collation.
- Écran « Ce que l'appli a compris de tes goûts ».
- Ajout manuel de recettes.
- Historique et indicateurs sur 7 ou 30 jours.

### Plus tard (idées, non engagées)

- Réutilisation des ingrédients entamés sur l'horizon pour limiter le gaspillage et le coût.
- Mode « frigo » : proposer à partir de ce qu'on a déjà.
- Prix complétés avec Open Prices.
- Cuisine en lot le week-end.

---

## 12. Critères d'acceptation (V1)

Les critères 2 à 6 se vérifient sur deux profils de test :

- **profil A :** le profil réel de l'utilisateur (§14), avec les mensurations du critère 1, qui sont des données de test ;
- **profil B, volontairement contraint :** végétarien, allergie aux fruits à coque, pas de four, budget serré (1,20 € / 3 € / 0,80 € / 3 €).

1. **Besoin calorique.** Pour un homme de 30 ans, 180 cm, 80 kg, activité modérée, objectif maintien, l'appli affiche **2 760 kcal**.

   Calcul : métabolisme de base = 800 + 1 125 − 150 + 5 = 1 780 kcal, ×1,55 = 2 759, arrondi à 2 760. Pour le même profil avec l'objectif « perte » (−15 %), elle affiche **2 350 kcal** (2 759 × 0,85 = 2 345,15, arrondi à 10 kcal près). Une saisie manuelle inférieure au métabolisme de base (1 780 kcal) est refusée avec une explication.
2. **Calories de la journée.** Sur un jeu de tests de 30 jours non modifiés, générés avec la base d'amorçage pour chacun des deux profils, **100 % des jours** respectent la cible de la journée à ±5 %, ou signalent explicitement un relâchement (dans la limite de ±10 %).
3. **Budget.** Sur le même jeu, aucun repas ne dépasse son budget de plus de 10 % sans qu'un relâchement soit signalé, et jamais de plus de 25 %.
4. **Exclusions.** Avec une allergie déclarée (par exemple fruits à coque), **aucune** recette contenant un ingrédient de cette famille n'est proposée, quels que soient les relâchements.
5. **Variété.** Sur 14 jours planifiés, aucun plat non favori n'apparaît deux fois à moins de 7 jours d'écart, et aucune protéine principale n'apparaît à deux repas principaux consécutifs. Exception : un relâchement signalé.
6. **Satiété.** Sur 30 jours générés, au moins 90 % des déjeuners et dîners atteignent ≥ 25 g de protéines et ≥ 7 g de fibres, et au moins 80 % des journées atteignent ≥ 30 g de fibres.
7. **Autre chose.** Le remplacement d'un repas répond en moins de 1 s et laisse la journée dans les tolérances.
8. **Mangé ailleurs.** Marquer le déjeuner « mangé ailleurs, 900 kcal » recalcule la collation et le dîner pour qu'ils se partagent le reste de la journée, sans jamais descendre sous 70 % de leur cible normale. Si la journée dépasse, l'écran l'indique. Sauter le petit-déjeuner avec la répartition par défaut garde la journée à la cible, sans qu'aucun repas dépasse 45 %.
9. **Liste de courses.** Elle additionne correctement les quantités d'un même ingrédient sur 4 jours, s'affiche et se coche **en mode avion**, et retrouve les coches après synchronisation. Après « courses faites » sur lundi–jeudi, la liste suivante (jeudi–dimanche) ne contient aucun ingrédient pour jeudi.
10. **Notification.** Sur l'iPhone de l'utilisateur, avec l'appli ajoutée à l'écran d'accueil, la notification du matin arrive à l'heure réglée (±5 min) et ouvre l'écran du jour. Le premier lancement explique pas à pas comment ajouter l'appli à l'écran d'accueil et autoriser les notifications.
11. **Recettes amorcées.** 100 % des recettes en base ont tous leurs ingrédients reliés à Ciqual et à un prix ; aucune ne dépasse le temps maximal par défaut de son type de repas.
12. **Données.** L'export produit un JSON complet. La suppression efface toutes les données de l'utilisateur.
13. **Restes.** Avec les restes activés (2 portions, 3 jours), sur 14 jours planifiés pour le profil A :
    - chaque portion de reste est placée dans les 3 jours qui suivent sa cuisson ;
    - jamais deux portions de la même cuisson le même jour ;
    - chaque portion respecte la cible de son repas à ±10 % ;
    - la liste de courses compte une seule fois la quantité totale cuisinée.

---

## 13. Laissé au constructeur

- Le schéma exact de la base et les noms techniques.
- La formule et les poids du score de satiété et du score global, avec des tests sur des cas types (§5.4).
- La méthode de recherche de la combinaison de la journée (§5.6, étape 4) et la règle de mise à l'échelle des ingrédients.
- La bibliothèque d'interface, le design visuel (avec les skills de design disponibles) et l'hébergeur de l'interface.
- Le mode d'authentification (lien magique ou mot de passe).
- La structure exacte du prompt d'amorçage, le nombre de recettes par appel, la stratégie de relecture.
- La liste initiale des ingrédients (200 à 300) et leurs rayons.

## 14. Hypothèses et questions ouvertes

Elles sont à confirmer par l'utilisateur, mais ne bloquent pas le démarrage.

- **H1. Plateforme.** Une PWA suffit, sans appli native.
- **H2. Notification et horizon.** Notification à 7 h 30 et horizon de 4 jours par défaut.
- **H3. Budgets.** Les budgets par repas sont saisis par l'utilisateur, sans valeur imposée.
- **H4. Modèle IA (V2).** Opus 5.5 par défaut, plafond IA de 5 €/mois. Le passage à un modèle moins cher reste possible. La V1 n'a pas besoin de clé API (§7).
- **H5. Valeurs nutritionnelles.** Les valeurs du §5.4 sont des repères généraux. Si l'utilisateur suit un avis médical ou diététique, celui-ci prime et les valeurs doivent être réglées en conséquence.

**Réponses reçues :**

- **Profil réel (reçu le 01/12).** Il sera aussi demandé dans l'appli au premier lancement (§4.1), et tout reste modifiable.
  - **Allergies :** aucune.
  - **Poisson :** non mangé. *Choix du concepteur :* les fruits de mer sont exclus aussi, à confirmer.
  - **Viandes :** surtout le poulet et le bœuf. La base d'amorçage n'utilise que ces deux viandes ; les autres en sont absentes.
  - **Protéines de soja texturées :** à découvrir. Une dizaine de recettes « découverte », avec la réhydratation expliquée pas à pas.
  - **Matériel :** complet.
  - **Budget :** environ 5 € par repas. C'est un plafond par repas.
  - **Plats sur plusieurs jours :** oui (§4.11).
  - **Cuisines préférées et objectif :** saisis dans l'appli.
- **Petit-déjeuner sauté (reçu le 02/12) :** accompagnement ajustable (§4.12).
- **Téléphone : iPhone.** L'appli vise d'abord Safari sur iOS. Les notifications exigent d'ajouter l'appli à l'écran d'accueil (iOS 16.4 ou plus), donc le **guidage de cette étape au premier lancement est une exigence de la V1**. Android n'est pas une cible de test.

---

## 15. Outils et skills pour le projet

| Étape | Outils |
|---|---|
| Plan d'implémentation | `superpowers:writing-plans` |
| Développement | `superpowers:test-driven-development` (algorithme et calculs), `superpowers:subagent-driven-development` ou `executing-plans`, `superpowers:verification-before-completion`, `code-review` |
| Base de données et serveur | Connecteur Supabase (déjà branché) ; plugin **supabase** (bonnes pratiques Postgres et RLS) à activer |
| Interface | Plugin **frontend-design** à activer ; `design-superpowers:design`, `design:ux-copy`, `design:accessibility-review` ; Figma pour les maquettes si besoin |
| IA | Skill `claude-api` (API Claude, sorties structurées, gestion des refus) |
| Appli native (si un jour on quitte la PWA) | Plugin **expo** |
