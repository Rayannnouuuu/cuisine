# Données

## Nutrition (Ciqual)

- Source : Anses. *Table de composition nutritionnelle des aliments Ciqual 2025* (fichiers XML du 03/11/2025).
- Archive : Zenodo, DOI [10.5281/zenodo.17550133](https://doi.org/10.5281/zenodo.17550133).
- Licence : CC-BY-4.0 (attribution obligatoire).
- Génération : `npm run donnees:ciqual -- data/sources/ciqual` (les XML bruts, dans `data/sources/`, ne sont pas versionnés).
- `ciqual-extrait.json` : tous les aliments, indexés par code Ciqual, avec 6 constituants pour 100 g (kcal, protéines, glucides, lipides, sucres, fibres).

Conventions :

- Quantités des recettes à l'état acheté (cru) ; les valeurs Ciqual sont utilisées telles quelles pour 100 g de l'aliment désigné.
- `traces` vaut 0 ; `< x` vaut x / 2 ; `-` ou valeur vide vaut 0.
- Valeurs arrondies à 2 décimales.

## Prix

Prix = estimations moyennes pour un supermarché français, fin 2026.

## Ingrédients (`ingredients.json`)

- Environ 240 ingrédients de supermarché, triés par rayon puis par identifiant ; chaque entrée pointe vers l'entrée Ciqual **crue** la plus proche (ou « en conserve, égoutté », « surgelé, cru » pour les conserves et surgelés).
- Aucune entrée Ciqual entièrement à zéro, sauf les assaisonnements de placard sans famille (sel). `npm run donnees:valider` le vérifie.
- Quelques épices sans entrée propre dans Ciqual utilisent l'entrée la plus proche (garam masala et ras el-hanout : curry en poudre ; za'atar : thym séché ; sumac : paprika ; paprika fumé : paprika). Les quantités sont de l'ordre du gramme.

## Exception : PST

Ciqual 2025 ne contient que « Protéine de soja texturée, réhydratée » (code 20591). L'ingrédient `pst` est donc exprimé en **poids réhydraté** : prix au kilo réhydraté = prix au kilo du produit sec ÷ 2,5 ; conditionnement = taille du paquet sec × 2,5. Exemple : paquet sec de 300 g à 9 €/kg → 3,60 €/kg réhydraté, conditionnement de 750 g. Dans les recettes, on indique les grammes réhydratés.
