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
