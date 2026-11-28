-- Cupons captados automaticamente nas páginas oficiais das lojas (Kabum, Pichau, Magalu…),
-- fila de aprovação por loja do usuário e cupons dentro da fila das campanhas.

-- Lojas que só aparecem como cupom (sem conversor de link de afiliado por enquanto)
alter type public.marketplace add value if not exists 'kabum';
alter type public.marketplace add value if not exists 'pichau';

-- Catálogo global: escrito só pelo servidor, qualquer usuário logado lê
create table public.coupon_catalog (
  id uuid primary key default gen_random_uuid(),
  site public.marketplace not null,
  code text not null check (char_length(code) between 2 and 60),
  title text check (char_length(title) <= 160),
  discount text check (char_length(discount) <= 60),
  conditions text check (char_length(conditions) <= 1500),
  url text check (char_length(url) <= 2000),
  image_url text check (char_length(image_url) <= 2000),
  starts_at timestamptz,
  expires_at timestamptz,
  source text not null default 'loja',  -- loja | awin (próxima fase)
  active boolean not null default true, -- false quando some da página da loja
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (site, code)
);
create index coupon_catalog_site_idx on public.coupon_catalog (site, active);
alter table public.coupon_catalog enable row level security;
revoke insert, update, delete on public.coupon_catalog from anon, authenticated;
create policy "coupon_catalog_read" on public.coupon_catalog for select to authenticated using (true);

-- Cupom do usuário pode vir do catálogo (para desligar sozinho quando a loja tirar do ar)
alter table public.coupons
  add column catalog_id uuid references public.coupon_catalog (id) on delete set null,
  add column conditions text check (char_length(conditions) <= 1500);
create index coupons_catalog_idx on public.coupons (catalog_id);

-- Decisão de cada loja do usuário sobre cada cupom captado (sem linha = aguardando aprovação)
create table public.coupon_reviews (
  store_id uuid not null references public.stores (id) on delete cascade,
  catalog_id uuid not null references public.coupon_catalog (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null check (status in ('approved', 'dismissed')),
  coupon_id uuid references public.coupons (id) on delete set null,
  decided_at timestamptz not null default now(),
  primary key (store_id, catalog_id)
);
alter table public.coupon_reviews enable row level security;
create policy "coupon_reviews_owner_all" on public.coupon_reviews for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and private.owns('stores', store_id) and private.owns('coupons', coupon_id));

-- A checagem de dono passa a aceitar cupons
create or replace function private.owns(tbl text, row_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ok boolean;
begin
  if row_id is null then
    return true;
  end if;
  if tbl not in ('stores', 'campaigns', 'destinations', 'products', 'message_templates', 'whatsapp_instances', 'coupons') then
    raise exception 'tabela não permitida: %', tbl;
  end if;
  execute format('select exists (select 1 from public.%I where id = $1 and user_id = $2)', tbl)
    into ok using row_id, auth.uid();
  return ok;
end;
$$;

-- Fila da campanha: cada item é um produto OU um cupom
alter table public.campaign_queue
  alter column product_id drop not null,
  add column coupon_id uuid references public.coupons (id) on delete cascade,
  add constraint campaign_queue_one_item check (num_nonnulls(product_id, coupon_id) = 1),
  add constraint campaign_queue_campaign_coupon_key unique (campaign_id, coupon_id);

drop policy "campaign_queue_owner_all" on public.campaign_queue;
create policy "campaign_queue_owner_all" on public.campaign_queue for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and private.owns('campaigns', campaign_id)
              and private.owns('products', product_id)
              and private.owns('coupons', coupon_id));
