# Serveur Supabase de `cuisine`

Projet Supabase : `zqkiwacqihwqjsobofij` (« cuisine », région eu-west-1, Postgres 17).

## Contenu

| Élément | Rôle |
|---|---|
| `migrations/` | Le schéma, dans l'ordre (détail ci-dessous). |
| `donnees-empreintes.json` | Empreintes attendues des données de référence : nombre de lignes et md5 par table, calculés en local dans PGlite. |
| `verifier-reference.sql` | Requête qui calcule ces empreintes sur une base. |
| `tests/prelude.sql` | Bouchons Supabase pour les tests locaux (PGlite) : rôles, `auth`, `vault`, `cron`, `net`, et privilèges par défaut **stricts**, comme sur le projet réel. |
| `functions/cuisine/index.ts` | Entrée Deno de la fonction unique `cuisine`. |
| `.build/` | Fichier unique de la fonction, construit par esbuild. Non versionné. |

Les migrations, dans l'ordre :

| Migration | Contenu | Note |
|---|---|---|
| `extensions` | pg_cron, pg_net | Distant seulement : les tests locaux la sautent. |
| `schema` | Tables, RLS, compte unique | |
| `rpc` | État, référence, export, suppression | |
| `donnees_ingredients`, `donnees_recettes` | Données de référence | Générées par `npm run donnees:seed`. Ne pas modifier à la main. |
| `taches` | Jeton Vault, fonctions `taches_*`, appel de la fonction par pg_net | |
| `cron` | Nuit à 20 h et 2 h UTC, matin toutes les 5 min | |
| `droits_api` | Droits explicites des tables pour l'API | Voir « Défauts stricts » plus bas. |

## Déployer

Prérequis :
- **Un jeton d'accès personnel Supabase**, dans la variable `SUPABASE_ACCESS_TOKEN`. Il se crée dans Account › Access Tokens. Il ne doit **jamais** être écrit dans le dépôt : le supprimer après usage.
- **Depuis un environnement cloud Claude Code :** l'hôte `api.supabase.com` doit être autorisé, et Node doit être lancé avec `NODE_USE_ENV_PROXY=1` (plus `NODE_EXTRA_CA_CERTS` pointant vers le certificat du proxy).

Étapes :

```bash
# 0. Vérifications locales
npm test && npm run typecheck && npm run donnees:valider && npm run donnees:seed -- --verifier

# 1. Migrations manquantes (contenu exact des fichiers, inscrites dans l'historique du projet)
node scripts/deploiement/appliquer-migrations.mjs --essai   # affiche ce qui serait appliqué
node scripts/deploiement/appliquer-migrations.mjs

# 2. Données de référence identiques à l'octet près (code de sortie 1 en cas d'écart)
node scripts/deploiement/verifier-reference.mjs

# 3. Fonction
npm run fonctions:construire
node scripts/deploiement/deployer-fonction.mjs
```

**Une seule fois, au premier déploiement :** enregistrer l'adresse de la fonction dans Vault. Le passage de nuit et la notification du matin l'utilisent.

À exécuter dans l'éditeur SQL du tableau de bord Supabase, ou avec l'outil `execute_sql` du connecteur Supabase, ou avec `sql()` de `scripts/deploiement/api.mjs`.

```sql
select vault.create_secret('https://zqkiwacqihwqjsobofij.supabase.co/functions/v1/cuisine', 'url_fonction_cuisine')
where not exists (select 1 from vault.secrets where name = 'url_fonction_cuisine');
```

**Une seule fois, avant de créer le compte :** dans Authentication › URL Configuration, mettre le Site URL à `https://cuisine-gamma.vercel.app` et autoriser la redirection `https://cuisine-gamma.vercel.app/**`. Sinon, le lien de l'e-mail de confirmation renvoie vers `http://localhost:3000`. Par l'API de gestion : `PATCH /v1/projects/{ref}/config/auth` avec `site_url` et `uri_allow_list`. Fait le 09/12/2026.

**Vérification de bout en bout :** `node scripts/deploiement/verification-bout-en-bout.mjs`.
- Elle travaille depuis la base, par pg_net, avec un compte de test jetable qu'elle supprime à la fin.
- Elle couvre les refus d'authentification, le premier lancement, « Autre chose », les dates passées, la validation, le double tapotement, les courses, les passages de nuit et du matin, la clé publique VAPID, l'export et la suppression complète.
- **Elle ne marche plus une fois ton vrai compte créé**, puisque la base refuse un second compte.

**Dernière étape, « Révoquer le jeton d'accès » :** une fois le déploiement et la vérification terminés, supprime le jeton d'accès personnel dans Account › Access Tokens, et retire `SUPABASE_ACCESS_TOKEN` de l'environnement.

Sans jeton d'accès, on peut aussi passer par le connecteur Supabase (`apply_migration`, `deploy_edge_function`), mais il faut alors recopier le contenu des fichiers dans les appels.

## Sécurité

**Clés :**
- l'appli utilise la clé publiable, avec le jeton de l'utilisateur ; la RLS limite chaque requête à ses lignes ;
- la fonction utilise la clé secrète pour les tâches seulement, après avoir vérifié le jeton des tâches ;
- les anciennes clés `anon` et `service_role` ne servent pas.

**Coffre-fort (Vault) :**
- le jeton des tâches (`jeton_taches`) y est créé par la migration ;
- les clés VAPID (`vapid_publique`, `vapid_privee`) y sont créées par le premier passage de la fonction ;
- aucun secret n'est dans le dépôt.

**Conseillers Supabase**, au 07/12 :

| Niveau | Constat | Lecture |
|---|---|---|
| Sécurité, WARN | `cle_publique_vapid` et `supprimer_mes_donnees` sont des fonctions `security definer` exécutables par `authenticated`. | Voulu. La première ne renvoie que la clé publique. La seconde doit pouvoir effacer le compte de l'utilisateur lui-même, avec toutes ses données. |
| Performance, INFO | Deux clés étrangères sans index (`article_coche`, `prix_utilisateur`). | Négligeable pour un seul utilisateur. |

**Compte unique :** la base refuse un second compte. Une fois ton compte créé, ferme aussi les inscriptions dans le tableau de bord (Authentication › Sign In / Providers › « Allow new users to sign up »).

## Défauts stricts des projets récents

Sur ce projet, les tables créées par `postgres` dans `public` ne donnent par défaut **aucun** droit de lecture ou d'écriture aux rôles `anon`, `authenticated` et `service_role`. Ces rôles ne reçoivent que `truncate`, `references`, `trigger` et `maintain`. Les fonctions ne sont pas non plus exécutables par PUBLIC par défaut.

Conséquences :
- la migration `droits_api` accorde explicitement ce qu'il faut ;
- chaque fonction accorde son `execute` explicitement ;
- `tests/prelude.sql` reproduit ces défauts, pour qu'un droit oublié fasse échouer les tests locaux.
