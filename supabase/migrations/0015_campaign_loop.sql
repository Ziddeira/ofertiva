-- Repetir a lista: quando a fila da campanha acaba, tudo o que já foi enviado volta para a fila, na mesma ordem.
-- Itens novos (nunca enviados) passam na frente. Dá para desligar por campanha.
alter table public.campaigns add column loop_queue boolean not null default true;

alter table public.campaign_queue add column sends integer not null default 0;
update public.campaign_queue set sends = 1 where status = 'sent';
create index campaign_queue_round_idx on public.campaign_queue (campaign_id, status, sends, position);
