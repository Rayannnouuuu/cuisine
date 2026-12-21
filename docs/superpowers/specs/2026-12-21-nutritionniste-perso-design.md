# Nutritionniste perso — conception

Date : 21/12/2026. Statut : **approuvée** le 21/12 (« Oui je valide »), choix du constructeur compris. Approche et
grandes lignes approuvées le 21/12 (« Oui c'est parfait lance tout »), puis complétées par sa demande de plats plaisir.

## 1. Intention et pourquoi

L'appli ne doit plus être « une liste de courses glorifiée ». L'utilisateur veut un **nutritionniste personnel** au
service d'un objectif : **perdre du poids**. Ce côté passe avant tout le reste ; les repas et les courses restent, mais
au service de l'objectif.

Un nutritionniste, ici, c'est quelqu'un qui :
- part d'un objectif chiffré et d'un rythme raisonnable ;
- suit le poids dans le temps, sans s'affoler des variations d'un jour ;
- ajuste les apports selon les résultats réels, et explique pourquoi ;
- fait un point chaque semaine, avec des conseils concrets tirés de ce qui s'est passé ;
- fait manger des plats qu'on aime, en version saine, pour tenir sur la durée ;
- ne culpabilise pas après un écart.

Le but d'origine reste vrai : **limiter les fringales**, qui font échouer les pertes de poids.

## 2. Constats (état actuel)

- La cible calorique vient du profil (Mifflin-St Jeor × activité, déficit 5 à 20 %) ou d'une cible manuelle. Elle ne
  descend jamais sous le métabolisme de base (MB). Tout le plan de repas en découle.
- **Aucun suivi dans le temps** : le poids est un champ de Réglages ; ni poids visé, ni pesées, ni courbe, ni rythme,
  ni bilan. La cible ne réagit jamais aux résultats.
- **Profil réel** : la cible manuelle est déjà **au plancher du MB**. Une baisse automatique de la cible est donc
  impossible aujourd'hui ; le plancher baisse d'environ 10 kcal par kilo perdu.
- L'écran du jour affiche kcal, protéines et fibres. L'objectif protéines interne est 1,2 g × poids actuel.
- Les repas passés sont figés automatiquement en « mangé » : on ne sait pas distinguer « mangé comme prévu » de « pas
  signalé ». Seuls « mangé ailleurs » et « désactivé » sont des signaux explicites.
- La question « Fringale aujourd'hui ? » du cahier des charges (§3 étape 7, §5.7) n'a jamais été construite.
- Le catalogue compte 210 recettes : au plus 5 étapes, 15 min de préparation, souvent ~10 lignes d'ingrédients
  (épices comprises). Pas de steak à cheval ni de tartare ; un burger avec frites de patate douce existe.
- L'utilisateur a four, airfryer, plaques, micro-ondes, mixeur, cuiseur à riz.
- L'historique chargé par le serveur couvre 14 jours passés ; les tâches de nuit et du matin tournent déjà.

## 3. Objectifs, non-objectifs, anti-objectifs

### Objectifs

1. **Objectif chiffré** : poids de départ, poids visé, rythme de perte ; date estimée d'arrivée.
2. **Pesées** en un geste et **courbe** avec tendance lissée.
3. **Cible calorique adaptative** : ajustée selon la perte réelle, toujours expliquée, jamais sous le MB.
4. **Bilan de la semaine** avec au plus deux conseils concrets.
5. **Priorité aux protéines** pendant la perte (objectif protéines visible, planificateur qui en tient compte).
6. **Fringales et écarts** : question du soir en un tapotement, bouton « J'ai craqué » en trois tailles.
7. **Plats plaisir** : versions saines de plats aimés (frites, steak à cheval, tartare…), proposées régulièrement.
8. **Simplicité** : les nouveaux plats restent faciles (« sinon j'aurai la flemme »).
9. **Navigation** recentrée : Progrès devant, Courses derrière les onglets nutrition.

### Non-objectifs

- Journal alimentaire détaillé (pesée de chaque aliment, scan de code-barres).
- Conseil médical, régimes thérapeutiques, suivi de troubles du comportement alimentaire.
- Coach conversationnel par IA (voir §5).
- Ajout de recettes par l'utilisateur dans l'appli : il demande de nouveaux plats en session de travail.
- Suivi de l'activité physique, des mensurations ou du sommeil.
- Nouvelles notifications (le bilan est visible dans Progrès).

### Anti-objectifs (échec même si « ça marche »)

- **Corvée** : peser, répondre ou signaler doit prendre quelques secondes, jamais obligatoire.
- **Déficit trop fort** : rythme plafonné, cible jamais sous le MB. Une restriction excessive augmente les fringales.
- **Culpabilisation** : un écart ne déclenche ni compensation ni reproche ; le ton reste bienveillant.
- **Yo-yo de la cible** : la cible ne change pas à chaque pesée.
- **Chiffres faux présentés comme exacts** : tendance, date et cible restent des estimations (« ≈ »).
- **Plats compliqués** : un plat plaisir qui demande 40 min et 12 ingrédients ne sera jamais cuisiné.

## 4. Contraintes

- Monorepo existant : cœur pur (`packages/core`), logique serveur (`packages/serveur`, fonction Edge `cuisine`),
  appli React/PWA (`packages/appli`), Supabase (RLS partout). Tests Vitest à chaque niveau, e2e via le serveur simulé.
- Une migration déjà appliquée n'est jamais modifiée : tout passe par de nouvelles migrations.
- Les valeurs nutritionnelles sont toujours calculées depuis Ciqual et la table d'ingrédients, jamais saisies à la main.
- Données de référence (recettes, ingrédients) : `data/` puis `npm run donnees:seed` (nouvelle migration générée),
  `npm run donnees:valider`.
- Ordre de déploiement : migration → fonction → appli ; l'appli déjà installée reste compatible avec la nouvelle
  fonction.
- Utilisateur unique, iPhone, français, thème clair existant. Aucune donnée personnelle dans le dépôt.
- Les écrans réutilisent les composants et styles existants ; nouveau CSS dans `src/styles/<fonction>.css`.

## 5. Approches considérées

| Approche | Ce que ça donne | Compromis |
|---|---|---|
| **A. Coach à règles dans l'appli** (retenue) | Pesées, tendance, règles d'ajustement, bilan et conseils calculés par le cœur | Prévisible, testable, gratuit, hors ligne en lecture ; conseils moins « humains » |
| B. Coach conversationnel par IA | Un chat qui commente et conseille | Clé d'API, coût, données santé envoyées à un tiers, chiffres non garantis (contraire à la règle Ciqual) |
| C. Journal alimentaire complet | Saisie de tout ce qui est mangé | Précis mais corvée : anti-objectif n° 1 du projet |

A a été choisie par l'utilisateur (design approuvé le 21/12). B pourra s'ajouter plus tard par-dessus A.

## 6. Ce que l'utilisateur voit et fait

### 6.1 Objectif

- Champs : **poids visé** (kg, une décimale) et **rythme** : 0,25, 0,5 ou 0,75 kg par semaine (0,5 par défaut).
- Poids de départ = première pesée (ou poids du profil) à la date où l'objectif est créé.
- Plafonds : rythme ≤ 1 % du poids actuel par semaine ; un rythme dont la cible tomberait sous le MB est proposé
  grisé avec « limité par ton métabolisme de base ».
- **Cible de départ** : dépense estimée − rythme × 7 700 kcal ÷ 7, bornée au MB, arrondie à 10 kcal. L'écran
  montre la cible actuelle et la cible proposée avant d'enregistrer.
- **Date estimée** : (poids de tendance − poids visé) ÷ rythme, affichée « ≈ mi-avril », recalculée avec la pente réelle
  quand il y a assez de pesées (mêmes conditions que §6.4 : au moins 3 pesées sur au moins 14 jours) et qu'elle est
  une perte.
- L'objectif n'existe qu'avec l'objectif de profil « perte ». Passer en maintien ou en prise met l'objectif en pause
  (cible adaptative arrêtée, courbe toujours visible).
- **Objectif atteint** (tendance ≤ poids visé) : Progrès félicite et propose, en un tapotement, de passer en maintien ;
  la cible adaptative s'arrête jusqu'à un nouvel objectif.
- Où : écran Progrès (création, modification) et une section « Objectif » dans Réglages. Le premier lancement gagne
  une étape « Ton objectif » quand l'objectif est la perte.
- Mention fixe : « Repères généraux, pas un avis médical. »

### 6.2 Pesées

- Bouton « Me peser » dans Progrès : un champ kg (une décimale, 30 à 300), date du jour, un tapotement pour enregistrer.
- Une pesée par jour (la dernière remplace) ; les pesées des 7 derniers jours se corrigent ou se suppriment.
- Conseil affiché : « Le matin, à jeun, une fois par semaine suffit. » Rien n'est obligatoire.
- Réseau nécessaire pour enregistrer, comme les autres actions.

### 6.3 Écran Progrès

```
┌────────────────────────────────────┐
│ Progrès                            │
│ Aujourd'hui : 1 240 / 2 140 kcal · │
│ Prochain : dîner, Steak à cheval  >│
├────────────────────────────────────┤
│ Objectif  ≈ −6,4 kg sur 18 kg      │
│ ████████░░░░░░░░░░  36 %           │
│ Arrivée estimée : ≈ mi-mai         │
│ [ Me peser ]                       │
├────────────────────────────────────┤
│ Courbe (8 semaines)                │
│  •  •                              │
│     ‾‾‾‾\__ •  tendance            │
│  - - - - - - -  rythme prévu       │
├────────────────────────────────────┤
│ Ta cible : ≈ 2 140 kcal            │
│ Inchangée : tu perds ≈ 0,6 kg/sem, │
│ dans le rythme prévu.              │
├────────────────────────────────────┤
│ Bilan de la semaine dernière     > │
└────────────────────────────────────┘
```

- En tête, un résumé du jour (kcal mangées et prévues, prochain repas) qui ouvre Aujourd'hui.
- Courbe : points des pesées, ligne de tendance, ligne pointillée du rythme prévu depuis le départ ; 8 semaines par
  défaut, toute la période en un tapotement. Dessin SVG maison, aux couleurs du thème.
- Sans objectif : une carte « Fixe ton objectif » à la place des cartes objectif, cible et bilan.

### 6.4 Cible adaptative

- **Tendance** : moyenne mobile exponentielle des pesées, lissage 10 % par jour (jours sans pesée interpolés).
- **Pente** : régression linéaire de la tendance sur les 21 derniers jours, en kg par semaine.
- **Quand** : chaque nuit de dimanche à lundi (tâche de nuit), si au moins 3 pesées couvrent au moins 14 jours depuis
  le départ ou le dernier changement, et si aucun changement n'a eu lieu depuis 14 jours.
- **Règle** (rythme visé r, perte mesurée p = −pente) :
  - p < 0,5 × r (y compris prise de poids) : cible − 100 kcal, si cible − 100 ≥ MB recalculé au poids de tendance ;
    sinon inchangée, avec l'explication « déjà à ton plancher ».
  - p > 1,5 × r, ou p > 1 % du poids par semaine : cible + 100 kcal.
  - Sinon : inchangée.
- Chaque décision est enregistrée (date, ancienne et nouvelle cible, raison, pente, rythme) et affichée dans Progrès
  en une phrase (« Tu perds ≈ 0,2 kg par semaine pour 0,5 prévu : cible baissée de 100 kcal. »).
- La cible pilotée est la cible manuelle du profil. La modifier à la main dans Réglages relance le délai de 14 jours.
- Le poids du profil suit le poids de tendance à chaque contrôle hebdomadaire (MB, plancher et objectif protéines à
  jour), sans replanifier si la cible ne change pas.
- Un changement de cible replanifie les jours non approvisionnés, comme un changement de cibles aujourd'hui.

### 6.5 Bilan de la semaine

- Semaine du lundi au dimanche ; le bilan de la semaine écoulée apparaît le lundi ; la semaine en cours se consulte en
  partiel.
- Contenu :
  - poids : tendance du lundi au dimanche, écart en kg ;
  - repas : pris comme prévu (non signalés), mangés ailleurs, désactivés ;
  - écarts : nombre et tailles ;
  - fringales : jours avec fringale et moments ;
  - protéines : moyenne par jour et jours où l'objectif est atteint ; fibres en moyenne ;
  - cible : changement éventuel.
- **Au plus deux conseils**, choisis par priorité dans une liste de règles fixes (texte seulement, ton bienveillant) :
  1. fringales du soir au moins 3 jours : collation ou dîner plus rassasiants ;
  2. fringales de l'après-midi au moins 3 jours : avancer ou activer la collation ;
  3. fringales du matin au moins 3 jours : plus de protéines au petit-déjeuner ;
  4. au moins 3 écarts : un plat plaisir de plus dans la semaine, repas plus copieux ;
  5. objectif protéines manqué au moins 4 jours : piste concrète (skyr, œufs, légumineuses) ;
  6. même créneau mangé ailleurs ou désactivé au moins 3 fois : le dire et proposer de le désactiver ces jours-là ;
  7. aucune pesée depuis 10 jours : rappel doux ;
  8. perte plus rapide que prévu : expliquer la hausse de la cible ;
  9. rien à signaler : un encouragement tiré d'un chiffre réel.

### 6.6 Protéines

- **Objectif protéines** pendant la perte : 1,6 g × poids visé, borné à 90–180 g par jour (sans objectif : 1,2 g ×
  poids, comme aujourd'hui).
- Aujourd'hui affiche « Protéines ≈ 112 / 144 g ».
- Le planificateur favorise davantage les protéines pendant la perte, sans casser calories, budget ni variété.
- Critère : sur le profil réel simulé sur 4 semaines, la moyenne quotidienne de protéines augmente d'au moins 10 %
  par rapport au planificateur actuel, sans repas manquant de plus ni dépassement du budget de la semaine.

### 6.7 Fringales et « J'ai craqué »

- Sur Aujourd'hui, à partir de l'heure du dîner : « Fringale aujourd'hui ? » avec Non · Matin · Après-midi · Soir
  (plusieurs moments possibles, modifiable jusqu'au lendemain). Elle disparaît une fois répondue ; on peut l'ignorer.
- Bouton « J'ai craqué » toujours présent sur Aujourd'hui : Petit (≈ 200 kcal), Moyen (≈ 500 kcal), Gros (≈ 1 000 kcal),
  avec un exemple pour chaque taille.
- Effet : compté dans les kcal du jour affichées ; **aucune compensation** sur les repas suivants ni les jours
  suivants ; message « Pas de souci : on reprend au prochain repas, rien à compenser. » Annulable le jour même.
- Fringales et écarts nourrissent le bilan ; ils n'entrent pas dans la cible adaptative (le poids seul la pilote).

### 6.8 Plats plaisir

- Nouvelle étiquette `plaisir` (libellé « Plaisir »), filtre dans l'onglet Recettes.
- Au moins : **steak à cheval et frites**, **tartare de bœuf préparé, frites et salade**, **steak-frites**. En plus,
  au choix du constructeur dans le même esprit : poulet-frites, fish and chips au four, kebab maison au poulet,
  croque-monsieur et salade, pizza express sur pain pita.
- Version saine : bœuf haché à 5 % de matières grasses, frites surgelées au four ou à l'airfryer (ou pommes de terre
  fraîches avec une cuillère d'huile), toujours une portion de légumes ou de salade, sauce allégée (yaourt, moutarde).
- Tartare « préparé » : bœuf haché frais 5 % (rayon boucherie, à consommer le jour même), assaisonné simplement
  (moutarde, cornichons, échalote ou oignon, câpres si présentes) ; jamais en reste (une portion, conservation 0).
- Fréquence visée : **1 à 3 plats plaisir par semaine** en moyenne, jamais deux plats plaisir deux jours de suite
  (même s'ils sont différents), sans dépasser la cible
  ni le budget (portion ajustée comme les autres plats). Mécanisme laissé au constructeur (bonus dans le choix,
  variété propre) ; critère mesuré par simulation sur 4 semaines du profil réel.

### 6.9 Simplicité

- Chaque nouveau plat : au plus 4 étapes, 10 min de préparation, 30 min au total, 8 lignes d'ingrédients
  (assaisonnements compris), matériel courant (four ou airfryer, plaques). Contrôlé par la validation des données
  pour l'étiquette `plaisir`.
- Le catalogue existant n'est pas réécrit.

### 6.10 Navigation

- Onglets : **Progrès · Aujourd'hui · Recettes · Courses · Réglages**. L'appli s'ouvre sur Progrès ; la notification
  du matin ouvre Aujourd'hui.

## 7. Données et serveur (décidé)

- Nouvelles tables, propriétaire seul (RLS), supprimées avec le compte, incluses dans l'export :
  - `pesee` (utilisateur, date, poids_kg, clé (utilisateur, date)) ;
  - `fringale` (utilisateur, date, moments) ;
  - `ecart` (utilisateur, id, date, taille petit / moyen / gros) ;
  - `ajustement_cible` (utilisateur, date, ancienne et nouvelle cible, raison, pente, rythme).
- Profil : champ facultatif `objectifPoids` (poids visé, rythme, poids et date de départ), validé côté serveur.
- Calculs dans le cœur, purs et testés : tendance, pente, décision d'ajustement, date estimée, objectif protéines,
  bilan et conseils.
- Serveur : nouvelles actions (pesée, fringale, écart, objectif, données de Progrès) ; la tâche de nuit du lundi lance
  le contrôle de la cible ; les RPC de chargement et d'enregistrement s'étendent aux nouvelles tables par une nouvelle
  migration.
- Recettes : ajoutées dans `data/recettes/plats.json` (et ingrédients manquants dans `data/ingredients.json`, codes
  Ciqual), puis migration générée.

## 8. Laissé au constructeur

- Découpage technique (RPC dédiée ou extension des RPC existantes), forme exacte des réponses du serveur.
- Mise en page fine dans le style existant, dessin de la courbe, libellés et phrases des conseils (français,
  bienveillants, courts).
- Poids exact des protéines et des plats plaisir dans le choix des repas, tant que les critères §6.6 et §6.8 tiennent.
- Liste exacte des plats plaisir au-delà des trois imposés, quantités, exemples des tailles d'écart.

## 9. Critères de réussite

- Peser, répondre à la fringale ou signaler un écart : un écran, au plus deux tapotements après la saisie.
- Sur données simulées, la cible ne bouge jamais plus d'une fois par 14 jours, ne passe jamais sous le MB, et la règle
  §6.4 est respectée dans chaque cas (lente, dans le rythme, rapide, prise de poids, plancher atteint).
- Critères de simulation §6.6 et §6.8 tenus sur le profil réel (simulation locale, données personnelles hors dépôt).
- Tous les tests, le typage, la construction et l'e2e passent ; l'appli installée reste compatible pendant le
  déploiement.
