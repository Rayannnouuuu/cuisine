-- Schéma de l'application : référence, données de l'utilisateur, garde « compte unique ».

create schema if not exists prive;
revoke all on schema prive from public, anon, authenticated;

create table public.ingredient (
  id text primary key,
  donnees jsonb not null
);
alter table public.ingredient enable row level security;
create policy ingredient_lecture on public.ingredient for select to authenticated using (true);
revoke all on table public.ingredient from anon, authenticated;
grant select on table public.ingredient to authenticated;

create table public.recette (
  id text primary key,
  donnees jsonb not null
);
alter table public.recette enable row level security;
create policy recette_lecture on public.recette for select to authenticated using (true);
revoke all on table public.recette from anon, authenticated;
grant select on table public.recette to authenticated;

create table public.accompagnement (
  id text primary key,
  donnees jsonb not null
);
alter table public.accompagnement enable row level security;
create policy accompagnement_lecture on public.accompagnement for select to authenticated using (true);
revoke all on table public.accompagnement from anon, authenticated;
grant select on table public.accompagnement to authenticated;

create table public.profil (
  utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  profil jsonb,
  preferences jsonb,
  reglages jsonb,
  version bigint not null default 0,
  derniere_notification date,
  maj_le timestamptz not null default now(),
  primary key (utilisateur_id)
);
alter table public.profil enable row level security;
create policy profil_proprietaire on public.profil for all to authenticated
  using (utilisateur_id = (select auth.uid()))
  with check (utilisateur_id = (select auth.uid()));
revoke all on table public.profil from anon;

create table public.plan_jour (
  utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null,
  plan jsonb not null,
  ajustements jsonb not null,
  approvisionne boolean not null default false,
  maj_le timestamptz not null default now(),
  primary key (utilisateur_id, date)
);
alter table public.plan_jour enable row level security;
create policy plan_jour_proprietaire on public.plan_jour for all to authenticated
  using (utilisateur_id = (select auth.uid()))
  with check (utilisateur_id = (select auth.uid()));
revoke all on table public.plan_jour from anon;

create table public.preparation (
  utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  donnees jsonb not null,
  primary key (utilisateur_id, id)
);
alter table public.preparation enable row level security;
create policy preparation_proprietaire on public.preparation for all to authenticated
  using (utilisateur_id = (select auth.uid()))
  with check (utilisateur_id = (select auth.uid()));
revoke all on table public.preparation from anon;

create table public.retour (
  utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id bigint generated always as identity primary key,
  recette_id text not null,
  date date not null,
  type text not null check (type in ('like','dislike','autre_chose','favori','retrait_favori','exclusion')),
  cree_le timestamptz not null default now()

);
alter table public.retour enable row level security;
create policy retour_proprietaire on public.retour for all to authenticated
  using (utilisateur_id = (select auth.uid()))
  with check (utilisateur_id = (select auth.uid()));
revoke all on table public.retour from anon;
create index retour_utilisateur_idx on public.retour (utilisateur_id);

create table public.prix_utilisateur (
  utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ingredient_id text not null references public.ingredient(id),
  prix numeric not null check (prix > 0),
  primary key (utilisateur_id, ingredient_id)
);
alter table public.prix_utilisateur enable row level security;
create policy prix_utilisateur_proprietaire on public.prix_utilisateur for all to authenticated
  using (utilisateur_id = (select auth.uid()))
  with check (utilisateur_id = (select auth.uid()));
revoke all on table public.prix_utilisateur from anon;

create table public.liste_courses (
  utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid primary key default gen_random_uuid(),
  du date not null,
  au date not null check (au >= du),
  faite_le timestamptz,
  ingredients_achetes text[] not null default '{}',
  cree_le timestamptz not null default now()

);
alter table public.liste_courses enable row level security;
create policy liste_courses_proprietaire on public.liste_courses for all to authenticated
  using (utilisateur_id = (select auth.uid()))
  with check (utilisateur_id = (select auth.uid()));
revoke all on table public.liste_courses from anon;
create index liste_courses_utilisateur_idx on public.liste_courses (utilisateur_id);

alter table public.liste_courses add constraint liste_courses_id_utilisateur_cle unique (id, utilisateur_id);
create unique index liste_courses_une_ouverte on public.liste_courses (utilisateur_id) where faite_le is null;

create table public.article_coche (
  utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  liste_id uuid not null,
  ingredient_id text not null,
  primary key (liste_id, ingredient_id),
  foreign key (liste_id, utilisateur_id) references public.liste_courses (id, utilisateur_id) on delete cascade
);
alter table public.article_coche enable row level security;
create policy article_coche_proprietaire on public.article_coche for all to authenticated
  using (utilisateur_id = (select auth.uid()))
  with check (utilisateur_id = (select auth.uid()));
revoke all on table public.article_coche from anon;
create index article_coche_utilisateur_idx on public.article_coche (utilisateur_id);

create table public.abonnement_push (
  utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  cree_le timestamptz not null default now(),
  primary key (utilisateur_id, endpoint)
);
alter table public.abonnement_push enable row level security;
create policy abonnement_push_proprietaire on public.abonnement_push for all to authenticated
  using (utilisateur_id = (select auth.uid()))
  with check (utilisateur_id = (select auth.uid()));
revoke all on table public.abonnement_push from anon;

-- TRUNCATE ignore la RLS : retirer ces droits aux utilisateurs connectés.
revoke truncate, references, trigger on table
  public.profil, public.plan_jour, public.preparation, public.retour,
  public.prix_utilisateur, public.liste_courses, public.article_coche, public.abonnement_push
  from authenticated;
revoke all on sequence public.retour_id_seq from anon, authenticated;

-- Compte unique : l'application est mono-utilisateur.
create function prive.un_seul_compte() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(5120261202);
  if exists (select 1 from auth.users) then
    raise exception 'compte_unique';
  end if;
  return new;
end;
$$;
revoke all on function prive.un_seul_compte() from public, anon, authenticated;

create trigger un_seul_compte before insert on auth.users
  for each row execute function prive.un_seul_compte();
