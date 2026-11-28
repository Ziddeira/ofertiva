-- Relatórios: links curtos que contam cliques + função que resume envios e cliques de uma loja.

-- ── Links curtos (tabela já existia, sem uso) ──
alter table public.short_links
  add column store_id uuid references public.stores (id) on delete cascade,
  add column marketplace public.marketplace,
  add column destination_id uuid references public.destinations (id) on delete set null,
  add column campaign_id uuid references public.campaigns (id) on delete set null,
  add column mirror_id uuid references public.mirrors (id) on delete set null,
  add column source text not null default 'manual' check (source in ('campanha', 'espelho', 'manual')),
  add column clicks integer not null default 0;
create index short_links_store_idx on public.short_links (store_id, created_at desc);

-- Só o servidor cria links: um usuário não pode criar redirecionamentos no domínio da Ofertiva
drop policy "short_links_owner_all" on public.short_links;
create policy "short_links_select_own" on public.short_links
  for select to authenticated using ((select auth.uid()) = user_id);

alter table public.clicks add column store_id uuid references public.stores (id) on delete cascade;
create index clicks_store_idx on public.clicks (store_id, created_at desc);

-- Contador de cliques do link (o servidor só insere o clique)
create or replace function private.bump_link_clicks()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.short_links set clicks = clicks + 1 where id = new.short_link_id;
  return new;
end;
$$;
revoke execute on function private.bump_link_clicks() from public, anon, authenticated;
create trigger clicks_bump_counter after insert on public.clicks
  for each row execute function private.bump_link_clicks();

-- ── Envios: loja e espelhamento de cada mensagem ──
alter table public.queue_items
  add column store_id uuid references public.stores (id) on delete cascade,
  add column mirror_id uuid references public.mirrors (id) on delete set null;
update public.queue_items q set store_id = d.store_id
  from public.destinations d where d.id = q.destination_id and q.store_id is null;
update public.queue_items q set store_id = c.store_id
  from public.campaigns c where c.id = q.campaign_id and q.store_id is null;
create index queue_items_store_idx on public.queue_items (store_id, created_at desc);

-- ── Preferência da loja ──
alter table public.stores add column track_clicks boolean not null default true;

-- ── Relatório (roda com as permissões de quem chama: cada um só vê o que é seu) ──
create or replace function public.store_report(p_store uuid, p_days integer default 30)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with
p as (
  select greatest(1, least(coalesce(p_days, 30), 365)) as days,
         'America/Sao_Paulo'::text as tz
),
since as (
  select (date_trunc('day', now() at time zone p.tz) - make_interval(days => p.days - 1)) at time zone p.tz as ts, p.days, p.tz
  from p
),
sends as (
  select q.*, case when q.campaign_id is not null then 'campanha' when q.mirror_id is not null then 'espelho' else 'manual' end as origin
  from public.queue_items q, since
  where q.store_id = p_store and q.created_at >= since.ts and q.status in ('sent', 'failed')
),
links as (
  select l.* from public.short_links l where l.store_id = p_store
),
clk as (
  select c.created_at, l.id as link_id, l.product_id, l.destination_id, l.marketplace, l.source
  from public.clicks c join links l on l.id = c.short_link_id, since
  where c.created_at >= since.ts
),
days as (
  select (since.ts at time zone since.tz)::date + g as day
  from since, generate_series(0, since.days - 1) g
)
select jsonb_build_object(
  'days', (select days from since),
  'tracking', (select track_clicks from public.stores where id = p_store),
  'totals', jsonb_build_object(
    'sent', (select count(*) from sends where status = 'sent'),
    'failed', (select count(*) from sends where status = 'failed'),
    'clicks', (select count(*) from clk),
    'links', (select count(*) from links, since where links.created_at >= since.ts)
  ),
  'daily', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'day', d.day,
      'sent', (select count(*) from sends s, since where s.status = 'sent' and (s.created_at at time zone since.tz)::date = d.day),
      'failed', (select count(*) from sends s, since where s.status = 'failed' and (s.created_at at time zone since.tz)::date = d.day),
      'clicks', (select count(*) from clk, since where (clk.created_at at time zone since.tz)::date = d.day)
    ) order by d.day), '[]'::jsonb)
    from days d
  ),
  'hours', (
    select jsonb_agg(jsonb_build_object(
      'hour', h,
      'sent', (select count(*) from sends s, since where s.status = 'sent' and extract(hour from s.created_at at time zone since.tz) = h),
      'clicks', (select count(*) from clk, since where extract(hour from clk.created_at at time zone since.tz) = h)
    ) order by h)
    from generate_series(0, 23) h
  ),
  'offers', (
    select coalesce(jsonb_agg(o order by o.clicks desc, o.sent desc), '[]'::jsonb) from (
      select pr.id, pr.title, pr.marketplace, pr.image_url,
             (select count(*) from sends s where s.product_id = pr.id and s.status = 'sent') as sent,
             (select count(*) from clk where clk.product_id = pr.id) as clicks
      from public.products pr
      where pr.store_id = p_store
        and (exists (select 1 from sends s where s.product_id = pr.id) or exists (select 1 from clk where clk.product_id = pr.id))
      order by clicks desc, sent desc
      limit 10
    ) o
  ),
  'destinations', (
    select coalesce(jsonb_agg(x order by x.sent desc, x.clicks desc), '[]'::jsonb) from (
      select d.id, d.name, d.channel,
             (select count(*) from sends s where s.destination_id = d.id and s.status = 'sent') as sent,
             (select count(*) from sends s where s.destination_id = d.id and s.status = 'failed') as failed,
             (select count(*) from clk where clk.destination_id = d.id) as clicks
      from public.destinations d
      where d.store_id = p_store
        and (exists (select 1 from sends s where s.destination_id = d.id) or exists (select 1 from clk where clk.destination_id = d.id))
      order by sent desc, clicks desc
      limit 15
    ) x
  ),
  'marketplaces', (
    select coalesce(jsonb_agg(m order by m.sent desc), '[]'::jsonb) from (
      select k.mk as marketplace,
             (select count(*) from sends s join public.products pr on pr.id = s.product_id
               where s.status = 'sent' and pr.marketplace::text = k.mk) as sent,
             (select count(*) from clk where clk.marketplace::text = k.mk) as clicks
      from (
        select distinct pr.marketplace::text as mk from sends s join public.products pr on pr.id = s.product_id
        union select distinct marketplace::text from clk where marketplace is not null
      ) k
    ) m
  ),
  'sources', (
    select jsonb_agg(jsonb_build_object(
      'source', o,
      'sent', (select count(*) from sends s where s.origin = o and s.status = 'sent'),
      'clicks', (select count(*) from clk where clk.source = o)
    ))
    from unnest(array['campanha', 'espelho', 'manual']) o
  ),
  'failures', (
    select coalesce(jsonb_agg(f order by f.created_at desc), '[]'::jsonb) from (
      select s.created_at, s.error, left(coalesce(s.message, ''), 90) as preview, d.name as destination, d.channel
      from sends s left join public.destinations d on d.id = s.destination_id
      where s.status = 'failed'
      order by s.created_at desc
      limit 10
    ) f
  )
);
$$;
revoke execute on function public.store_report(uuid, integer) from public, anon;
grant execute on function public.store_report(uuid, integer) to authenticated;
