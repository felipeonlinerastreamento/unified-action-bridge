-- =====================================================================
-- 0201 — Financeiro: valor integral da nota (28/12/2026).
-- `valor` continua sendo o que se paga (boleto, já sem os impostos retidos). A conferência de fornecedor
-- (regras, auditoria e conclusões) passa a usar o valor integral da nota, antes das retenções.
-- Vazio = nota ainda não lida ou não informada.
-- =====================================================================
ALTER TABLE public.fin_lancamentos ADD COLUMN IF NOT EXISTS valor_bruto numeric(14,2);
ALTER TABLE public.fin_lancamentos DROP CONSTRAINT IF EXISTS fin_lancamentos_valor_bruto_check;
ALTER TABLE public.fin_lancamentos ADD CONSTRAINT fin_lancamentos_valor_bruto_check CHECK (valor_bruto IS NULL OR valor_bruto > 0);
COMMENT ON COLUMN public.fin_lancamentos.valor_bruto IS 'Valor integral da nota, antes dos impostos retidos. Vazio = não informado.';
