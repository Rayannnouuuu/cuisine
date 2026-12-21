-- Suivi du poids : pesées, fringales, écarts (« J'ai craqué ») et historique des ajustements de cible.
-- Même modèle de sécurité que `retour` : RLS propriétaire, rien pour anon.

create table public.pesee (
  utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null,
  poids_kg numeric not null check (poids_kg between 30 and 300),
  primary key (utilisateur_id, date)
);

create table public.fringale (
  utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null,
  moments text[] not null check (moments <@ array['matin','apres_midi','soir']),
  primary key (utilisateur_id, date)
);

create table public.ecart (
  utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  date date not null,
  taille text not null check (taille in ('petit','moyen','gros')),
  primary key (utilisateur_id, id)
);
create index ecart_utilisateur_idx on public.ecart (utilisateur_id);

create table public.ajustement_cible (
  utilisateur_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id bigint generated always as identity primary key,
  date date not null,
  ancienne_kcal integer not null,
  nouvelle_kcal integer not null,
  raison text not null check (raison in ('depart','manuel','lente','plancher','dans_le_rythme','rapide')),
  pente_kg_semaine numeric,
  rythme_kg_semaine numeric not null
);
create index ajustement_cible_utilisateur_idx on public.ajustement_cible (utilisateur_id);

alter table public.pesee enable row level security;
create policy pesee_proprietaire on public.pesee for all to authenticated
  using (utilisateur_id = (select auth.uid()))
  with check (utilisateur_id = (select auth.uid()));
alter table public.fringale enable row level security;
create policy fringale_proprietaire on public.fringale for all to authenticated
  using (utilisateur_id = (select auth.uid()))
  with check (utilisateur_id = (select auth.uid()));
alter table public.ecart enable row level security;
create policy ecart_proprietaire on public.ecart for all to authenticated
  using (utilisateur_id = (select auth.uid()))
  with check (utilisateur_id = (select auth.uid()));
alter table public.ajustement_cible enable row level security;
create policy ajustement_cible_proprietaire on public.ajustement_cible for all to authenticated
  using (utilisateur_id = (select auth.uid()))
  with check (utilisateur_id = (select auth.uid()));

-- Droits explicites (voir 20261207100000_droits_api.sql).
grant select, insert, update, delete on table
  public.pesee, public.fringale, public.ecart, public.ajustement_cible
  to authenticated, service_role;
revoke all on table public.pesee, public.fringale, public.ecart, public.ajustement_cible from anon;
revoke truncate, references, trigger, maintain on table
  public.pesee, public.fringale, public.ecart, public.ajustement_cible
  from authenticated;
revoke all on sequence public.ajustement_cible_id_seq from anon, authenticated;

-- RPC étendues (mêmes signatures, mêmes contrôles d'accès) ; les privilèges d'exécution sont conservés.

create or replace function public.charger_etat(p_du date, p_au date, p_utilisateur uuid default null)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profil public.profil;
begin
  if v_uid is not null then
    if p_utilisateur is not null and p_utilisateur <> v_uid then
      raise exception 'acces_refuse';
    end if;
  elsif current_user = 'service_role' and p_utilisateur is not null then
    v_uid := p_utilisateur;
  else
    raise exception 'non_authentifie';
  end if;

  select * into v_profil from public.profil where utilisateur_id = v_uid;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'version', v_profil.version,
    'profil', v_profil.profil,
    'preferences', v_profil.preferences,
    'reglages', v_profil.reglages,
    'retours', coalesce((
      select jsonb_agg(jsonb_build_object('recetteId', r.recette_id, 'date', r.date, 'type', r.type)
                       order by r.date, r.id)
      from public.retour r where r.utilisateur_id = v_uid
    ), '[]'::jsonb),
    'pesees', coalesce((
      select jsonb_agg(jsonb_build_object('date', s.date, 'poidsKg', s.poids_kg) order by s.date)
      from public.pesee s where s.utilisateur_id = v_uid
    ), '[]'::jsonb),
    'fringales', coalesce((
      select jsonb_agg(jsonb_build_object('date', f.date, 'moments', to_jsonb(f.moments)) order by f.date)
      from public.fringale f where f.utilisateur_id = v_uid and f.date >= p_du
    ), '[]'::jsonb),
    'ecarts', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'date', c.date, 'taille', c.taille) order by c.date, c.id)
      from public.ecart c where c.utilisateur_id = v_uid and c.date >= p_du
    ), '[]'::jsonb),
    'ajustementsCible', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', a.date, 'ancienneKcal', a.ancienne_kcal, 'nouvelleKcal', a.nouvelle_kcal,
        'raison', a.raison, 'penteKgSemaine', a.pente_kg_semaine, 'rythmeKgSemaine', a.rythme_kg_semaine)
        order by a.date, a.id)
      from public.ajustement_cible a where a.utilisateur_id = v_uid
    ), '[]'::jsonb),
    'prixUtilisateur', coalesce((
      select jsonb_object_agg(p.ingredient_id, p.prix)
      from public.prix_utilisateur p where p.utilisateur_id = v_uid
    ), '{}'::jsonb),
    'jours', coalesce((
      select jsonb_agg(jsonb_build_object('date', j.date, 'plan', j.plan,
                                          'ajustements', j.ajustements, 'approvisionne', j.approvisionne)
                       order by j.date)
      from public.plan_jour j
      where j.utilisateur_id = v_uid and j.date >= p_du and j.date <= p_au
    ), '[]'::jsonb),
    'preparations', coalesce((
      select jsonb_agg(q.donnees order by q.id)
      from public.preparation q
      where q.utilisateur_id = v_uid and (q.donnees ->> 'dateLimite')::date >= p_du
    ), '[]'::jsonb),
    'ingredientsAchetes', coalesce((
      select jsonb_agg(x.ing order by x.ing)
      from (
        select distinct unnest(l.ingredients_achetes) as ing
        from public.liste_courses l
        where l.utilisateur_id = v_uid and l.faite_le is not null and l.au >= p_du
      ) x
    ), '[]'::jsonb),
    'listeOuverte', (
      select jsonb_build_object('id', l.id, 'du', l.du, 'au', l.au)
      from public.liste_courses l
      where l.utilisateur_id = v_uid and l.faite_le is null
    )
  );
end;
$$;

create or replace function public.enregistrer_etat(p_ecritures jsonb, p_utilisateur uuid default null)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_attendue bigint := coalesce((p_ecritures ->> 'versionAttendue')::bigint, 0);
  v_pr jsonb := p_ecritures -> 'profil';
  v_li jsonb := p_ecritures -> 'liste';
  v_version bigint;
  v_liste_id uuid;
  v_faite boolean;
  v_achetes text[];
begin
  if v_uid is not null then
    if p_utilisateur is not null and p_utilisateur <> v_uid then
      raise exception 'acces_refuse';
    end if;
  elsif current_user = 'service_role' and p_utilisateur is not null then
    v_uid := p_utilisateur;
  else
    raise exception 'non_authentifie';
  end if;

  -- Verrou de ligne : deux enregistrements concurrents se sérialisent.
  select version into v_version from public.profil where utilisateur_id = v_uid for update;
  if not found then
    if v_attendue <> 0 or v_pr is null or jsonb_typeof(v_pr) <> 'object' then
      raise exception 'profil_absent';
    end if;
    insert into public.profil (utilisateur_id, profil, preferences, reglages, version)
    values (v_uid, v_pr -> 'profil', v_pr -> 'preferences', v_pr -> 'reglages', 1)
    on conflict (utilisateur_id) do nothing;
    if not found then
      raise exception 'conflit';
    end if;
    v_version := 1;
  else
    if v_version <> v_attendue then
      raise exception 'conflit';
    end if;
    v_version := v_version + 1;
    update public.profil set
      version = v_version,
      maj_le = now(),
      profil = case when v_pr ? 'profil' then v_pr -> 'profil' else profil end,
      preferences = case when v_pr ? 'preferences' then v_pr -> 'preferences' else preferences end,
      reglages = case when v_pr ? 'reglages' then v_pr -> 'reglages' else reglages end
    where utilisateur_id = v_uid;
  end if;

  insert into public.retour (utilisateur_id, recette_id, date, type)
  select v_uid, e ->> 'recetteId', (e ->> 'date')::date, e ->> 'type'
  from jsonb_array_elements(coalesce(p_ecritures -> 'retours', '[]'::jsonb)) e;

  insert into public.plan_jour (utilisateur_id, date, plan, ajustements, approvisionne)
  select v_uid, (e ->> 'date')::date, e -> 'plan', e -> 'ajustements',
         coalesce((e ->> 'approvisionne')::boolean, false)
  from jsonb_array_elements(coalesce(p_ecritures -> 'jours', '[]'::jsonb)) e
  on conflict (utilisateur_id, date) do update set
    plan = excluded.plan,
    ajustements = excluded.ajustements,
    approvisionne = excluded.approvisionne,
    maj_le = now();

  insert into public.preparation (utilisateur_id, id, donnees)
  select v_uid, e ->> 'id', e
  from jsonb_array_elements(coalesce(p_ecritures -> 'preparations', '[]'::jsonb)) e
  on conflict (utilisateur_id, id) do update set donnees = excluded.donnees;

  delete from public.preparation
  where utilisateur_id = v_uid
    and id in (select jsonb_array_elements_text(
      coalesce(p_ecritures -> 'preparationsSupprimees', '[]'::jsonb)));

  -- Suivi : une clé absente vaut [] ; dans un même lot, la dernière entrée d'une clé l'emporte.
  insert into public.pesee (utilisateur_id, date, poids_kg)
  select distinct on (d) v_uid, d, p
  from (
    select (e.v ->> 'date')::date as d, (e.v ->> 'poidsKg')::numeric as p, e.n
    from jsonb_array_elements(coalesce(p_ecritures -> 'pesees', '[]'::jsonb)) with ordinality as e(v, n)
  ) t
  order by d, n desc
  on conflict (utilisateur_id, date) do update set poids_kg = excluded.poids_kg;

  delete from public.pesee
  where utilisateur_id = v_uid
    and date in (select (jsonb_array_elements_text(
      coalesce(p_ecritures -> 'peseesSupprimees', '[]'::jsonb)))::date);

  insert into public.fringale (utilisateur_id, date, moments)
  select distinct on (d) v_uid, d, m
  from (
    select (e.v ->> 'date')::date as d,
           coalesce(array(select jsonb_array_elements_text(e.v -> 'moments')), '{}') as m,
           e.n
    from jsonb_array_elements(coalesce(p_ecritures -> 'fringales', '[]'::jsonb)) with ordinality as e(v, n)
  ) t
  order by d, n desc
  on conflict (utilisateur_id, date) do update set moments = excluded.moments;

  insert into public.ecart (utilisateur_id, id, date, taille)
  select distinct on (i) v_uid, i, d, t
  from (
    select e.v ->> 'id' as i, (e.v ->> 'date')::date as d, e.v ->> 'taille' as t, e.n
    from jsonb_array_elements(coalesce(p_ecritures -> 'ecarts', '[]'::jsonb)) with ordinality as e(v, n)
  ) x
  order by i, n desc
  on conflict (utilisateur_id, id) do update set date = excluded.date, taille = excluded.taille;

  delete from public.ecart
  where utilisateur_id = v_uid
    and id in (select jsonb_array_elements_text(
      coalesce(p_ecritures -> 'ecartsSupprimes', '[]'::jsonb)));

  insert into public.ajustement_cible
    (utilisateur_id, date, ancienne_kcal, nouvelle_kcal, raison, pente_kg_semaine, rythme_kg_semaine)
  select v_uid, (e ->> 'date')::date, (e ->> 'ancienneKcal')::integer, (e ->> 'nouvelleKcal')::integer,
         e ->> 'raison', (e ->> 'penteKgSemaine')::numeric, (e ->> 'rythmeKgSemaine')::numeric
  from jsonb_array_elements(coalesce(p_ecritures -> 'ajustementsCible', '[]'::jsonb)) e;

  if v_li is not null and jsonb_typeof(v_li) = 'object' then
    v_faite := coalesce((v_li ->> 'faite')::boolean, false);
    select coalesce(array_agg(distinct x order by x), '{}')
      into v_achetes
      from jsonb_array_elements_text(coalesce(v_li -> 'ingredientsAchetes', '[]'::jsonb)) x;
    if v_li ->> 'id' is null then
      begin
        insert into public.liste_courses (utilisateur_id, du, au, faite_le, ingredients_achetes)
        values (v_uid, (v_li ->> 'du')::date, (v_li ->> 'au')::date,
                case when v_faite then now() end,
                case when v_faite then v_achetes else '{}' end)
        returning id into v_liste_id;
      exception when unique_violation then
        raise exception 'conflit';
      end;
    else
      v_liste_id := (v_li ->> 'id')::uuid;
      update public.liste_courses set
        du = (v_li ->> 'du')::date,
        au = (v_li ->> 'au')::date,
        faite_le = case when v_faite then coalesce(faite_le, now()) else faite_le end,
        ingredients_achetes = case when v_faite then v_achetes else ingredients_achetes end
      where id = v_liste_id and utilisateur_id = v_uid;
      if not found then
        raise exception 'liste_introuvable';
      end if;
    end if;
  end if;

  return jsonb_build_object('version', v_version, 'listeId', v_liste_id);
end;
$$;

create or replace function public.exporter_donnees()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'non_authentifie';
  end if;
  return jsonb_build_object(
    'profil', (select to_jsonb(p) - 'utilisateur_id' from public.profil p where p.utilisateur_id = v_uid),
    'jours', coalesce((select jsonb_agg(to_jsonb(j) - 'utilisateur_id' order by j.date)
      from public.plan_jour j where j.utilisateur_id = v_uid), '[]'::jsonb),
    'preparations', coalesce((select jsonb_agg(q.donnees order by q.id)
      from public.preparation q where q.utilisateur_id = v_uid), '[]'::jsonb),
    'retours', coalesce((select jsonb_agg(to_jsonb(r) - 'utilisateur_id' order by r.id)
      from public.retour r where r.utilisateur_id = v_uid), '[]'::jsonb),
    'prixUtilisateur', coalesce((select jsonb_object_agg(x.ingredient_id, x.prix)
      from public.prix_utilisateur x where x.utilisateur_id = v_uid), '{}'::jsonb),
    'listes', coalesce((select jsonb_agg(
        (to_jsonb(l) - 'utilisateur_id') || jsonb_build_object('articlesCoches', coalesce((
          select jsonb_agg(a.ingredient_id order by a.ingredient_id)
          from public.article_coche a where a.liste_id = l.id and a.utilisateur_id = v_uid), '[]'::jsonb))
        order by l.cree_le, l.id)
      from public.liste_courses l where l.utilisateur_id = v_uid), '[]'::jsonb),
    'pesees', coalesce((select jsonb_agg(jsonb_build_object('date', s.date, 'poidsKg', s.poids_kg) order by s.date)
      from public.pesee s where s.utilisateur_id = v_uid), '[]'::jsonb),
    'fringales', coalesce((select jsonb_agg(jsonb_build_object('date', f.date, 'moments', to_jsonb(f.moments)) order by f.date)
      from public.fringale f where f.utilisateur_id = v_uid), '[]'::jsonb),
    'ecarts', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'date', c.date, 'taille', c.taille) order by c.date, c.id)
      from public.ecart c where c.utilisateur_id = v_uid), '[]'::jsonb),
    'ajustementsCible', coalesce((select jsonb_agg(jsonb_build_object(
        'date', a.date, 'ancienneKcal', a.ancienne_kcal, 'nouvelleKcal', a.nouvelle_kcal,
        'raison', a.raison, 'penteKgSemaine', a.pente_kg_semaine, 'rythmeKgSemaine', a.rythme_kg_semaine)
        order by a.date, a.id)
      from public.ajustement_cible a where a.utilisateur_id = v_uid), '[]'::jsonb),
    'abonnements', coalesce((select jsonb_agg(
        jsonb_build_object('endpoint', s.endpoint, 'cree_le', s.cree_le) order by s.endpoint)
      from public.abonnement_push s where s.utilisateur_id = v_uid), '[]'::jsonb)
  );
end;
$$;
