-- Teste de equipamento: o protocolo de abertura é pedido na conversa, quando a equipe de atendimento
-- finaliza o teste com o técnico. Depois, o Administrativo finaliza o chamado sem precisar do protocolo.
DROP TRIGGER IF EXISTS trg_enforce_tech_test_protocol ON public.service_tickets;
