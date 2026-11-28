-- Ofertiva — esquema inicial (Fase 1)
-- Todas as tabelas têm RLS: cada usuário só enxerga e altera os próprios dados.
-- O servidor de envio (Fase 2) usa a service_role, que ignora RLS.

create extension if not exists pgcrypto;

-- ── Tipos ──
create type public.marketplace as enum ('amazon', 'shopee', 'mercadolivre', 'magalu');
create type public.channel as enum ('whatsapp', 'telegram');
create type public.queue_status as enum ('pending', 'sending', 'sent', 'failed', 'skipped');

-- ── Perfil (1:1 com auth.users) ──
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  plan text not null default 'inicial',
  trial_ends_at timestamptz not null default (now() + interval '3 days'),
  created_at timestamptz not null default now()
);

-- Cria perfil + loja padrão + modelo padrão quando alguém se cadastra
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_store_id uuid;
begin
  insert into public.profiles (id, full_name, plan)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    coalesce(nullif(new.raw_user_meta_data ->> 'plan', ''), 'inicial')
  );

  insert into public.stores (user_id, name)
  values (new.id, 'Minha loja')
  returning id into new_store_id;

  insert into public.message_templates (user_id, store_id, name, body, is_default)
  values (
    new.id, new_store_id, 'Oferta padrão',
    E'🔥 *{titulo}*\n\nDe ~{preco_antigo}~\n💰 Por *{preco}*\n📉 {desconto} OFF\n🏷️ Cupom: *{cupom}*\n\n👉 {link}',
    true
  );
  return new;
end;
$$;

-- ── Lojas (perfis de operação; um usuário pode ter várias) ──
create table public.stores (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now()
);
create index stores_user_idx on public.stores (user_id);

-- ── Contas de afiliado por marketplace ──
-- identifier: tag da Amazon, slug do Parceiro Magalu, App ID da Shopee, etc.
-- Segredos (Secret da Shopee, sessão do Mercado Livre) NÃO ficam aqui:
-- vão para o servidor (Fase 2/5), criptografados.
create table public.affiliate_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  marketplace public.marketplace not null,
  identifier text not null check (char_length(identifier) between 1 and 200),
  status text not null default 'active',
  created_at timestamptz not null default now(),
  unique (store_id, marketplace)
);
create index affiliate_accounts_user_idx on public.affiliate_accounts (user_id);

-- ── Instâncias de WhatsApp (Fase 2) ──
create table public.whatsapp_instances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  phone text,
  status text not null default 'disconnected', -- disconnected | qr | connected
  qr_code text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
create index whatsapp_instances_user_idx on public.whatsapp_instances (user_id);

-- ── Destinos: grupos do WhatsApp / canais do Telegram ──
create table public.destinations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  channel public.channel not null,
  instance_id uuid references public.whatsapp_instances (id) on delete set null,
  external_id text not null,
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (store_id, channel, external_id)
);
create index destinations_user_idx on public.destinations (user_id);

-- ── Modelos de mensagem ──
create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid references public.stores (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  body text not null check (char_length(body) between 1 and 4000),
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index message_templates_user_idx on public.message_templates (user_id);

-- ── Produtos / ofertas ──
create table public.products (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  marketplace public.marketplace not null,
  original_url text not null,
  affiliate_url text,
  title text,
  image_url text,
  price numeric(12, 2),
  old_price numeric(12, 2),
  coupon text,
  created_at timestamptz not null default now()
);
create index products_user_idx on public.products (user_id, created_at desc);

-- ── Campanhas ──
create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  template_id uuid references public.message_templates (id) on delete set null,
  days smallint[] not null default '{1,2,3,4,5,6,0}', -- 0 = domingo
  window_start time not null default '08:00',
  window_end time not null default '22:00',
  interval_minutes integer not null default 15 check (interval_minutes between 1 and 1440),
  active boolean not null default false,
  created_at timestamptz not null default now()
);
create index campaigns_user_idx on public.campaigns (user_id);

create table public.campaign_destinations (
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  destination_id uuid not null references public.destinations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (campaign_id, destination_id)
);

-- ── Fila de envios ──
create table public.queue_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  destination_id uuid not null references public.destinations (id) on delete cascade,
  scheduled_at timestamptz not null default now(),
  status public.queue_status not null default 'pending',
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);
create index queue_items_due_idx on public.queue_items (status, scheduled_at);
create index queue_items_user_idx on public.queue_items (user_id, created_at desc);

-- ── Links curtos e cliques ──
create table public.short_links (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  user_id uuid not null references auth.users (id) on delete cascade,
  product_id uuid references public.products (id) on delete cascade,
  target_url text not null,
  created_at timestamptz not null default now()
);
create index short_links_user_idx on public.short_links (user_id);

create table public.clicks (
  id bigint generated always as identity primary key,
  short_link_id uuid not null references public.short_links (id) on delete cascade,
  destination_id uuid references public.destinations (id) on delete set null,
  referrer text,
  region text,
  created_at timestamptz not null default now()
);
create index clicks_link_idx on public.clicks (short_link_id, created_at desc);

-- Trigger de cadastro (depois das tabelas que ele usa)
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ── RLS ──
alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.affiliate_accounts enable row level security;
alter table public.whatsapp_instances enable row level security;
alter table public.destinations enable row level security;
alter table public.message_templates enable row level security;
alter table public.products enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_destinations enable row level security;
alter table public.queue_items enable row level security;
alter table public.short_links enable row level security;
alter table public.clicks enable row level security;

-- Perfil: lê e edita só o próprio (plano e trial não são editáveis pelo cliente)
create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

-- Helpers: confirmam que o registro referenciado também pertence ao usuário
-- (impede apontar para a loja/campanha/destino de outra pessoa).
create or replace function public.owns(tbl text, row_id uuid)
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
  if tbl not in ('stores', 'campaigns', 'destinations', 'products', 'message_templates', 'whatsapp_instances') then
    raise exception 'tabela não permitida: %', tbl;
  end if;
  execute format('select exists (select 1 from public.%I where id = $1 and user_id = $2)', tbl)
    into ok using row_id, auth.uid();
  return ok;
end;
$$;
revoke execute on function public.owns(text, uuid) from public, anon;
grant execute on function public.owns(text, uuid) to authenticated;

create policy "stores_owner_all" on public.stores for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "affiliate_accounts_owner_all" on public.affiliate_accounts for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.owns('stores', store_id));

create policy "destinations_owner_all" on public.destinations for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.owns('stores', store_id)
              and public.owns('whatsapp_instances', instance_id));

create policy "message_templates_owner_all" on public.message_templates for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.owns('stores', store_id));

create policy "products_owner_all" on public.products for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.owns('stores', store_id));

create policy "campaigns_owner_all" on public.campaigns for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.owns('stores', store_id)
              and public.owns('message_templates', template_id));

create policy "campaign_destinations_owner_all" on public.campaign_destinations for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.owns('campaigns', campaign_id)
              and public.owns('destinations', destination_id));

create policy "queue_items_owner_all" on public.queue_items for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.owns('campaigns', campaign_id)
              and public.owns('products', product_id) and public.owns('destinations', destination_id));

create policy "short_links_owner_all" on public.short_links for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.owns('products', product_id));

-- WhatsApp: o cliente cria/lê/apaga; status e QR são escritos só pelo servidor
create policy "whatsapp_select_own" on public.whatsapp_instances
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "whatsapp_insert_own" on public.whatsapp_instances
  for insert to authenticated with check ((select auth.uid()) = user_id and public.owns('stores', store_id));
create policy "whatsapp_delete_own" on public.whatsapp_instances
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Cliques: escritos só pelo servidor; o dono do link pode ler
create policy "clicks_select_own" on public.clicks
  for select to authenticated using (
    exists (
      select 1 from public.short_links s
      where s.id = clicks.short_link_id and s.user_id = (select auth.uid())
    )
  );
