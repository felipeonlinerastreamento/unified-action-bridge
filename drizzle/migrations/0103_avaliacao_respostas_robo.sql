-- Avaliação das respostas do robô pelos operadores (👍/👎 no chat) e validação pela gestão.
CREATE TABLE IF NOT EXISTS public.bot_avaliacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL,                       -- zapi_messages.id da resposta automática
  chat_id uuid NOT NULL,
  user_id uuid NOT NULL DEFAULT auth.uid(),       -- operador que avaliou
  voto smallint NOT NULL CHECK (voto IN (-1, 1)),
  comentario text,
  texto_robo text,                                -- cópia da resposta avaliada
  validacao text CHECK (validacao IN ('confirmada', 'descartada')),
  validado_por uuid,
  validado_em timestamptz,
  observacao_gestao text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS bot_avaliacoes_chat_idx ON public.bot_avaliacoes (chat_id);
CREATE INDEX IF NOT EXISTS bot_avaliacoes_data_idx ON public.bot_avaliacoes (criado_em DESC);

ALTER TABLE public.bot_avaliacoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Equipe lê avaliações do robô" ON public.bot_avaliacoes;
CREATE POLICY "Equipe lê avaliações do robô" ON public.bot_avaliacoes FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Operador avalia" ON public.bot_avaliacoes;
CREATE POLICY "Operador avalia" ON public.bot_avaliacoes FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Operador muda o próprio voto" ON public.bot_avaliacoes;
CREATE POLICY "Operador muda o próprio voto" ON public.bot_avaliacoes FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Operador apaga o próprio voto" ON public.bot_avaliacoes;
CREATE POLICY "Operador apaga o próprio voto" ON public.bot_avaliacoes FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND validacao IS NULL);
DROP POLICY IF EXISTS "Gestão valida" ON public.bot_avaliacoes;
CREATE POLICY "Gestão valida" ON public.bot_avaliacoes FOR UPDATE TO authenticated
  USING ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')))
  WITH CHECK ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')));

-- Só a gestão mexe na validação; o operador não troca o voto depois de validado.
CREATE OR REPLACE FUNCTION public.bot_avaliacoes_protege() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE gestao boolean := public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor');
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- servidor (service role)
  IF NOT gestao THEN
    IF NEW.validacao IS DISTINCT FROM OLD.validacao OR NEW.validado_por IS DISTINCT FROM OLD.validado_por
       OR NEW.observacao_gestao IS DISTINCT FROM OLD.observacao_gestao THEN
      RAISE EXCEPTION 'Só a gestão valida avaliações do robô.';
    END IF;
    IF OLD.validacao IS NOT NULL THEN RAISE EXCEPTION 'Avaliação já validada pela gestão.'; END IF;
  END IF;
  NEW.atualizado_em := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bot_avaliacoes_protege ON public.bot_avaliacoes;
CREATE TRIGGER bot_avaliacoes_protege BEFORE UPDATE ON public.bot_avaliacoes FOR EACH ROW EXECUTE FUNCTION public.bot_avaliacoes_protege();

DROP POLICY IF EXISTS "Only active staff" ON public.bot_avaliacoes;
CREATE POLICY "Only active staff" ON public.bot_avaliacoes AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_active_staff())) WITH CHECK ((SELECT public.is_active_staff()));
