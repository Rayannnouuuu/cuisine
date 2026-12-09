# Vérifications sur l'iPhone

Ce que seul un vrai iPhone peut vérifier. Les tests automatiques couvrent le reste : les tests unitaires, et le parcours de bout en bout (`npm run e2e -w @cuisine/appli`), qui simule le serveur dans Chromium.

**Quand :**
- sur l'adresse principale (`https://cuisine-gamma.vercel.app`), après chaque fusion qui touche l'appli ;
- les aperçus Vercel suffisent pour l'aspect et les actions, mais pas pour les notifications : l'appli ne s'y abonne volontairement pas.

**Il faut :**
- iOS 16.4 ou plus ;
- Safari ;
- le compte unique.

Coche chaque ligne. Si une ligne échoue, note l'heure, la version d'iOS et une capture d'écran.

## 1. Compte et installation

- [ ] **Premier compte, une seule fois.** Dans Safari, ouvrir l'adresse principale, créer le compte, puis confirmer l'e-mail. Le lien de confirmation s'ouvre dans Safari : c'est normal.
- [ ] **Ajout à l'écran d'accueil.** Dans Safari : Partager, puis « Sur l'écran d'accueil ».
  - L'icône est le « C » crème sur fond vert, sans bord blanc.
  - Le nom affiché est « Cuisine ».
- [ ] **Connexion dans l'appli installée.** Ouvrir l'appli depuis l'écran d'accueil.
  - Elle s'ouvre en plein écran, sans barre Safari.
  - Il faut se reconnecter : iOS sépare le stockage de l'appli de celui de Safari.
- [ ] **Premier lancement.** Il va jusqu'à l'écran « Aujourd'hui ». La session reste ouverte après avoir fermé l'appli, puis l'avoir rouverte depuis le sélecteur d'applis.

## 2. Notification du matin (critère 10)

- [ ] **Activer les notifications** dans l'appli installée : Réglages, Notifications, « Activer les notifications ».
  - iOS demande l'autorisation juste après ce tapotement, jamais à l'ouverture.
  - Après acceptation : « Notifications activées. Tu recevras ton plan chaque matin. »
- [ ] **Recevoir la notification le lendemain à l'heure réglée** (07:30 par défaut), à ±5 min près. La tâche du matin passe toutes les 5 min.
  - Titre : « Aujourd'hui : ≈ … kcal · ≈ … € ».
  - Texte : une ligne par repas.
  - Icône : celle de l'appli.
- [ ] **Toucher la notification.**
  - Appli fermée : elle s'ouvre sur le jour de la notification.
  - Appli ouverte en arrière-plan : elle revient au premier plan sur ce jour, sans ouvrir de seconde fenêtre.
- [ ] **Recevoir une seule notification par jour et par appareil abonné.**

> **Test rapide le jour même :** possible seulement si aucune notification n'est encore arrivée aujourd'hui. Régler l'heure de la notification 10 min plus tard. Elle doit arriver dans les 5 min qui suivent cette heure. Remettre ensuite l'heure habituelle.

> **Pourquoi c'est manuel :** Chromium sans fenêtre refuse d'afficher une notification. Le parcours automatique vérifie donc que le service worker reçoit le message et demande le bon affichage, puis que l'adresse du jour s'ouvre. Seul l'iPhone montre le vrai affichage et le vrai tapotement.

## 3. Mode avion (critère 9)

Préparation : ouvrir l'appli avec du réseau, consulter le jour, une fiche recette et la liste de courses, puis fermer l'appli.

- [ ] **Passer en mode avion, puis rouvrir l'appli depuis l'écran d'accueil.**
  - Elle s'ouvre sans écran vide ni « Réessayer ».
  - Le dernier plan s'affiche, avec la bannière « Hors ligne » et la phrase « Plan enregistré sur ton téléphone le … à … ».
- [ ] **Le lendemain matin, sans avoir rouvert l'appli depuis la veille** (le jeton de session a expiré), toujours en mode avion.
  - Elle s'ouvre en moins de 2 s sur le dernier plan, avec la même phrase : jamais d'écran vide pendant que la session attend le réseau.
- [ ] **Les autres jours de l'horizon** se consultent.
- [ ] **« Autre chose » et les actions qui exigent le serveur** sont désactivées, avec une explication.
- [ ] **Une fiche recette du plan** s'ouvre, avec ses ingrédients et ses étapes.
- [ ] **La liste de courses est lisible.** Cocher deux articles.
  - Les coches restent après avoir fermé puis rouvert l'appli, toujours en mode avion.
- [ ] **Quitter le mode avion.**
  - La bannière disparaît, puis le plan se met à jour.
  - Si l'appli était ouverte depuis plus de 30 s avec un jeton expiré (le matin), la mise à jour peut attendre jusqu'à environ 1 min 30 : le temps que la session soit rafraîchie. Elle se fait sans toucher l'écran.
  - Les coches sont envoyées : elles sont toujours là sur un autre appareil, ou après s'être déconnecté puis reconnecté.

## 4. Mode sombre

- [ ] **Passer l'iPhone en mode sombre** (Réglages, Luminosité et affichage).
  - L'appli suit sans redémarrer.
  - Les fonds sont sombres et chaque texte reste lisible.
  - L'ouverture ne montre pas d'écran clair éblouissant.
- [ ] **Vérifier chaque écran :** Aujourd'hui, fiche recette, Courses, Réglages, et la feuille d'actions d'un repas.

## 5. Grande police

- [ ] **Régler la taille du texte au maximum,** grandes tailles comprises (Réglages, Accessibilité, Affichage et taille du texte, Police plus grande).
  - L'appli suit cette taille.
  - Il n'y a aucun défilement horizontal.
  - Aucun mot n'est coupé au milieu, hors césure avec un tiret.
  - Les libellés de la barre du bas restent entiers.
  - Les boutons restent faciles à toucher.
- [ ] **Vérifier l'iPhone en position paysage :** les encoches et la barre d'accueil ne masquent rien.

## 6. Fermer les inscriptions

- [ ] **Une fois le compte créé et la connexion vérifiée dans l'appli,** fermer les inscriptions dans le tableau de bord Supabase : Authentication, Sign In / Providers, désactiver « Allow new users to sign up » (voir `supabase/README.md`).
- [ ] **Contrôle.** Dans une fenêtre de navigation privée, tenter de créer un second compte. Il est refusé.
