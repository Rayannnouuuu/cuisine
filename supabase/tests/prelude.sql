-- Reproduit, dans PGlite, ce que Supabase fournit avant nos migrations :
-- rôles, privilèges par défaut, auth, vault, cron et net (versions minimales).

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

grant usage on schema public to anon, authenticated, service_role;
-- Défauts stricts mesurés sur un projet récent (objets créés par postgres dans public) :
-- tables : seulement TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ; fonctions : EXECUTE pour
-- postgres seul ; séquences : rien. Toute omission de droit dans nos migrations échoue donc ici.
alter default privileges for role postgres in schema public
  grant truncate, references, trigger, maintain on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke execute on functions from public;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  created_at timestamptz default now()
);
create function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create schema vault;
create table vault.secrets (
  id uuid primary key default gen_random_uuid(),
  name text unique,
  secret text not null
);
create function vault.create_secret(
  new_secret text, new_name text default null, new_description text default ''
) returns uuid
language sql
as $$
  insert into vault.secrets (name, secret) values (new_name, new_secret) returning id
$$;
create view vault.decrypted_secrets as
  select id, name, secret as decrypted_secret from vault.secrets;

create schema cron;
create table cron.job (
  jobid bigserial primary key,
  jobname text unique,
  schedule text,
  command text
);
create function cron.schedule(job_name text, schedule text, command text) returns bigint
language sql
as $$
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
  returning jobid
$$;
create function cron.unschedule(job_name text) returns boolean
language plpgsql
as $$
begin
  delete from cron.job where jobname = job_name;
  if not found then
    raise exception 'could not find valid entry for job ''%''', job_name;
  end if;
  return true;
end;
$$;

create schema net;
create table net.appels (
  id bigserial primary key,
  url text,
  body jsonb,
  headers jsonb,
  timeout_milliseconds int
);
create function net.http_post(
  url text,
  body jsonb default '{}',
  params jsonb default '{}',
  headers jsonb default '{}',
  timeout_milliseconds int default 5000
) returns bigint
language sql
as $$
  insert into net.appels (url, body, headers, timeout_milliseconds) values (url, body, headers, timeout_milliseconds) returning id
$$;
