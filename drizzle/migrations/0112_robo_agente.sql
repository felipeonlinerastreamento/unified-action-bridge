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

-- Escalonamento: se ninguém entrar na conversa em X minutos depois do pop-up, avisa o resto do setor.
ALTER TABLE public.bot_auto_reply_settings
  ADD COLUMN IF NOT EXISTS agente_escalar_minutos integer NOT NULL DEFAULT 5;

-- "Ensinar o robô": o operador escreve como agir numa situação em que o robô chamou alguém;
-- a gestão aprova e o texto passa a valer nas instruções do modo conversa.
CREATE TABLE IF NOT EXISTS public.bot_agente_ensinos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid,
  situacao text,                                  -- motivo da chamada (contexto)
  texto text NOT NULL CHECK (length(trim(texto)) >= 5),
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovado', 'recusado')),
  criado_por uuid NOT NULL DEFAULT auth.uid(),
  criado_em timestamptz NOT NULL DEFAULT now(),
  decidido_por uuid,
  decidido_em timestamptz
);
CREATE INDEX IF NOT EXISTS bot_agente_ensinos_status_idx ON public.bot_agente_ensinos (status, criado_em DESC);

ALTER TABLE public.bot_agente_ensinos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Equipe lê ensinos do robô" ON public.bot_agente_ensinos;
CREATE POLICY "Equipe lê ensinos do robô" ON public.bot_agente_ensinos FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Operador ensina o robô" ON public.bot_agente_ensinos;
CREATE POLICY "Operador ensina o robô" ON public.bot_agente_ensinos FOR INSERT TO authenticated
  WITH CHECK (criado_por = (SELECT auth.uid()) AND (status = 'pendente'
    OR (SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor'))));
DROP POLICY IF EXISTS "Gestão decide ensinos" ON public.bot_agente_ensinos;
CREATE POLICY "Gestão decide ensinos" ON public.bot_agente_ensinos FOR UPDATE TO authenticated
  USING ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')))
  WITH CHECK ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')));
DROP POLICY IF EXISTS "Gestão apaga ensinos" ON public.bot_agente_ensinos;
CREATE POLICY "Gestão apaga ensinos" ON public.bot_agente_ensinos FOR DELETE TO authenticated
  USING ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')));
DROP POLICY IF EXISTS "Only active staff" ON public.bot_agente_ensinos;
CREATE POLICY "Only active staff" ON public.bot_agente_ensinos AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_active_staff())) WITH CHECK ((SELECT public.is_active_staff()));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bot_agente_ensinos TO authenticated;
GRANT ALL ON public.bot_agente_ensinos TO service_role;
