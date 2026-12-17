-- 0153 — Chamado que deixa de ser "Agendamento" sai da trava "A resolver" (relato do Felipe, 17/12/2026,
-- protocolo 12557: categoria trocada para Acompanhamento e o atendimento não conseguia finalizar).
--
-- A 0150 põe o Agendamento em tech_stage = 'a_resolver' desde a criação. Ao trocar a categoria para outra que não
-- trava, a etapa ficava e a finalização continuava bloqueada. Decisão do Felipe: trocou a categoria, não vale mais
-- a regra. Na troca de Agendamento para outra categoria, a etapa "A resolver" volta a vazio. As outras etapas do
-- fluxo técnico (aguardando agendamento, agendado), que vêm do termo, não mudam.

CREATE OR REPLACE FUNCTION public.agendamento_fica_a_resolver()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.categoria_trava_a_resolver(NEW.category) THEN
    IF TG_OP = 'UPDATE'
       AND public.categoria_trava_a_resolver(OLD.category)
       AND NEW.tech_stage = 'a_resolver'
       AND OLD.tech_stage = 'a_resolver' THEN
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

-- Chamados abertos que já saíram do Agendamento e ficaram presos (pelo registro da troca). Os 4 de 17/12
-- (12493, 12557, 12558, 12560) já foram soltos direto no banco; aqui fica para qualquer outro.
UPDATE public.service_tickets t
   SET tech_stage = NULL
 WHERE t.status <> 'finalizado'
   AND t.tech_stage = 'a_resolver'
   AND NOT public.categoria_trava_a_resolver(t.category)
   AND EXISTS (SELECT 1 FROM public.ticket_comments c WHERE c.ticket_id = t.id AND c.content ILIKE 'Categoria alterada de "Agendamento"%');
