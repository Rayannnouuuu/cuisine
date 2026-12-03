-- Empreintes des données de référence (C20) : à comparer à supabase/donnees-empreintes.json.
-- Ce fichier est écrit par scripts/generer-seed.ts, qui exécute cette requête dans PGlite (Postgres 17) après
-- chargement des migrations de données : même sortie texte jsonb que sur Supabase.
-- Sur le projet, après les migrations (éditeur SQL ou execute_sql), les 3 lignes doivent être identiques au fichier.
-- Tri en collation "C" : le résultat ne dépend pas de la collation de la base (les identifiants mêlent « - » et « _ »).
select t.nom as "table", t.count, t.md5
from (
  select 'accompagnement' as nom, count(*)::int as count,
    md5(string_agg(id || ':' || donnees::text, '|' order by id collate "C")) as md5
  from public.accompagnement
  union all
  select 'ingredient', count(*)::int, md5(string_agg(id || ':' || donnees::text, '|' order by id collate "C"))
  from public.ingredient
  union all
  select 'recette', count(*)::int, md5(string_agg(id || ':' || donnees::text, '|' order by id collate "C"))
  from public.recette
) t
order by t.nom;
