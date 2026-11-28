-- Fase 4: fila de produtos por campanha, publicada automaticamente pelo servidor.

alter table public.campaigns
  add column last_sent_at timestamptz,
  add column timezone text not null default 'America/Sao_Paulo';

create type public.campaign_item_status as enum ('pending', 'sending', 'sent', 'failed', 'removed');

create table public.campaign_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  position double precision not null default extract(epoch from now()),
  status public.campaign_item_status not null default 'pending',
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  unique (campaign_id, product_id)
);
create index campaign_queue_next_idx on public.campaign_queue (campaign_id, status, position);

alter table public.campaign_queue enable row level security;
create policy "campaign_queue_owner_all" on public.campaign_queue for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
              and private.owns('campaigns', campaign_id)
              and private.owns('products', product_id));
