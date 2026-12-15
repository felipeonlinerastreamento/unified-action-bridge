-- 0150 — Fluxo de agendamento de serviço técnico (pedido do Felipe, 15/12/2026).
--
-- 1) Chamado de categoria "Agendamento" nasce e fica "A resolver" (tech_stage = 'a_resolver').
--    O atendimento não finaliza: só o fluxo de teste de equipamento (setor de teste, teste
--    "Serviço concluído" com este protocolo) ou gestor/admin com justificativa. A trava de
--    finalização já existe (enforce_technical_term_before_finalize) para chamados com etapa
--    técnica; aqui o Agendamento passa a ter essa etapa desde a criação.
-- 2) Laboratório como corresponsável: o chamado do Agendamento com item a liberar aparece na
--    fila do Laboratório (regra na tela: src/lib/laboratorio-itens.ts). Quando o Laboratório
--    libera o último item pendente, a parte dele fica concluída (laboratorio_concluido_at):
--    o chamado sai da fila do Laboratório e continua aberto na fila do Agendamento.

CREATE OR REPLACE FUNCTION public.categoria_trava_a_resolver(_category text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  -- Mesma lista de src/lib/technical-service-cycle.ts (CATEGORIAS_TRAVA_A_RESOLVER).
  SELECT lower(trim(coalesce(_category, ''))) IN ('agendamento')
$$;

CREATE OR REPLACE FUNCTION public.agendamento_fica_a_resolver()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.categoria_trava_a_resolver(NEW.category) THEN RETURN NEW; END IF;
  IF NEW.tech_stage IS NOT NULL THEN RETURN NEW; END IF;
  -- Histórico: chamado que já estava finalizado continua como está.
  IF TG_OP = 'UPDATE' AND OLD.status = 'finalizado' AND NEW.status = 'finalizado' THEN RETURN NEW; END IF;

  -- Finalização pelo sistema (sem usuário, ex.: rotinas do servidor): não mexe.
  IF NEW.status = 'finalizado' AND auth.uid() IS NULL THEN RETURN NEW; END IF;

  -- Tentativa de finalizar (na criação ou junto com a troca de categoria) por um usuário.
  IF NEW.status = 'finalizado' THEN
    IF length(trim(coalesce(NEW.technical_term_override_reason,''))) >= 10
       AND (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'gestor')) THEN
      NEW.technical_term_override_by := auth.uid();
      NEW.tech_stage := 'concluido';
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Chamado de Agendamento fica "A resolver": só o setor de teste finaliza (teste "Serviço concluído" com este protocolo). Gestores podem finalizar com justificativa.' USING ERRCODE = 'P0001';
  END IF;

  NEW.tech_stage := 'a_resolver';
  RETURN NEW;
END $$;

-- Nome começa com "trg_a" para rodar antes de trg_service_tickets_technical_term (ordem alfabética).
DROP TRIGGER IF EXISTS trg_agendamento_fica_a_resolver ON public.service_tickets;
CREATE TRIGGER trg_agendamento_fica_a_resolver
  BEFORE INSERT OR UPDATE OF status, category, tech_stage ON public.service_tickets
  FOR EACH ROW EXECUTE FUNCTION public.agendamento_fica_a_resolver();

-- Agendamentos já abertos sem etapa passam a "A resolver" (os finalizados não mudam).
UPDATE public.service_tickets
   SET tech_stage = 'a_resolver'
 WHERE public.categoria_trava_a_resolver(category)
   AND status <> 'finalizado'
   AND tech_stage IS NULL;

-- Parte do Laboratório no chamado de outro setor.
ALTER TABLE public.service_tickets
  ADD COLUMN IF NOT EXISTS laboratorio_concluido_at timestamptz,
  ADD COLUMN IF NOT EXISTS laboratorio_concluido_by uuid;

COMMENT ON COLUMN public.service_tickets.laboratorio_concluido_at IS
  'Quando o Laboratório concluiu a parte dele (liberou o último item ou clicou em concluir). O chamado sai da fila do Laboratório e segue aberto no setor dono.';

CREATE OR REPLACE FUNCTION public.laboratorio_parte_sync()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _quem uuid;
BEGIN
  -- Item novo a liberar (ou liberação desfeita): o Laboratório volta a ser corresponsável.
  IF NEW.status = 'pendente' THEN
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'pendente' THEN
      UPDATE public.service_tickets
         SET laboratorio_concluido_at = NULL, laboratorio_concluido_by = NULL
       WHERE id = NEW.ticket_id AND laboratorio_concluido_at IS NOT NULL;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN RETURN NEW; END IF;

  -- Liberou o último item pendente: parte do Laboratório concluída.
  IF NEW.status = 'liberado' AND OLD.status IS DISTINCT FROM 'liberado'
     AND NOT EXISTS (
       SELECT 1 FROM public.ticket_liberacao_items i
        WHERE i.ticket_id = NEW.ticket_id AND i.status = 'pendente'
     ) THEN
    _quem := coalesce(NEW.liberado_by, auth.uid());
    UPDATE public.service_tickets
       SET laboratorio_concluido_at = now(), laboratorio_concluido_by = _quem
     WHERE id = NEW.ticket_id
       AND status <> 'finalizado'
       AND laboratorio_concluido_at IS NULL
       AND coalesce(sector, '') NOT ILIKE '%laborat%';
    IF FOUND THEN
      INSERT INTO public.ticket_comments (ticket_id, user_id, content, comment_type)
      VALUES (NEW.ticket_id, _quem,
        'Laboratório concluiu a parte dele (equipamento liberado). O chamado segue aberto com o setor responsável.',
        'sistema');
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_laboratorio_parte_sync ON public.ticket_liberacao_items;
CREATE TRIGGER trg_laboratorio_parte_sync
  AFTER INSERT OR UPDATE OF status ON public.ticket_liberacao_items
  FOR EACH ROW EXECUTE FUNCTION public.laboratorio_parte_sync();
