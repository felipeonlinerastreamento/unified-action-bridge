-- 0153 — Chamado que deixa de ser "Agendamento" sai da trava "A resolver" (relato do Felipe, 17/12/2026,
-- protocolo 12557: categoria trocada para Acompanhamento e o atendimento não conseguia finalizar).
--
-- A 0150 põe o Agendamento em tech_stage = 'a_resolver' desde a criação. Ao trocar a categoria para outra que não
-- trava, a etapa ficava e a finalização continuava bloqueada. Agora, na troca de categoria, a etapa volta a vazio
-- quando o chamado ainda está "A resolver" e não tem termo de serviço técnico nem teste ligado ao protocolo
-- (ou seja, a etapa só existia por causa da categoria). Chamado com termo ou teste continua no fluxo.

CREATE OR REPLACE FUNCTION public.agendamento_fica_a_resolver()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.categoria_trava_a_resolver(NEW.category) THEN
    IF TG_OP = 'UPDATE'
       AND public.categoria_trava_a_resolver(OLD.category)
       AND NEW.tech_stage = 'a_resolver'
       AND OLD.tech_stage = 'a_resolver'
       AND NEW.tech_protocol_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.technical_service_terms x WHERE x.ticket_id = NEW.id)
       AND NOT EXISTS (SELECT 1 FROM public.service_tickets s WHERE s.tech_protocol_id = NEW.id) THEN
      NEW.tech_stage := NULL;
    END IF;
    RETURN NEW;
  END IF;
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

-- Chamados abertos que já saíram do Agendamento e ficaram presos (mesmas condições, pelo registro da troca).
UPDATE public.service_tickets t
   SET tech_stage = NULL
 WHERE t.status <> 'finalizado'
   AND t.tech_stage = 'a_resolver'
   AND t.tech_protocol_id IS NULL
   AND NOT public.categoria_trava_a_resolver(t.category)
   AND NOT EXISTS (SELECT 1 FROM public.technical_service_terms x WHERE x.ticket_id = t.id)
   AND NOT EXISTS (SELECT 1 FROM public.service_tickets s WHERE s.tech_protocol_id = t.id)
   AND EXISTS (SELECT 1 FROM public.ticket_comments c WHERE c.ticket_id = t.id AND c.content ILIKE 'Categoria alterada de "Agendamento"%');
