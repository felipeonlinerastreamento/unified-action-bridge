-- 0175 — Contratos: Termo de Ciência das Condições Contratuais (pedido do Felipe, 22/12/2026).
-- O termo é criado em "+ Novo contrato" (modelo `termo_ciencia` em contratos_modelos, semeado pelo
-- servidor no primeiro uso), cita o contrato anterior do cliente e, 5 dias corridos depois do envio
-- sem assinatura, a rotina diária o marca como 'aceito_tacito'.
ALTER TABLE public.contratos DROP CONSTRAINT IF EXISTS contratos_status_check;
ALTER TABLE public.contratos ADD CONSTRAINT contratos_status_check
  CHECK (status IN ('rascunho', 'enviado', 'assinado', 'cancelado', 'nao_assinado', 'aceito_tacito'));
