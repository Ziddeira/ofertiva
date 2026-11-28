-- Tokens da extensão do Chrome: emitidos pelo servidor, guardados só como hash (SHA-256).
-- RLS sem políticas: só o servidor acessa.
create table public.extension_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index extension_tokens_user_idx on public.extension_tokens (user_id);
alter table public.extension_tokens enable row level security;
revoke all on public.extension_tokens from anon, authenticated;
