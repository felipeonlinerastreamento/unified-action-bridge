-- Robô de atendimento em modo conversa (agente): conduz a conversa inteira, consulta os dados do
-- cliente e chama o operador por pop-up (sem avisar o cliente) quando não consegue seguir.
ALTER TABLE public.bot_auto_reply_settings
  ADD COLUMN IF NOT EXISTS modo_agente boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS agente_instrucoes text,
  ADD COLUMN IF NOT EXISTS agente_espera_segundos integer NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS agente_max_respostas integer NOT NULL DEFAULT 20;

-- Empresas cujo telefone ou algum contato termina com os dígitos informados (o servidor confere o número inteiro).
CREATE OR REPLACE FUNCTION public.robo_empresas_do_telefone(_final text)
RETURNS TABLE (id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id FROM public.companies c
  WHERE length(coalesce(_final, '')) >= 8
    AND (regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') LIKE '%' || _final || '%'
      OR regexp_replace(coalesce(c.contacts::text, ''), '\D', '', 'g') LIKE '%' || _final || '%')
  LIMIT 10
$$;
REVOKE ALL ON FUNCTION public.robo_empresas_do_telefone(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.robo_empresas_do_telefone(text) TO service_role;
