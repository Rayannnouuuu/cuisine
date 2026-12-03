-- Planification (UTC). Idempotent : cron.schedule remplace une tâche du même nom.
select cron.schedule('cuisine-nuit-1', '0 20 * * *', $$select prive.appeler_fonction('nuit')$$);
select cron.schedule('cuisine-nuit-2', '0 2 * * *', $$select prive.appeler_fonction('nuit')$$);
select cron.schedule(
  'cuisine-matin',
  '*/5 * * * *',
  $$select prive.appeler_fonction('matin') where exists (select 1 from public.taches_notifications_dues(now()))$$
);
