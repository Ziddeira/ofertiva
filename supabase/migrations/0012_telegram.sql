-- Telegram: um bot por loja (token criptografado, só o servidor lê) e canais/grupos como destinos.
create table public.telegram_bots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null unique references public.stores (id) on delete cascade,
  bot_id bigint not null,
  username text not null,
  token_enc text not null,
  update_offset bigint not null default 0,
  created_at timestamptz not null default now()
);
-- Sem políticas: o token nunca chega ao navegador; o painel consulta o servidor.
alter table public.telegram_bots enable row level security;

-- Destinos do Telegram apontam para o bot que publica neles
alter table public.destinations
  add column telegram_bot_id uuid references public.telegram_bots (id) on delete cascade;
