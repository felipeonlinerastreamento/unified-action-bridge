-- Conversas internas na Central (equipe, técnicos do Seu Instalador, fornecedores e grupos internos):
-- ficam separadas das conversas de clientes nos filtros e nos números do atendimento.
-- interno_manual: null = automático; true/false = a equipe marcou na conversa (o automático não muda).
ALTER TABLE public.zapi_chats ADD COLUMN IF NOT EXISTS interno boolean NOT NULL DEFAULT false;
ALTER TABLE public.zapi_chats ADD COLUMN IF NOT EXISTS interno_motivo text;
ALTER TABLE public.zapi_chats ADD COLUMN IF NOT EXISTS interno_manual boolean;
CREATE INDEX IF NOT EXISTS zapi_chats_interno_idx ON public.zapi_chats (interno) WHERE interno;

GRANT UPDATE (interno, interno_motivo, interno_manual) ON public.zapi_chats TO authenticated;

-- Compara pelo final do telefone (8 dígitos), como o robô já faz em contatosInternos().
CREATE OR REPLACE FUNCTION public.atualizar_chats_internos()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n integer;
BEGIN
  WITH fones AS (
    SELECT right(regexp_replace(telefone, '\D', '', 'g'), 8) AS f, 'equipe interna' AS motivo
      FROM public.rh_colaboradores WHERE telefone IS NOT NULL AND data_desligamento IS NULL
    UNION ALL
    SELECT right(regexp_replace(p.telefone, '\D', '', 'g'), 8), 'equipe ou técnico do Seu Instalador'
      FROM seuinstalador.profiles p
     WHERE p.telefone IS NOT NULL AND coalesce(p.ativo, true)
       AND EXISTS (SELECT 1 FROM seuinstalador.user_roles r WHERE r.user_id = p.id AND r.role::text IN ('tecnico', 'operacional', 'admin', 'super_admin'))
    UNION ALL
    SELECT right(regexp_replace(telefone_normalizado, '\D', '', 'g'), 8), 'técnico terceiro do Seu Instalador'
      FROM seuinstalador.tecnicos_terceiros WHERE telefone_normalizado IS NOT NULL AND coalesce(ativo, true)
    UNION ALL
    SELECT right(regexp_replace(coalesce(phone, contact_phone), '\D', '', 'g'), 8), 'técnico cadastrado'
      FROM public.chat_technicians WHERE coalesce(phone, contact_phone) IS NOT NULL
    UNION ALL
    SELECT right(regexp_replace(phone, '\D', '', 'g'), 8), 'fornecedor'
      FROM public.purchase_supplier_contacts WHERE phone IS NOT NULL
  ),
  unicos AS (
    SELECT DISTINCT ON (f) f, motivo FROM fones WHERE length(f) = 8 ORDER BY f, motivo
  ),
  base AS (
    SELECT c.id, c.contact_name,
      right(regexp_replace(c.phone, '\D', '', 'g'), 8) AS f,
      -- mesmo critério de grupo do robô (ehGrupo): hífen, "-group", "@g.us" ou mais de 15 dígitos
      (c.phone LIKE '%-%' OR c.phone ILIKE '%group%' OR c.phone ILIKE '%@g.us%' OR length(regexp_replace(c.phone, '\D', '', 'g')) > 15) AS grupo,
      -- mesmos nomes que o robô trata como técnico/parceiro (motivoParaNaoRetomar)
      (coalesce(c.contact_name, '') ~* '^\s*tec' OR coalesce(c.contact_name, '') ~* '\mt[ée]cnic[oa]s?\M' OR coalesce(c.contact_name, '') ~* 'seu\s*instalador') AS nome_interno
    FROM public.zapi_chats c
    WHERE c.interno_manual IS NULL
  ),
  calc AS (
    SELECT b.id,
      CASE
        WHEN b.nome_interno AND b.grupo THEN 'grupo interno'
        WHEN b.nome_interno THEN 'técnico ou parceiro (pelo nome)'
        WHEN b.grupo THEN NULL
        ELSE (SELECT u.motivo FROM unicos u WHERE u.f = b.f)
      END AS motivo
    FROM base b
  )
  UPDATE public.zapi_chats z
     SET interno = (calc.motivo IS NOT NULL), interno_motivo = calc.motivo
    FROM calc
   WHERE z.id = calc.id
     AND (z.interno IS DISTINCT FROM (calc.motivo IS NOT NULL) OR z.interno_motivo IS DISTINCT FROM calc.motivo);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.atualizar_chats_internos() FROM PUBLIC, anon, authenticated;

SELECT public.atualizar_chats_internos();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'chats-internos') THEN
    PERFORM cron.unschedule('chats-internos');
  END IF;
  PERFORM cron.schedule('chats-internos', '*/15 * * * *', $cmd$SELECT public.atualizar_chats_internos()$cmd$);
END $$;
