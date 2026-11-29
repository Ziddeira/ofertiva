-- Landing pages de captação: página pública (ofertiva-wine.vercel.app/p/<endereço>) que leva o visitante
-- para um grupo com vaga, com contagem de visitas e cliques.

create table public.landing_pages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  name text not null check (char_length(name) between 1 and 80),
  headline text not null check (char_length(headline) between 1 and 120),
  subtitle text check (char_length(subtitle) <= 300),
  benefits text[] not null default '{}' check (cardinality(benefits) <= 6),
  button_text text not null default 'Entrar no grupo' check (char_length(button_text) between 1 and 40),
  photo_url text check (photo_url is null or photo_url ~ '^https://'),
  color text not null default '#ffc928' check (color ~ '^#[0-9a-fA-F]{6}$'),
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  pixel_id text check (pixel_id is null or pixel_id ~ '^[0-9]{5,20}$'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index landing_pages_store_idx on public.landing_pages (store_id);
alter table public.landing_pages enable row level security;
create policy "landing_pages_owner_all" on public.landing_pages for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and private.owns('stores', store_id));

-- Grupos da página, em ordem: o visitante vai para o primeiro que ainda tem vaga.
-- kind 'whatsapp': grupo conectado (o servidor gera o convite e lê o número de membros);
-- kind 'link': convite colado pelo usuário (WhatsApp ou Telegram), com limite de cliques.
create table public.landing_groups (
  id uuid primary key default gen_random_uuid(),
  landing_id uuid not null references public.landing_pages (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('whatsapp', 'link')),
  destination_id uuid references public.destinations (id) on delete cascade,
  invite_url text check (invite_url is null or invite_url ~ '^https://(chat\.whatsapp\.com|whatsapp\.com/channel|www\.whatsapp\.com/channel|t\.me|telegram\.me)/'),
  label text check (char_length(label) <= 80),
  member_limit integer not null default 1000 check (member_limit between 1 and 100000),
  position integer not null default 0,
  joins integer not null default 0,
  members integer,
  status text,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'whatsapp' and destination_id is not null) or (kind = 'link' and invite_url is not null))
);
create index landing_groups_landing_idx on public.landing_groups (landing_id, position);
alter table public.landing_groups enable row level security;
create policy "landing_groups_owner_all" on public.landing_groups for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and exists (select 1 from public.landing_pages l where l.id = landing_id and l.user_id = (select auth.uid()))
              and (destination_id is null or private.owns('destinations', destination_id)));

-- Visitas e cliques (escritos só pelo servidor; o dono lê)
create table public.landing_events (
  id bigint generated always as identity primary key,
  landing_id uuid not null references public.landing_pages (id) on delete cascade,
  group_id uuid references public.landing_groups (id) on delete set null,
  kind text not null check (kind in ('view', 'join')),
  created_at timestamptz not null default now()
);
create index landing_events_landing_idx on public.landing_events (landing_id, created_at desc);
alter table public.landing_events enable row level security;
create policy "landing_events_select_own" on public.landing_events for select to authenticated using (
  exists (select 1 from public.landing_pages l where l.id = landing_events.landing_id and l.user_id = (select auth.uid()))
);

-- Contador de entradas por grupo (o servidor só registra o evento)
create or replace function private.bump_landing_joins()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'join' and new.group_id is not null then
    update public.landing_groups set joins = joins + 1 where id = new.group_id;
  end if;
  return new;
end;
$$;
revoke execute on function private.bump_landing_joins() from public, anon, authenticated;
create trigger landing_events_bump after insert on public.landing_events
  for each row execute function private.bump_landing_joins();

-- Resumo da página para o painel (roda com as permissões de quem chama)
create or replace function public.landing_stats(p_landing uuid, p_days integer default 30)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with p as (select greatest(1, least(coalesce(p_days, 30), 365)) as days),
ev as (
  select e.kind, e.group_id, (e.created_at at time zone 'America/Sao_Paulo')::date as day
  from public.landing_events e, p
  where e.landing_id = p_landing and e.created_at >= now() - make_interval(days => p.days)
),
days as (
  select generate_series((now() at time zone 'America/Sao_Paulo')::date - (p.days - 1),
                         (now() at time zone 'America/Sao_Paulo')::date, interval '1 day')::date as day
  from p
)
select jsonb_build_object(
  'views', (select count(*) from ev where kind = 'view'),
  'joins', (select count(*) from ev where kind = 'join'),
  'daily', (select coalesce(jsonb_agg(jsonb_build_object(
              'day', d.day,
              'views', (select count(*) from ev where ev.day = d.day and kind = 'view'),
              'joins', (select count(*) from ev where ev.day = d.day and kind = 'join')) order by d.day), '[]'::jsonb)
            from days d),
  'groups', (select coalesce(jsonb_object_agg(group_id, n), '{}'::jsonb)
             from (select group_id, count(*) n from ev where kind = 'join' and group_id is not null group by group_id) g)
);
$$;
grant execute on function public.landing_stats(uuid, integer) to authenticated;

-- Fotos das páginas: pasta própria de cada usuário, leitura pública
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('landing', 'landing', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy "landing_photos_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'landing' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "landing_photos_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'landing' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "landing_photos_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'landing' and (storage.foldername(name))[1] = (select auth.uid())::text);
