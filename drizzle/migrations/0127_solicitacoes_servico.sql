-- Solicitação de serviço técnico pela conversa (menu Ações): checklist interno por tipo (instalação,
-- manutenção, retirada) guardado como dados, termo de aceite enviado automaticamente, chamado no setor
-- Agendamento. O cliente só vê o termo.

CREATE TABLE IF NOT EXISTS public.solicitacoes_servico (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid,
  ticket_id uuid REFERENCES public.service_tickets(id) ON DELETE SET NULL,
  term_id uuid REFERENCES public.technical_service_terms(id) ON DELETE SET NULL,
  tipo text NOT NULL CHECK (tipo IN ('instalacao', 'manutencao', 'retirada')),
  dados jsonb NOT NULL DEFAULT '{}'::jsonb,
  setor_origem text,
  criado_por uuid,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solicitacoes_servico_chat_idx ON public.solicitacoes_servico (chat_id, criado_em DESC);
CREATE INDEX IF NOT EXISTS solicitacoes_servico_term_idx ON public.solicitacoes_servico (term_id);
CREATE INDEX IF NOT EXISTS solicitacoes_servico_ticket_idx ON public.solicitacoes_servico (ticket_id);

ALTER TABLE public.solicitacoes_servico ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "solicitacoes_servico_staff" ON public.solicitacoes_servico;
CREATE POLICY "solicitacoes_servico_staff" ON public.solicitacoes_servico FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
DROP POLICY IF EXISTS "Only active staff" ON public.solicitacoes_servico;
CREATE POLICY "Only active staff" ON public.solicitacoes_servico AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, INSERT, UPDATE ON public.solicitacoes_servico TO authenticated;
GRANT ALL ON public.solicitacoes_servico TO service_role;

-- Teste de equipamento: o número do protocolo de serviço técnico passa a ser obrigatório (sai a opção
-- "sem protocolo" com justificativa). Gestor ainda pode finalizar com justificativa de exceção.
CREATE OR REPLACE FUNCTION public.enforce_tech_test_protocol() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM 'finalizado' OR OLD.status = 'finalizado' THEN RETURN NEW; END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF lower(coalesce(NEW.category,'')) NOT LIKE '%teste de equipamento%' THEN RETURN NEW; END IF;
  IF NEW.created_at < timestamptz '2026-11-20 19:00:00+00' THEN RETURN NEW; END IF;
  IF NEW.tech_protocol_id IS NOT NULL AND NEW.test_result IS NOT NULL THEN RETURN NEW; END IF;
  -- Justificativa "sem protocolo" registrada antes desta mudança continua valendo.
  IF length(trim(coalesce(NEW.teste_sem_protocolo_justificativa,''))) >= 10
     AND NEW.teste_sem_protocolo_em < timestamptz '2026-12-09 15:00:00+00' THEN RETURN NEW; END IF;
  IF length(trim(coalesce(NEW.technical_term_override_reason,''))) >= 10
     AND (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'gestor')) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Teste de equipamento exige o número do protocolo de serviço técnico (o mesmo da abertura da solicitação) e o resultado do teste antes de finalizar.' USING ERRCODE='P0001';
END $$;

-- Chamado de serviço técnico aberto por solicitação da conversa só finaliza pelo teste de equipamento
-- (que grava tech_stage = 'concluido'), pela recusa (encerrado_recusa) ou por gestor com justificativa.
CREATE OR REPLACE FUNCTION public.enforce_solicitacao_ate_teste() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM 'finalizado' OR OLD.status = 'finalizado' THEN RETURN NEW; END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF NEW.tech_stage IN ('concluido', 'encerrado_recusa') THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.solicitacoes_servico s WHERE s.ticket_id = NEW.id) THEN RETURN NEW; END IF;
  IF length(trim(coalesce(NEW.technical_term_override_reason,''))) >= 10
     AND (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'gestor')) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Este chamado de serviço técnico fica aberto até o teste de equipamento ser finalizado com este número de protocolo.' USING ERRCODE='P0001';
END $$;
DROP TRIGGER IF EXISTS trg_enforce_solicitacao_ate_teste ON public.service_tickets;
CREATE TRIGGER trg_enforce_solicitacao_ate_teste BEFORE UPDATE OF status ON public.service_tickets
FOR EACH ROW EXECUTE FUNCTION public.enforce_solicitacao_ate_teste();
