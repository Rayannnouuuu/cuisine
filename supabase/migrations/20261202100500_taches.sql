-- Tâches planifiées : jeton (Vault), RPC réservées à service_role, clés VAPID, appel de la fonction.

-- Jeton qui authentifie les tâches auprès de la fonction. Créé ici, jamais écrit dans le dépôt ;
-- rejouer la migration le conserve.
select vault.create_secret(
  replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  'jeton_taches',
  'Authentifie les tâches planifiées auprès de la fonction cuisine'
)
where not exists (select 1 from vault.decrypted_secrets where name = 'jeton_taches');

create or replace function public.taches_verifier(p_jeton text) returns boolean
language sql security definer set search_path = ''
as $$
  select coalesce(p_jeton, '') <> '' and exists (
    select 1 from vault.decrypted_secrets
    where name = 'jeton_taches' and decrypted_secret = p_jeton
  )
$$;

create or replace function public.taches_cles_vapid() returns jsonb
language sql security definer set search_path = ''
as $$
  select jsonb_build_object('publique', pub.decrypted_secret, 'privee', priv.decrypted_secret)
  from vault.decrypted_secrets pub, vault.decrypted_secrets priv
  where pub.name = 'vapid_publique' and priv.name = 'vapid_privee'
$$;

create or replace function public.taches_enregistrer_cles_vapid(p_publique text, p_privee text) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(8140201);
  if exists (select 1 from vault.decrypted_secrets where name in ('vapid_publique', 'vapid_privee')) then
    return false;
  end if;
  perform vault.create_secret(p_publique, 'vapid_publique', 'Clé publique VAPID');
  perform vault.create_secret(p_privee, 'vapid_privee', 'Clé privée VAPID');
  return true;
exception when unique_violation then
  return false;
end;
$$;

create or replace function public.cle_publique_vapid() returns text
language sql security definer set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'vapid_publique'
$$;

create or replace function public.taches_utilisateurs() returns setof uuid
language sql security invoker set search_path = ''
as $$
  select utilisateur_id from public.profil
$$;

create or replace function public.taches_notifications_dues(p_maintenant timestamptz)
returns table (utilisateur_id uuid, date_locale date)
language sql security invoker set search_path = ''
as $$
  -- d = heure locale décalée de l'heure de notification : due pendant l'heure qui suit (même après minuit).
  select c.utilisateur_id, c.d::date
  from (
    select p.utilisateur_id, p.derniere_notification,
      case when (p.reglages->>'fuseau') in (select name from pg_catalog.pg_timezone_names)
        then (p_maintenant at time zone (p.reglages->>'fuseau'))
          - ((p.reglages->>'heureNotification')::time - time '00:00')
      end as d
    from public.profil p
    where p.reglages->'notificationsActives' = 'true'::jsonb
      and exists (select 1 from public.abonnement_push a where a.utilisateur_id = p.utilisateur_id)
  ) c
  where c.d is not null
    and c.d::time < time '01:00'
    and (c.derniere_notification is null or c.derniere_notification < c.d::date)
$$;

create or replace function public.taches_marquer_notifie(p_utilisateur uuid, p_date date) returns void
language sql security invoker set search_path = ''
as $$
  update public.profil set derniere_notification = p_date where utilisateur_id = p_utilisateur
$$;

create or replace function public.taches_abonnements(p_utilisateur uuid) returns jsonb
language sql security invoker set search_path = ''
as $$
  select coalesce(
    jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth) order by cree_le, endpoint),
    '[]'::jsonb)
  from public.abonnement_push where utilisateur_id = p_utilisateur
$$;

create or replace function public.taches_supprimer_abonnement(p_utilisateur uuid, p_endpoint text) returns void
language sql security invoker set search_path = ''
as $$
  delete from public.abonnement_push where utilisateur_id = p_utilisateur and endpoint = p_endpoint
$$;

-- Appelée par pg_cron (rôle postgres) : joint la fonction cuisine avec le jeton. Délai de 30 s : la nuit planifie
-- l'horizon et le matin envoie les notifications, ce qui peut dépasser les 5 s par défaut de pg_net.
create or replace function prive.appeler_fonction(p_action text) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_url text;
  v_jeton text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'url_fonction_cuisine';
  if coalesce(v_url, '') = '' then
    return null;
  end if;
  select decrypted_secret into v_jeton from vault.decrypted_secrets where name = 'jeton_taches';
  return net.http_post(
    v_url,
    body := jsonb_build_object('action', p_action),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-jeton-taches', v_jeton),
    timeout_milliseconds := 30000
  );
end;
$$;

revoke all on function public.taches_verifier(text) from public, anon, authenticated;
revoke all on function public.taches_cles_vapid() from public, anon, authenticated;
revoke all on function public.taches_enregistrer_cles_vapid(text, text) from public, anon, authenticated;
revoke all on function public.taches_utilisateurs() from public, anon, authenticated;
revoke all on function public.taches_notifications_dues(timestamptz) from public, anon, authenticated;
revoke all on function public.taches_marquer_notifie(uuid, date) from public, anon, authenticated;
revoke all on function public.taches_abonnements(uuid) from public, anon, authenticated;
revoke all on function public.taches_supprimer_abonnement(uuid, text) from public, anon, authenticated;
revoke all on function public.cle_publique_vapid() from public, anon, authenticated, service_role;
revoke all on function prive.appeler_fonction(text) from public, anon, authenticated, service_role;

grant execute on function public.taches_verifier(text) to service_role;
grant execute on function public.taches_cles_vapid() to service_role;
grant execute on function public.taches_enregistrer_cles_vapid(text, text) to service_role;
grant execute on function public.taches_utilisateurs() to service_role;
grant execute on function public.taches_notifications_dues(timestamptz) to service_role;
grant execute on function public.taches_marquer_notifie(uuid, date) to service_role;
grant execute on function public.taches_abonnements(uuid) to service_role;
grant execute on function public.taches_supprimer_abonnement(uuid, text) to service_role;
grant execute on function public.cle_publique_vapid() to authenticated;
