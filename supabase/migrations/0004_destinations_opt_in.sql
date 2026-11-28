-- Grupos novos chegam desmarcados: o usuário escolhe quais recebem ofertas (evita disparo acidental).
alter table public.destinations alter column active set default false;
