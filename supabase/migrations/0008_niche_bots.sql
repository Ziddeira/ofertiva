-- Bot por nicho: busca ofertas sozinho (Shopee) e abastece a fila de uma campanha.
create table public.niche_bots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete set null,
  name text not null check (char_length(name) between 1 and 80),
  marketplace public.marketplace not null default 'shopee',
  keywords text[] not null check (array_length(keywords, 1) between 1 and 20),
  sort text not null default 'vendidos' check (sort in ('vendidos', 'comissao', 'relevancia', 'menor_preco', 'maior_preco')),
  min_commission numeric(5, 2) not null default 0,   -- em %
  min_discount integer not null default 0,            -- em %
  min_price numeric(12, 2),
  max_price numeric(12, 2),
  min_sales integer not null default 0,
  per_run integer not null default 10 check (per_run between 1 and 50),
  every_hours integer not null default 6 check (every_hours between 1 and 168),
  active boolean not null default true,
  last_run_at timestamptz,
  last_result text,
  created_at timestamptz not null default now()
);
create index niche_bots_store_idx on public.niche_bots (store_id);
create index niche_bots_due_idx on public.niche_bots (active, last_run_at);

alter table public.niche_bots enable row level security;
create policy "niche_bots_owner_all" on public.niche_bots for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and private.owns('stores', store_id) and private.owns('campaigns', campaign_id));
