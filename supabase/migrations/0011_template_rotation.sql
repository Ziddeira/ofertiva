-- Variações de mensagem: a campanha sorteia entre vários modelos (sem repetir o último),
-- e a oferta guarda se tem frete grátis (variável {frete}).
alter table public.campaigns
  add column template_ids uuid[] not null default '{}' check (cardinality(template_ids) <= 20),
  add column last_template_id uuid;

alter table public.products
  add column free_shipping boolean not null default false;
