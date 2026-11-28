-- A função de checagem usada pelas políticas não precisa ficar exposta na API (/rest/v1/rpc).
-- As políticas continuam funcionando: elas referenciam a função pelo identificador interno.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
alter function public.owns(text, uuid) set schema private;
