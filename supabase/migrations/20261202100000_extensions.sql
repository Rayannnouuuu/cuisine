-- Appliquée seulement sur le projet distant ; les tests PGlite la remplacent par le prélude.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
