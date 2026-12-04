-- Marcações (@) em grupos chegam com o código interno do WhatsApp (LID), não com o telefone.
-- Esta tabela liga o código ao telefone e ao nome, para o chat mostrar "@Nome".
CREATE TABLE IF NOT EXISTS public.whatsapp_lids (
  lid text PRIMARY KEY,
  phone text,
  nome text,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.whatsapp_lids ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Equipe lê os códigos do WhatsApp" ON public.whatsapp_lids;
CREATE POLICY "Equipe lê os códigos do WhatsApp" ON public.whatsapp_lids
  FOR SELECT TO authenticated USING ((SELECT public.is_active_staff()));
-- Escrita só pelo servidor (service role).

-- Carga inicial a partir das conversas que já têm o código ligado ao telefone.
INSERT INTO public.whatsapp_lids (lid, phone, nome)
SELECT DISTINCT ON (x.lid) x.lid, x.phone, x.nome
  FROM (
    SELECT c.lid AS lid, c.phone, NULLIF(c.contact_name, '') AS nome, c.last_message_at
      FROM public.zapi_chats c
     WHERE c.lid ~ '^\d{14,}$' AND regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') ~ '^\d{10,13}$'
    UNION ALL
    SELECT a.lid, c.phone, NULLIF(c.contact_name, ''), c.last_message_at
      FROM public.zapi_chats c, unnest(coalesce(c.lid_aliases, '{}'::text[])) AS a(lid)
     WHERE a.lid ~ '^\d{14,}$' AND regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') ~ '^\d{10,13}$'
  ) x
 ORDER BY x.lid, x.last_message_at DESC NULLS LAST
ON CONFLICT (lid) DO NOTHING;

-- Número da central (marcado nos grupos como @3136232190).
INSERT INTO public.whatsapp_lids (lid, phone, nome)
VALUES ('256105158574264', '553136232190', 'Central Online Rastreamento')
ON CONFLICT (lid) DO UPDATE SET phone = EXCLUDED.phone, nome = EXCLUDED.nome, atualizado_em = now();
