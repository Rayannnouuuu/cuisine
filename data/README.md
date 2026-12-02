# Données

## Nutrition (Ciqual)

- Source : Anses. *Table de composition nutritionnelle des aliments Ciqual 2025* (fichiers XML du 03/11/2025).
- Archive : Zenodo, DOI [10.5281/zenodo.17550133](https://doi.org/10.5281/zenodo.17550133).
- Licence (vérifiée le 01/12/2026) : l'archive Zenodo de Ciqual 2025 est publiée sous CC-BY-4.0 ; l'Anses diffuse aussi Ciqual sur data.gouv.fr sous Licence Ouverte / Open Licence (Etalab), version 2020. Les deux imposent de citer la source : « Anses. Table de composition nutritionnelle des aliments Ciqual 2025 ».
- Génération : `npm run donnees:ciqual -- data/sources/ciqual` (les XML bruts, dans `data/sources/`, ne sont pas versionnés).
- `ciqual-extrait.json` : tous les aliments, indexés par code Ciqual, avec 6 constituants pour 100 g (kcal, protéines, glucides, lipides, sucres, fibres).

Conventions :

- Quantités des recettes à l'état acheté (cru) ; les valeurs Ciqual sont utilisées telles quelles pour 100 g de l'aliment désigné.
- `traces` vaut 0 ; `< x` vaut x / 2 ; `-` ou valeur vide vaut 0.
- Valeurs arrondies à 2 décimales.
- Une quantité en `ml` compte pour autant de grammes (1 ml = 1 g), y compris pour l'huile (densité réelle ≈ 0,92) : les kcal d'une ligne d'huile sont surestimées d'environ 9 %, ce qui reste du côté prudent.

## Prix

Prix = estimations moyennes pour un supermarché français, fin 2026.

## Ingrédients (`ingredients.json`)

- Environ 270 ingrédients de supermarché, triés par rayon puis par identifiant ; chaque entrée pointe vers l'entrée Ciqual **crue** la plus proche (ou « en conserve, égoutté », « surgelé, cru » pour les conserves et surgelés).
- Aucune entrée Ciqual à 0 kcal, sauf les assaisonnements de placard sans famille (sel). `npm run donnees:valider` le vérifie.
- Pâtes et nouilles : quantités et prix au poids **sec** (cru).

## Exception : PST

Ciqual 2025 ne contient que « Protéine de soja texturée, réhydratée » (code 20591). L'ingrédient `pst` est donc exprimé en **poids réhydraté** : prix au kilo réhydraté = prix au kilo du produit sec ÷ 2,5 ; conditionnement = taille du paquet sec × 2,5. Exemple : paquet sec de 300 g à 9 €/kg → 3,60 €/kg réhydraté, conditionnement de 750 g. Dans les recettes, on indique les grammes réhydratés.

## Approximations Ciqual

Ingrédients sans entrée Ciqual propre (ou à 0 kcal) : on utilise l'entrée la plus proche, nommée ici.

- garam masala, ras el-hanout : curry en poudre (11005)
- za'atar : thym séché (11038) ; sumac, paprika fumé : paprika en poudre (11049)
- skyr : fromage frais type petit suisse, nature, 0 % MG (19663)
- ricotta : fromage frais nature à tartiner allégé (12069) ; fromage frais nature : même famille, non allégé (12068)
- halloumi : feta (12066)
- naan : pain pita (7180)
- fruits rouges surgelés : framboise crue (13015) ; mangue surgelée : mangue crue (13025)
- edamame surgelé : fève pelée surgelée crue (20541)
- haricots noirs en conserve : haricot rouge appertisé égoutté (20524)
- tous les formats de pâtes, nouilles udon : pâtes sèches standard crues (9810) ; riz rond (risotto) : riz blanc cru (9100)
- couscous : graine de couscous précuite, à cuire (9681)
- confiture de fruits : confiture de mûre (30990)
- mélange cinq-épices : quatre épices, poudre (11056)
- compote de pomme sans sucres ajoutés : compote de pomme, préemballée (13038 ; 107 kcal pour 100 g, sucrée : valeur un peu haute)
- sauce piquante, câpres, tomates séchées, ciboulette séchée : non repris (entrées à 0 kcal)

## Accompagnements

`accompagnements.json` : aliments d'appoint ajustables (§4.12), par pas (ex. 30 g de pain, 1 pomme), de `pasMin` à `pasMax` pas, jamais à la collation.
Quand un plat est à plus de 10 % sous sa cible, le planificateur propose au plus 2 variantes avec la dose qui rapproche le plus le total de la cible, dans le budget et hors exclusions.
Chaque entrée doit rester entre 60 et 360 kcal à `pasMin` et à `pasMax` (contrôlé par `npm run donnees:valider`).
