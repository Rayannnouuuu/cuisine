# DESIGN.md — charte « Potager » de l'appli

Référence de tout écran de l'appli. Elle découle du §9.1 du cahier des charges et des maquettes
`docs/design/potager/` (`potager-charte`, `potager-aujourdhui`, `potager-recette`, `potager-sombre`).
Les jetons et les classes décrits ici sont définis dans `src/styles.css` ; les formats de nombres dans `src/affichage.ts`.
Un nouvel écran se construit avec ces classes. Si une classe manque, on l'ajoute à `styles.css`, et ici, plutôt que
d'écrire un style en ligne.

## 1. Esprit et règles absolues

Doux, généreux, de saison. Sobre et épuré. Chaque repas a sa couleur, sur de grands modules arrondis. Le prochain
repas est toujours le plus grand module.

| Toujours | Jamais |
|---|---|
| Modules arrondis à **22 px** | Ombre (`box-shadow`, `text-shadow`, `filter: drop-shadow`) |
| Pilules d'au moins **44 px** de haut | Filet : trait de séparation, bordure de carte, `<hr>` |
| Chiffres tabulaires (posé sur `body`) | Emoji, y compris dans les libellés et les messages |
| « ≈ » devant toute valeur de kcal ou de coût | Dégradé (`linear-gradient`…) |
| Couleurs par jetons (`var(--…)`) | Couleur écrite en dur dans un composant |
| Texte en unités relatives (jetons `--t-…`) | Taille de texte en `px` fixes |
| Un libellé à côté de chaque pastille de satiété | Une information portée par la couleur seule |

**Seul trait toléré :** le contour de 1 px (`--ligne`) de la barre de navigation flottante, repris de la maquette.
Elle flotte au-dessus du contenu qui défile, et ce contour l'en détache sans ombre.

## 2. Couleurs

**Thème clair imposé (09/12)** : l'appli reste claire même quand l'iPhone est en mode sombre (`color-scheme: light`,
`theme-color` unique). Les colonnes « sombre » ci-dessous décrivent des jetons gardés mais inactifs : ils ne
s'appliquent que sous `:root[data-theme='sombre']`, que rien ne pose aujourd'hui.
Les valeurs du §9.1 sont exactes. Les quatre dernières lignes viennent des maquettes.

| Jeton | Rôle | Clair | Sombre |
|---|---|---|---|
| `--fond` | Fond de l'écran ; fond des champs et des pilules secondaires posés sur une surface | `#FAF7F2` | `#13120F` |
| `--surface` | Modules neutres (résumé, formulaires, listes), barre, feuille | `#FFFFFF` | `#1C1A16` |
| `--texte` | Texte principal | `#26231F` | `#F1ECE4` |
| `--texte-secondaire` | Dates, créneaux, unités, aides, repas passés | `#5F5951` | `#B3AA9C` |
| `--action` | Bouton principal, pastilles pleines, contour de focus, surtitre | `#2E5E3E` | `#9CC9A6` |
| `--sur-action` | Texte sur `--action` (blanc en clair, foncé en sombre) | `#FFFFFF` | `#13120F` |
| `--avoine` | Petit-déjeuner | `#F3E9D2` | `#2B2619` |
| `--pistache` | Déjeuner ; onglet actif de la barre ; message d'information | `#E1EAD3` | `#222A1D` |
| `--abricot` | Collation ; message d'erreur | `#F8E0CC` | `#2E2119` |
| `--figue` | Dîner | `#EBDDE5` | `#2A2026` |
| `--puce` | Puces et pilules posées sur un module couleur | `#FFFFFF` | `#3A352C` |
| `--ligne` | Contour de la barre flottante, et rien d'autre | `#ECE6DC` | `#2C2924` |
| `--contour-champ` | Contour des champs de saisie (3:1 au moins, WCAG 1.4.11) | `#8C8478` | `#857D71` |
| `--pastille-vide` | Pastille de satiété vide, poignée de feuille | `#26231F` à 16 % | `#F1ECE4` à 20 % |
| `--voile` | Fond translucide derrière une feuille (aplat, pas un dégradé) | `#13120F` à 36 % | noir à 50 % |

Couleur d'un repas : classes `couleur-petit_dejeuner`, `couleur-dejeuner`, `couleur-collation`, `couleur-diner`,
nommées d'après `Creneau`. On écrit donc `className={`module couleur-${repas.creneau}`}`.

### Contrastes (WCAG AA : 4,5 pour le texte, 3 pour les éléments d'interface)

| Texte → sur | fond | surface | avoine | pistache | abricot | figue | puce |
|---|---|---|---|---|---|---|---|
| `--texte`, clair | 14,6 | 15,6 | 13,0 | 12,6 | 12,3 | 11,9 | 15,6 |
| `--texte-secondaire`, clair | 6,5 | 6,9 | 5,7 | 5,6 | 5,5 | 5,3 | 6,9 |
| `--action`, clair | 7,1 | 7,5 | 6,2 | 6,1 | 5,9 | 5,7 | 7,5 |
| `--texte`, sombre | 15,9 | 14,8 | 12,8 | 12,6 | 13,3 | 13,4 | 10,4 |
| `--texte-secondaire`, sombre | 8,2 | 7,6 | 6,6 | 6,5 | 6,8 | 6,9 | 5,3 |
| `--action`, sombre | 10,1 | 9,4 | 8,1 | 8,0 | 8,4 | 8,5 | 6,6 |

`--sur-action` sur `--action` : 7,5 en clair, 10,1 en sombre. Toutes les paires de la charte passent AA, petit texte
compris. Une nouvelle paire se vérifie avant usage.

**Champs de saisie.** Le contraste entre `--fond` et `--surface` n'est que de 1,07 : un champ a donc un contour de 1 px
`--contour-champ` (`#8C8478` en clair, 3,7 sur `--surface` et 3,5 sur `--fond` ; `#857D71` en sombre, 4,3 et 4,6), pour
respecter WCAG 1.4.11 (contraste des composants, 3:1). C'est la seconde exception à « ni filet », avec le contour de la
barre flottante. Il garde aussi un libellé visible au-dessus et un contour de focus de 2 px `--action`.

## 3. Typographie

**Police :** Plus Jakarta Sans 400, 500, 600 et 700, embarquée par `@fontsource` (sous-ensemble latin : français, `€`,
`œ`, espaces fines). Aucun appel à Google Fonts. Elle est précachée par le service worker.

**Échelle.** Les tailles sont des jetons `--t-…`. Ils valent la taille de la maquette à la taille de texte par défaut,
et suivent la taille choisie par l'utilisateur :
- dans un navigateur, `--u` vaut `1rem / 16` ;
- sur iPhone, la racine prend `font: -apple-system-body`, la taille de texte du système, et `--u` vaut `1rem / 17`.

| Jeton | Maquette | Graisse, interligne | Usage |
|---|---|---|---|
| `--t-titre` | 30 px | 700, 1,1, −0,03 em | Titre d'écran `h1` (`.titre-ecran`), plafonné à 12 vw |
| `--t-titre-fiche` | 26 px | 700, 1,15, −0,025 em | Nom de la recette (fiche) |
| `--t-titre-module` | 22 px | 700, 1,2, −0,02 em | Repas du grand module |
| `--t-chiffre` | 20 px | 700 | Chiffre mis en avant (tuiles de la fiche : 18 à 20) |
| `--t-titre-carte` | 17 px | 700, 1,25 | Repas d'un module large |
| `--t-corps` | 15 px | 400, 1,5 | Texte courant, listes, boutons, repas d'un petit module (700) |
| `--t-detail` | 14 px | 600 | « 966 kcal · ≈ 2,60 € » du grand module, messages |
| `--t-legende` | 13 px | 500 à 600 | Date du jour, chiffres d'un petit module, aides |
| `--t-etiquette` | 12 px | 600 | Créneau et heure, puces, libellé de satiété, surtitre (700, capitales, +0,1 em) |
| `--t-micro` | 11 px | 400 à 700 | Unités du résumé, libellés de la barre (plafonnés à 15 px et à 3,2 vw) |
| `--t-champ` | 16 px | 400 | Champs de saisie, jamais sous 16 px (sinon Safari zoome au focus) |

Les titres sont en casse de phrase (« Liste de courses »), jamais en capitales, sauf le surtitre.
`h1`, `h2`, `h3`, `p`, `li` et `label` coupent les mots trop longs (`overflow-wrap: anywhere`, césure française) : rien
ne déborde, même à 200 % sur 320 px. Un seul `h1` par écran (`EnTete`).

## 4. Espacements, rayons, mise en page

| Jeton | Valeur | Usage |
|---|---|---|
| `--e-1` … `--e-8` | 4, 8, 12, 16, 20, 24, 32 px | Écarts et marges internes |
| `--gouttiere` | 20 px | Marges latérales de l'écran et de la feuille |
| `--r-module` | 22 px | Modules (repas, résumé, formulaires, listes) |
| `--r-tuile` | 18 px | Tuiles de chiffres, encadrés, messages |
| `--r-champ` | 16 px | Champs de saisie |
| `--r-feuille` | 28 px | Coins hauts de la feuille |
| `--r-barre` | 32 px | Barre de navigation (onglets : 24 px) |
| `--r-pilule` | 999 px | Pilules et puces |
| `--cible` | 44 px | Hauteur minimale de toute cible tactile |

Écarts tirés des maquettes : 14 px entre les blocs d'un écran (`.ecran`), 10 px entre les modules de la grille, 8 px
dans un petit module, 10 px dans le grand, 6 px entre les puces.

**Mise en page.** `.appli` centre le contenu (480 px au plus), applique la gouttière et les zones sûres
(`env(safe-area-inset-*)`). `.appli--avec-barre` réserve la place de la barre flottante en bas. L'écran est conçu pour
390 pt de large et doit rester sans défilement horizontal à 320 px, texte à 200 %. Quand la place manque, le
contenu passe à la ligne ou sur une colonne ; il ne coupe jamais un mot au milieu (hors césure) et ne serre jamais un
nom dans une colonne étroite.

## 5. Nombres, unités, dates

Toujours par `src/affichage.ts`, jamais à la main :

| Fonction | Exemple |
|---|---|
| `kcal(n)` | `≈ 2 760 kcal` |
| `euros(n)` | `≈ 6,80 €` |
| `nombre(n, d)` | `2 760`, `6,80` (sans « ≈ » : protéines, fibres, grammes) |
| `quantite(ligne, ing, facteur)` | `415 g`, `1,2 kg`, `250 ml`, `3 œufs` (jamais « 2,7 œufs ») |
| `poidsSec(ing, g)` | `≈ 40 g sec` pour les protéines de soja texturées |
| `satiete(score)` | `{ niveau: 2, libelle: 'Cale bien' }` |
| `avertissement(code)` | phrase française ; code inconnu : `Remarque : <code>` |
| `dateLongue(iso)`, `majuscule()` | `jeudi 10 décembre`, `Mardi 1 décembre` |
| `heure('12:30')` | `12 h 30` |
| `planGarde(le, horsLigne)` | `Plan enregistré sur ton téléphone le mardi 8 décembre à 7 h 31.` |
| `NOMS_CRENEAUX` | `petit-déjeuner`, `déjeuner`, `collation`, `dîner` |

Typographie des nombres : les milliers sont séparés par l'espace fine insécable de fr-FR (U+202F). Une espace
insécable (U+00A0) suit « ≈ » et précède l'unité, pour qu'une valeur ne soit jamais coupée en fin de ligne. Dans les
tests, comparer avec ` ` et ` `, ou passer par Testing Library, qui ramène ces espaces à une espace simple.
Une ligne de chiffres juxtapose ses valeurs avec « · » : `≈ 828 kcal · ≈ 2,40 €` (la maquette omet le premier
« ≈ » ; la règle du §9.1 l'emporte).

## 6. Composants

### En-tête d'écran — `EnTete`

```tsx
<EnTete dessus="Mardi 1 décembre" titre="Aujourd'hui" />
```
Petite ligne `.date-du-jour` (13 px, 500, secondaire), puis le `h1` `.titre-ecran`. Marge interne de 4 px, comme la
maquette. Le surtitre `.surtitre` (12 px, 700, capitales, `--action`) sert aux écrans hors navigation, comme la connexion.

### Module de repas

Trois tailles, toutes `module couleur-<créneau>` :
- **Grand** (`module module--grand`), pleine largeur : le **prochain repas**, toujours le plus grand. Padding 18,
  écart 10. Contenu : créneau (« Prochain repas · déjeuner · 12 h 30 »), nom en 22 px, puces, puis une rangée avec
  les chiffres et la satiété à gauche et la pilule « Autre chose » à droite (icône `IconeAutreChose`).
- **Petit** (`module`), une colonne sur deux : créneau, nom en 15 px 700, chiffres en bas (`margin-top: auto`).
  Une colonne fait au moins 8,5 em : quand le texte est agrandi, la grille passe à une seule colonne au lieu de
  couper les mots (`repeat(auto-fit, minmax(min(100%, max(8.5em, calc(50% - 5px))), 1fr))`, jamais plus de deux).
- **Large** (`module module--large`), pleine largeur et compact : nom en 17 px, chiffres, bouton rond « Autre chose ».

Repas passé, mangé ou désactivé : `module--termine` (nom en texte secondaire) et une mention « Mangé » ou
« Désactivé » en `--action` avec l'icône coche. Jamais d'opacité sur un repas : le contraste doit rester AA.

```tsx
<section aria-label="Repas du jour" className="grille-repas">
  <article className="module module--grand couleur-dejeuner">
    <span className="module__creneau">Prochain repas · déjeuner · 12 h 30</span>
    <h2 className="module__titre">Chili de bœuf aux haricots rouges</h2>
    <div className="puces"><span className="puce">Reste d'hier · 2/2</span><span className="puce">À emporter</span></div>
    <span className="module__chiffres">≈ 966 kcal · ≈ 2,60 €</span>
  </article>
  <article className="module couleur-petit_dejeuner module--termine">…</article>
</section>
```

### Résumé du jour — `.resume`

Module surface de 4 colonnes (kcal, budget, protéines, fibres), qui passent à 2 quand le texte grossit. Chaque case :
`.resume__valeur` (15 px, 700) puis `.resume__unite` (11 px, secondaire). L'écart à la cible s'ajoute en ligne
secondaire s'il dépasse 5 %, sans couleur d'alarme.

### Tuiles de chiffres — `.tuile`

Pour la fiche recette : surface, rayon 18, chiffre en `--t-chiffre`, unité en 11 px secondaire. Trois par rangée.

### Puces — `.puce` dans `.puces`

Pilule de 12 px 600, fond `--puce` (blanc en clair), texte `--texte`. Elles portent une information courte :
« Reste · 2/2 », « À emporter », « Découverte », « 25 min ». Jamais d'action : une puce n'est pas un bouton.

### Pastilles de satiété — `.satiete`

Trois pastilles arrondies de 14 × 8 px (rayon 4, écart 3), pleines en `--action` jusqu'au niveau, vides en
`--pastille-vide` ensuite, **toujours suivies de leur libellé** (`satiete(score).libelle`). Le groupe porte
`role="img"` et `aria-label` égal au libellé ; le libellé visible est alors `aria-hidden`.

```tsx
<span className="satiete">
  <span className="pastilles" role="img" aria-label="Cale bien">
    <span className="pastille pastille--pleine" /><span className="pastille pastille--pleine" /><span className="pastille" />
  </span>
  <span aria-hidden="true">Cale bien</span>
</span>
```

### Pilules (boutons) — `.pilule`

| Variante | Classe | Usage |
|---|---|---|
| Principale | `pilule pilule--action` | Une seule par écran ou par feuille : « C'est parti », « Se connecter », « Enregistrer » |
| Secondaire sur module couleur | `pilule` (fond `--puce`) | « Autre chose » dans un module |
| Secondaire sur surface | `pilule pilule--fond` | « Créer mon compte » dans un formulaire |
| Pleine largeur | `+ pilule--large` (52 px) | Bas de feuille, formulaires, fiche recette |
| Ronde à icône | `pilule pilule--icone` (44 × 44) | Retour, « Autre chose » compact, pouces. `aria-label` obligatoire |

Hauteur minimale 44 px, padding 10 × 18, 15 px 600 (700 pour la principale). Libellé : un verbe à l'infinitif ou à
l'impératif, sans point. Icône éventuelle à gauche, 16 px.

**Pendant un appel au serveur, le bouton est désactivé** (`disabled`, opacité 0,55), et un drapeau synchrone
(`useRef`) ignore un second tapotement avant le nouveau rendu : une action ne part jamais deux fois. Les autres
boutons qui lanceraient une action concurrente sont désactivés aussi. Hors ligne, les actions qui exigent le serveur
sont désactivées (`disabled`), avec l'explication visible « Il faut du réseau pour ça ».

Rangées de boutons : `.actions` (empilés, écart 10) ou `.actions actions--cote-a-cote` (deux colonnes qui s'empilent
quand le texte grossit).

### Feuille — `.voile` > `.feuille`

Panneau qui monte du bas (actions d'un repas, confirmations, choix de dates) : surface, coins hauts de 28 px,
poignée `.feuille__poignee`, gouttière de 20 px, zone sûre du bas respectée, 88 % de la hauteur au plus, contenu qui
défile. Derrière, le voile `--voile` (aplat translucide). Un tapotement sur le voile ou « Annuler » ferme ; Échap aussi.
`role="dialog"`, `aria-modal="true"`, `aria-labelledby` sur son titre ; le focus va au premier bouton à l'ouverture et
revient au bouton d'origine à la fermeture. Apparition : glissement de 180 ms au plus, supprimé si
`prefers-reduced-motion`.

### Bannière hors ligne — `BandeauHorsLigne`

Pilule discrète, centrée, collée en haut de l'écran (sous l'encoche), en couleurs inversées (`--texte` sur fond,
`--fond` en texte), icône nuage barré et « Hors ligne ». Visible seulement si `navigator.onLine` est faux.
`role="status"`. Elle ne cache jamais le contenu : elle le pousse.

**Plan enregistré.** Quand l'écran du jour montre le dernier plan gardé sur le téléphone, sans réseau ou faute de
réponse du serveur, une phrase `.chapeau` (`role="status"`) le dit sous le titre (`planGarde`) :
- sans réseau : « Plan enregistré sur ton téléphone le mardi 8 décembre à 7 h 31. » ;
- serveur muet : « Le serveur ne répond pas : voici ton plan enregistré le … à …. »

Elle disparaît dès qu'un plan frais arrive. L'écran n'est jamais vide quand un plan est enregistré.

### Liste de courses — `.courses`

Une ligne par article : la case, dans une cible de 44 px au moins, puis `.courses__corps`, qui regroupe le nom avec
sa quantité (`.courses__texte`) et le prix (`.courses__prix`). Le prix passe sous le nom quand la ligne est trop
étroite, au lieu de serrer le nom.

### Barre de navigation — `Navigation`

Barre flottante en bas, 64 px de haut au moins, rayon 32, padding 8, surface et contour `--ligne`. Quatre onglets :
« Aujourd'hui » (cercles concentriques), « Recettes » (livre ouvert), « Courses » (sac), « Réglages » (curseurs).
Onglet : icône de 20 px au-dessus d'un libellé de 11 px ; actif : fond `--pistache`, texte `--texte`, 700,
`aria-current="page"`. Inactif : transparent, texte secondaire, 600. La barre est absente du premier lancement et de la
connexion.
Un libellé n'est jamais coupé : sa taille est plafonnée à 15 px et à 3,2 vw (« Aujourd'hui », 5,6 em en gras, tient
sur une ligne dès 302 px de large, à toute taille de texte ; le parcours e2e le vérifie à 320 px et 200 %) ; sur un
écran plus étroit encore, il passe à la ligne.

### Bibliothèque de recettes — `src/styles/recettes.css`

L'onglet « Recettes » réutilise les modules, puces, pastilles, pilules et champs ci-dessus ; ses classes propres sont
dans `src/styles/recettes.css`, importé par l'écran.
- Vues « Toutes », « Favoris », « Exclues » : `.recettes__vue` (pilules qui passent à la ligne, `aria-pressed`, la vue
  choisie en `--pistache` et 700, comme les jours de l'horizon).
- Recherche et filtres dans un module surface (`.recettes__outils`) : champ `type="search"`, puis une pilule
  « Filtres » (`aria-expanded`, « Filtres · 2 » quand deux filtres sont posés) qui ouvre trois listes déroulantes
  (`.recettes__filtres`, une colonne quand la place manque).
- Carte de recette : `module recette couleur-<premier créneau>`, types de repas en `.module__creneau`, nom en 17 px dont
  le bouton (`.recette__ouvrir`) couvre toute la carte, puce « Favori », chiffres `≈ kcal · ≈ € · min` et satiété. Dans
  « Exclues », la pilule « Ne plus exclure » (`.recette__action`) reste au-dessus de la zone de toucher.
- La fiche d'une recette de la bibliothèque est `FicheRecette` avec `actionsBibliotheque` : types de repas en surtitre,
  « Portion de base », et « Ajouter aux favoris » / « Exclure » (ou « Ne plus exclure ») à la place des pouces.

### Correction des prix — `src/styles/prix.css`

« Je le paie plutôt… » (`FeuillePrix`) est une feuille : nom de l'ingrédient en sous-titre, champ « Prix en €/kg »
(ou €/L, €/unité : l'unité de prix de l'ingrédient, `inputMode="decimal"`), « Prix par défaut : ≈ 2,40 €/kg » en aide,
« Vaut pour tes listes de courses et tes prochains repas. », puis « Enregistrer », « Revenir au prix par défaut » (si le
prix est corrigé) et « Annuler ». Ses classes propres sont dans `src/styles/prix.css`, importé par les composants.
- Fiche recette : chaque ingrédient connu de la liste « Ingrédients » est un bouton (`.fiche__ligne--touchable` >
  `.prix__ingredient`, 44 px au moins) qui garde l'allure d'une ligne ; une aide « Touche un ingrédient pour corriger son
  prix. » le dit sous le titre. Les quantités de l'encadré « À cuisiner » ne sont pas touchables.
- Liste de courses : la case et le nom restent dans l'étiquette (toucher la ligne coche l'article) ; le prix devient
  une pilule `pilule pilule--fond prix__article-bouton` à droite (`.prix__article` sur la ligne), qui passe sous le nom,
  à droite, quand la place manque.
- Réglages › « Prix corrigés » (`SectionPrix`) : un module juste au-dessus de « Mes données » ; chaque ligne `.prix__corrige`
  porte le nom (`.prix__nom`), « ≈ 3,20 €/kg · par défaut ≈ 2,40 €/kg » (`.prix__valeurs`) et la pilule « Revenir au prix
  par défaut », qui passe dessous quand la place manque.

### Champs — `.champ`

```tsx
<div className="champ">
  <label className="champ__libelle" htmlFor="age">Âge</label>
  <input id="age" className="champ__saisie" inputMode="numeric" />
  <p className="champ__aide">Entre 14 et 100 ans.</p>
</div>
```
Libellé visible au-dessus (13 px, 600), jamais remplacé par un texte indicatif. Saisie de 52 px, rayon 16, fond
`--fond` sur une surface, texte de 16 px au moins. Erreur d'un champ : un message `.message--erreur` sous le champ,
relié par `aria-describedby`.

### Messages — `.message`

Encadré de rayon 18, texte `--texte` de 14 px. `message--erreur` (fond `--abricot`, `role="alert"`) pour ce qui a
échoué, `message--info` (fond `--pistache`, `role="status"`) pour une confirmation ou un avertissement du serveur.
Le texte dit ce qui se passe et quoi faire, sans code technique. Les avertissements du serveur passent par
`avertissement(code)` ; les achats en plus s'affichent en liste « À acheter en plus : … ».

### Attente — `.attente`

Une phrase en texte secondaire, centrée (« Préparation de ta journée… »), `role="status"`. Pas de roue qui tourne ;
dès qu'un plan est en cache, il s'affiche à la place de l'attente.

### Icônes — `src/composants/Icones.tsx`

Dessinées en SVG : `viewBox` 24, trait `currentColor` de 1,8 à 2,2, extrémités arrondies, `aria-hidden`. Tailles :
20 px dans la barre, 16 à 17 px dans les pilules, 19 à 20 px dans les boutons ronds. Existantes : `IconeAujourdhui`,
`IconeRecettes`, `IconeCourses`, `IconeReglages`, `IconeAutreChose`, `IconeCoche`, `IconeRetour`, `IconeHorsLigne`,
`IconeFavori` (cœur, plein quand la recette est en favori). Les pouces
« J'aime » et « Je n'aime pas » sont dessinés de la même façon : jamais d'emoji.

## 7. Accessibilité

- Contrastes AA vérifiés (§2) dans les deux modes. Aucune information par la couleur seule : la satiété a son
  libellé, l'onglet actif a `aria-current`, une erreur a son texte.
- Cibles tactiles de 44 × 44 px au moins, espacées d'au moins 4 px.
- Focus visible : contour de 2 px `--action`, décalé de 2 px (`:focus-visible`).
- Taille de texte système respectée (§3) ; à 200 % sur 320 px, aucun défilement horizontal.
- Rôles : `main` par écran, `nav` étiquetée, `h1` unique, `article` par repas, `role="alert"` ou `role="status"`
  pour les messages, `aria-busy` sur un formulaire en cours d'envoi.
- `prefers-reduced-motion` : aucune animation.

## 8. Écriture

- Français, tutoiement, phrases courtes, ton calme et encourageant. Rien de culpabilisant : « Journée plus copieuse
  que prévu… rien à compenser demain ».
- Apostrophe droite `'` dans le code (cohérente avec les tests), guillemets français « » autour d'un libellé cité.
- Casse de phrase ; pas de point final sur un bouton, un onglet ou une puce ; un point en fin de message.
- Unités métriques et euros ; heures « 12 h 30 » ; dates « mardi 1 décembre ».
