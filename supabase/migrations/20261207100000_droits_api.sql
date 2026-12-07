-- Droits explicites pour l'API. Les projets récents n'accordent par défaut à anon,
-- authenticated et service_role que TRUNCATE/REFERENCES/TRIGGER/MAINTAIN sur les tables
-- de public : sans ces GRANT, les fonctions `security invoker` échouent (42501).
-- Idempotent : valable aussi sur un projet aux anciens défauts (tout accordé).

grant select, insert, update, delete on table
  public.profil, public.plan_jour, public.preparation, public.retour,
  public.prix_utilisateur, public.liste_courses, public.article_coche, public.abonnement_push
  to authenticated, service_role;

grant select on table public.ingredient, public.recette, public.accompagnement
  to authenticated, service_role;

-- Rien pour anon ; retirer aussi les droits de maintenance (MAINTAIN, TRUNCATE…) à anon et authenticated.
revoke all on table
  public.profil, public.plan_jour, public.preparation, public.retour,
  public.prix_utilisateur, public.liste_courses, public.article_coche, public.abonnement_push,
  public.ingredient, public.recette, public.accompagnement
  from anon;
revoke truncate, references, trigger, maintain on table
  public.profil, public.plan_jour, public.preparation, public.retour,
  public.prix_utilisateur, public.liste_courses, public.article_coche, public.abonnement_push,
  public.ingredient, public.recette, public.accompagnement
  from authenticated;
