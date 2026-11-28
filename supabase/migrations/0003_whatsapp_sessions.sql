-- Fase 2: sessões do WhatsApp (credenciais do Baileys) e ajustes para o servidor de envio.

-- Credenciais/chaves da sessão do WhatsApp Web, por instância.
-- RLS ligado e SEM políticas: só o servidor (service_role) lê e grava.
create table public.whatsapp_auth (
  instance_id uuid not null references public.whatsapp_instances (id) on delete cascade,
  key text not null,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (instance_id, key)
);
alter table public.whatsapp_auth enable row level security;
revoke all on public.whatsapp_auth from anon, authenticated;

-- Uma conexão de WhatsApp por loja (nesta fase)
create unique index whatsapp_instances_store_uniq on public.whatsapp_instances (store_id);

-- Histórico de envios manuais também usa a fila, então a oferta pode ficar vazia
alter table public.queue_items alter column product_id drop not null;
alter table public.queue_items add column message text;

-- Contagem de "Mensagens enviadas" no painel
create index queue_items_user_status_idx on public.queue_items (user_id, status);
