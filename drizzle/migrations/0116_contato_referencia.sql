-- Conversas de outra empresa (ex.: Seu Instalador): referência do contato gravada na finalização
-- (ex.: "Técnico Betim", "Cliente VMI"). Sem referência a Central pede os dados antes de finalizar.
ALTER TABLE public.zapi_chats ADD COLUMN IF NOT EXISTS contato_referencia text;
