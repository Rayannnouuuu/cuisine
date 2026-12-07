# Plan 2 (serveur Supabase) : décisions prises et points reportés

*Rédigé le 07/12/2026 à la fin de l'exécution du plan 2, branche `claude/funny-albattani-03mgoh`.*

Ce document garde les arbitrages pris pendant l'exécution. Il sert à les relire, à défaire ceux qui seraient mauvais, et à démarrer le plan 3 (appli iPhone) sans rien perdre.

## État final

- **Code livré :** 13 tâches plus une tâche de données ajoutée (3b). Chacune a été relue (conformité et qualité). Une relecture finale de toute la branche a suivi, avant le déploiement, avec une seule vague de corrections et sa relecture.
- **Tests :** cœur 321/321, serveur 220/220. `npm run typecheck`, `npm run donnees:valider` et `npm run donnees:seed -- --verifier` passent.
- **Déploiement sur le projet `zqkiwacqihwqjsobofij` :**
  - 8 migrations appliquées, avec leur historique ;
  - données de référence identiques à l'octet près (10 accompagnements, 271 ingrédients, 210 recettes ; mêmes md5) ;
  - fonction `cuisine` active (version 2) ;
  - 3 tâches planifiées ;
  - clés VAPID générées dans Vault.
- **Vérification de bout en bout réelle** (`scripts/deploiement/verification-bout-en-bout.mjs`) : toutes les étapes au vert, et la base vidée ensuite (aucun compte, aucune ligne d'utilisateur).
- **Conseillers Supabase :** aucune erreur. Deux avertissements de sécurité, voulus, et deux remarques de performance, sans enjeu. Voir `supabase/README.md`.

## Décisions (dans l'ordre), avec leur coût si elles sont fausses

| # | Décision | Coût si fausse |
|---|---|---|
| P1 | Travail en place sur la branche dédiée | Aucun |
| P2 | Chaque fonction SQL révoque puis accorde explicitement EXECUTE | Test rouge, corrigé dans la tâche |
| P3 | `set search_path = ''` sur toutes les fonctions SQL | Aucun |
| C1 | Commande de test ciblée : `npm exec -w <paquet> -- vitest run …` | Aucun |
| C2 | `recalculerApresReglages` reprend les avertissements de `planifierHorizon` | Un avertissement perdu |
| C3 | `garderJoursInchanges` ne garde l'ancien jour que si les repas et les cibles sont égaux | Cibles périmées affichées |
| C4 | Accompagnement : la meilleure dose parmi celles qui tiennent le budget | Quelques variantes en plus |
| C5 | 10 collations copieuses ajoutées. Jours sans petit-déjeuner avec la variété relâchée : de 24/30 à 0/30 | Quelques recettes en plus |
| C6 | « Le plat seul reste préféré » : pénalité de score 0,25 sur les variantes garnies. 1,0 cassait l'acceptation. | Un accompagnement rare de trop |
| C7 | Un accompagnement ajouté un jour approvisionné apparaît dans les achats en plus | Une ligne d'achat de trop |
| C8 | Variantes générées aux budgets ×1,1 et ×1,25. Les accompagnements des repas actifs du jour sont interdits. | Quelques candidats en plus |
| C9 | « 0 repas garni les jours normaux » n'est pas une exigence | Aucun |
| C10 | Au recalcul, un accompagnement devenu interdit est retiré, même un jour approvisionné | Portions recalculées sur ce jour |
| C11 | Le test des avertissements du plan force un avertissement réel | Aucun |
| C12 | Défaut du plan corrigé : la notification est due dans l'heure qui suit l'heure choisie (07:31Z en hiver = 08:31 à Paris, donc non due) | Aucun |
| C13 | Formule de la notification due, décalée de l'heure choisie : elle marche aussi après 23 h | Aucun |
| C14 | La nuit, un jour stocké dont les repas n'ont pas changé est gardé tel quel | Cibles périmées si seule la répartition change |
| C15 | Fuseau horaire : uniquement un nom IANA (« +01:00 » serait lu à l'envers par Postgres) | Un fuseau exotique refusé |
| C16 | « Autre chose » enregistre un retour `autre_chose` (§4.3) | Un retour en double |
| C17 | Les recalculs portent sur tous les jours stockés à partir d'aujourd'hui, même au-delà d'un horizon raccourci | Jours au-delà de l'horizon encore visibles |
| C18 | Relecture finale de toute la branche avant le déploiement | Aucun |
| C19 | Un repas devient « mangé » une heure après son heure habituelle (§9.2 mis à jour) | Le petit-déjeuner reste remplaçable jusqu'à 08:30 |
| C20 | Empreintes des données de référence publiées pour prouver un chargement exact | Chargement à refaire |
| C21 | Deux résidus reportés à la tâche 1 du plan 3 (ci-dessous) | Un créneau vide ou un reste orphelin pendant les tests |
| C22 | Les projets récents n'accordent plus de droits par défaut sur les tables. Une migration `droits_api` les accorde explicitement, et le prélude de test reproduit ces défauts stricts. | Une migration de plus |

L'implémenteur de la tâche 12 a aussi tranché les points R1 à R9 (rapport de la tâche), tous validés en relecture :
- un journal facultatif, sans secret ;
- aucune écriture quand rien ne change ;
- l'en-tête `x-jeton-taches` impose le chemin des tâches ;
- le passage du matin crée les clés VAPID si elles manquent ;
- la date du résumé est celle de la notification due.

Pendant la vague finale, deux autres choix ont été validés :
- l'empreinte md5 est triée en `collate "C"` ;
- la validation des réglages se fait après le chargement de la référence.

## À faire au début du plan 3 (tâche 1)

1. **C21 (a) : collation introuvable.** Un jour modifié (repas sauté ou mangé ailleurs), la cible de la collation peut monter entre 668 et 1 242 kcal. Aucune collation n'y arrive : le créneau reste vide, et « Autre chose » sur ce créneau répond `repas_absent`. La sonde de bout en bout le montre sur 4 graines sur 20.

   Pistes :
   - plafonner la part de la collation dans le rééquilibrage ;
   - ou proposer la meilleure collation hors tolérance en le signalant ;
   - ou ouvrir l'accompagnement à la collation, ce qui demanderait une décision de l'utilisateur, puisque le §4.12 l'exclut.
2. **C21 (b) : reste orphelin.** Un reste prévu un jour approvisionné, dont la cuisson a lieu un jour non approvisionné, devient orphelin quand un changement de réglages replanifie la cuisson. Ça n'arrive que si la plage de courses ne commence pas au premier jour non approvisionné.

   Correctif probable : détacher ce reste comme en I-1.
3. **Cibles des jours conservés** (cause de C14). Dans `PlanJour.cibles.cibles`, il manque les créneaux occupés par des repas imposés, par exemple un dîner qui est un reste. C'est à régler avant que l'appli affiche une cible par repas.
4. **Frontière des 14 jours (M-3).** Au chargement, les préparations anciennes peuvent apparaître sans leurs jours. Les recalculs effacent aussi des lots anciens, que l'export perd. Seul l'historique est touché, pas les jours à venir.
5. **« Réactiver » un repas désactivé par erreur (M-4).** Aujourd'hui, le seul retour possible est « mangé », qui fige le repas.

## Pour l'appli iPhone (plan 3)

**Avant le premier lancement :**
- **Inscriptions :** une fois ton compte créé, fermer les inscriptions dans le tableau de bord Supabase (la base refuse déjà un second compte).
- **Script de vérification :** il ne marche plus une fois le vrai compte créé, puisqu'il crée un compte de test.

**À vérifier sur l'iPhone, avec un vrai envoi :**
- **Notification VAPID :** qu'Apple accepte le sujet `https://<projet>.supabase.co`. Sinon, passer à une adresse `mailto:`.
- **Délais réels :** sous 2 s pour l'écran du jour en 4G, sous 1 s pour « Autre chose ».

**Comportements à prendre en compte dans l'interface :**
- **L'heure après un repas :** le repas reste « prévu » pendant l'heure qui suit son heure habituelle. Régénérer ou rééquilibrer la journée peut alors encore le changer.
- **Choix de reprise :**
  - afficher le poids sec des protéines de soja texturées (÷ 2,5) ;
  - arrondir les unités ;
  - 38 recettes ont des quantités écrites dans leurs étapes.

**Côté client, encore à construire :**
- synchronisation des coches de la liste hors connexion ;
- abonnement push ;
- écrans d'export et de suppression.

## Points mineurs reportés (sans urgence)

**Tests à étoffer :**
- ordre des retours et des jours, union des achats sur plusieurs listes, filtres en `service_role` ;
- signature VAPID, cas nominaux de `regenerer` et de `desactive`, test HTTP à minuit à Paris.

**Petites incohérences du code :**
- champs d'écriture listés à la main (`aEcrire`) ;
- facteur de budget 1,1 défini trois fois ;
- `bonusAchetes` ignore l'accompagnement ;
- export en snake_case ;
- `dateLimite` d'une préparation non validée à l'écriture.

**Étiquettes de deux collations à revoir :** la protéine principale serait plutôt `laitier`.

**Réponses d'erreur à affiner :**
- OPTIONS répond 500 si la configuration de la fonction est incomplète ;
- un `profil_absent` renvoyé par la base devient une erreur 500.
