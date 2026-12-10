-- Novas lojas: AliExpress (API de afiliados), Terabyte (programa de parceiros, ?p=) e KaBuM (Awin).
-- kabum já existia por causa dos cupons.
alter type public.marketplace add value if not exists 'aliexpress';
alter type public.marketplace add value if not exists 'terabyte';
alter type public.marketplace add value if not exists 'kabum';
