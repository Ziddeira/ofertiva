-- Fase 3: dados extras de produto (busca), cupons e cofre de credenciais.

-- Produtos vindos da busca trazem mais informação
alter table public.products
  add column external_id text,
  add column shop_name text,
  add column commission_rate numeric(6, 4),
  add column sales integer,
  add column discount_pct integer,
  add column source text not null default 'manual'; -- manual | busca | extensao

-- Credenciais secretas das APIs de afiliado (ex.: Secret da Shopee).
-- O valor fica CRIPTOGRAFADO pelo servidor (AES-256-GCM); RLS sem políticas = só o servidor acessa.
create table public.affiliate_secrets (
  store_id uuid not null references public.stores (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  marketplace public.marketplace not null,
  app_id text not null,
  secret_enc text not null,
  verified_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (store_id, marketplace)
);
alter table public.affiliate_secrets enable row level security;
revoke all on public.affiliate_secrets from anon, authenticated;

-- Cupons por loja
create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  marketplace public.marketplace not null,
  code text not null check (char_length(code) between 1 and 60),
  title text check (char_length(title) <= 120),
  discount text check (char_length(discount) <= 60),
  min_purchase numeric(12, 2),
  expires_at date,
  url text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index coupons_store_idx on public.coupons (store_id, created_at desc);
alter table public.coupons enable row level security;
create policy "coupons_owner_all" on public.coupons for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and private.owns('stores', store_id));
