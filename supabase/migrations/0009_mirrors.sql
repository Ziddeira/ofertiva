-- Espelhamento de grupos: repassa ofertas de um grupo de origem com os links trocados pelos do usuário.
create table public.mirrors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  instance_id uuid not null references public.whatsapp_instances (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  source_jid text not null,
  source_name text,
  marketplaces public.marketplace[] not null default '{amazon,magalu,shopee}',
  destination_ids uuid[] not null check (array_length(destination_ids, 1) between 1 and 200),
  active boolean not null default true,
  forwarded_count integer not null default 0,
  last_event_at timestamptz,
  last_result text,
  created_at timestamptz not null default now()
);
create index mirrors_instance_idx on public.mirrors (instance_id, active);
alter table public.mirrors enable row level security;
create policy "mirrors_owner_all" on public.mirrors for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and private.owns('stores', store_id) and private.owns('whatsapp_instances', instance_id));

-- Histórico (escrito só pelo servidor; o dono lê)
create table public.mirror_log (
  id bigint generated always as identity primary key,
  mirror_id uuid not null references public.mirrors (id) on delete cascade,
  message_id text not null,
  status text not null check (status in ('forwarded', 'skipped', 'failed')),
  reason text,
  preview text,
  created_at timestamptz not null default now(),
  unique (mirror_id, message_id)
);
create index mirror_log_recent_idx on public.mirror_log (mirror_id, created_at desc);
alter table public.mirror_log enable row level security;
create policy "mirror_log_select_own" on public.mirror_log for select to authenticated using (
  exists (select 1 from public.mirrors m where m.id = mirror_log.mirror_id and m.user_id = (select auth.uid()))
);
