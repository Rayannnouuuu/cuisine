# Plan 1 (cœur métier et données) : décisions prises et points reportés

*Rédigé le 01/12/2026 à la fin de l'exécution du plan 1, branche `claude/funny-albattani-03mgoh`.*

Ce document conserve les arbitrages pris pendant l'exécution. Il sert à les relire, à défaire ceux qui seraient mauvais et à démarrer les plans 2 et 3 sans rien perdre.

## État final

- **Ce qui est livré :** 18 tâches, chacune relue (conformité et qualité), puis une relecture finale de toute la branche, une vague de corrections et une relecture ciblée.
- **Tests :** `npm test` passe 249/249, `npm run typecheck` est propre (il couvre aussi `scripts/`), `npm run donnees:valider` (en mode strict) ne trouve aucune erreur.
- **Données :**
  - 271 ingrédients, reliés à Ciqual 2025 (archive officielle sur Zenodo, DOI 10.5281/zenodo.17550133) ;
  - 200 recettes : 45 petits-déjeuners, 35 collations, 120 plats.

## Décisions (dans l'ordre), avec leur coût si elles sont fausses

| # | Décision | Pourquoi | Coût si fausse |
|---|---|---|---|
| R1 | `PROFIL_TEST` d'abord local au test des calories, puis déplacé dans les fixtures | Ordre des tâches | Refactor trivial |
| R2 | Petits-déjeuners de test agrandis pour atteindre 690 kcal | Tolérances §5.3 atteignables | Fixtures seulement |
| R3 | Accès réseau à demander pour Ciqual | Réseau bloqué | Pause ponctuelle |
| R4 | Plancher de la cible = métabolisme de base arrondi au 10 supérieur, y compris pour une cible saisie | « Jamais sous le métabolisme de base » | 10 kcal de trop au maximum |
| R5 | `scoreGout` reçoit les ingrédients pour exclure les produits « placard » | Défaut du plan | Un argument de plus |
| R6 | La variété ne s'applique qu'aux nouvelles cuissons ; les restes en sont exemptés | §5.5 | Contrat d'API |
| R7 | Jamais deux fois la même recette cuisinée le même jour, même avec la variété relâchée | Évite les doublons | Moins de candidats |
| R8 | Plats de test ramenés à 20 min | Les fixtures doivent respecter les réglages par défaut | Fixtures seulement |
| R9 | Règle « 2 plats d'une même cuisine par jour » appliquée aux seuls déjeuner et dîner (donc jamais atteinte avec 2 repas principaux) | Sinon le petit-déjeuner et la collation, souvent « français », bloquent les plats français | Règle inactive ; elle redevient active s'il y a plus de repas principaux |
| R10 | Les kcal réelles des repas imposés comptent comme des repas passés dans les cibles | Évite des relâchements inutiles | Cible du créneau libre décalée |
| R11 | Avertissement `journee_hors_tolerance` quand la journée reste au-delà de ±10 % | Transparence | Avertissement en trop |
| R12 | `deplacerReste` prend en compte les ajustements du jour cible | Taille de portion juste | Paramètre optionnel |
| R13 | Une préparation qui perd sa dernière portion disparaît | Cohérence | Voir R24 |
| R14 | Le créneau libéré est recalculé à partir des kcal réelles | Journée à la cible | Écart de cible |
| R15 | Les ajustements du jour sont passés explicitement au remplacement | Ils ne sont pas reconstructibles | Le plan 2 doit les stocker |
| R16 | Un repas non « prévu » n'est jamais modifié (`repas_non_modifiable`) | Spec §4.4 | Aucun |
| R17 | Table Ciqual 2025 prise sur Zenodo (le site de l'ANSES était en maintenance) | Choix de l'utilisateur, puis version 2025 trouvée | Réimport possible avec le même script |
| R18 | Aucun ingrédient à 0 kcal, sauf les assaisonnements « placard » | Sinon, données fausses | Validateur plus strict |
| R19 | Protéines de soja texturées exprimées en poids réhydraté (seule entrée Ciqual disponible) | Contrainte des données | L'interface doit afficher le poids sec (÷ 2,5) |
| R20 | Calibrage des recettes (petit-déjeuner ≈ 460–600, collation ≈ 185–240, plat ≈ 600–720 kcal) | Cibles des profils A et B | Données |
| R21 | Les bouillons de viande portent les familles « viande » | Exclusion végétarienne fiable | Aucun |
| R22 | Le test d'acceptation injecte un poisson fictif pour vérifier l'exclusion du profil A, la base restant sans poisson | Profil de l'utilisateur | Aucun |
| R23 | Couche d'édition qui tient compte des restes (`edition.ts`), horizon incrémental, avertissements sur les kcal réelles, variété vers l'avant, restes sans contrainte de temps de cuisson | Relecture finale (C1, C2, I1–I5) | Retouches dans `edition.ts` |
| R24 | Défaut NB-1 reporté en tâche 1 du plan 2 (voir ci-dessous) | Une seule vague de corrections finale | Une préparation conservée avec la seule portion cuisinée |

Les décisions propres à l'agent de la vague finale (A à M) sont détaillées dans son rapport. G et B ont été acceptées ; K a été signalée, et elle est traitée par NB-1.

## À faire au début du plan 2 (serveur Supabase)

1. **NB-1 (important).** Cas : « Autre chose » sur un reste dont la cuisson est dans `historique`, et la portion ne peut être placée nulle part (`reste_perdu`). Aujourd'hui, la préparation est supprimée, mais le repas cuisiné de la veille garde son `preparationId`.

   Correctif : garder la préparation avec `[facteurs[0], …portions restantes]`, comme la décision G. Ajouter un test dans `edition.test.ts` où la cuisson se trouve dans `historique`.
2. **Contrat de persistance.** À stocker :
   - par jour : `PlanJour`, `AjustementsJour` et l'indicateur « approvisionné » ;
   - par repas : le `RepasPlanifie` complet ;
   - les préparations, avec l'invariant sur `facteurs`.

   À ne pas stocker : `ModeleGout`, qui se reconstruit à partir des retours.

   À définir : la politique de graine aléatoire et la fenêtre d'historique.
3. **Soirées.** Passer toute la fenêtre non approvisionnée en `dates`. Ne pas écraser les drapeaux (`relachements`, `avertissements`) déjà stockés des jours conservés (M-e).
4. **`verifierHorizon`.** Lui faire aussi signaler un lot dont la cuisson est désactivée ou mangée ailleurs alors que des portions sont encore prévues (M-a). Le serveur écrira les statuts directement.
5. **`reajusterJour`.** Il ne doit pas redimensionner les portions d'un lot déjà cuisiné (M-b).
6. **Portions achetées perdues.** Ajouter un canal d'avertissements à `PlanHorizon` pour signaler une portion achetée qui disparaît (M-c).
7. **Documentation.** Écrire dans la JSDoc de l'édition que `h` doit contenir tous les jours planifiés après `historique` (M-d).

## Pour le plan 3 (appli iPhone)

- Afficher le poids sec des protéines de soja texturées (÷ 2,5).
- Arrondir à l'affichage les unités fractionnaires (par exemple 2,7 œufs).
- 38 recettes donnent des quantités en dur dans leurs étapes : à adapter au facteur de portion.

## Décision produit en attente (utilisateur)

**Petit-déjeuner sauté (profil réel).** Le déjeuner devrait monter à environ 1 240 kcal, mais aucun plat ne le permet. La journée finit environ 386 kcal sous la cible ; elle est désormais signalée par `journee_allegee`. Trois options :
- ajouter des plats plus copieux ;
- permettre un accompagnement ajustable ;
- accepter une journée allégée ces jours-là.

## Points mineurs reportés (sans urgence)

- **Tests à durcir :**
  - bornes de `validerProfil` ;
  - cas limites de `ciblesRepas` ;
  - collation fibres seules ;
  - montants exacts dans deux tests de courses ;
  - un reste dans la plage dont la cuisson est hors plage ou approvisionnée.
- **Petites incohérences :**
  - `RAYONS` et `MATERIELS` non exhaustifs à la compilation ;
  - `chargerIngredients` copie le conditionnement en surface ;
  - le validateur ne borne pas `portionsMax` (≤ 4) ni `conservationJours` (≤ 3), utile pour la V2 et l'IA ;
  - 66 entrées Ciqual à 0 ne sont pas signalées dans le README ;
  - les féculents (pomme de terre, maïs) comptent dans les légumes.
- **Marges de couverture fines :**
  - 10 recettes découverte aux protéines de soja texturées, pour un minimum de 10 ;
  - 31 déjeuners compatibles avec le profil A, pour un minimum de 30.
