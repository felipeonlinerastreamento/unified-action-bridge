-- =====================================================================
-- 0203 — Financeiro: cobranças repetidas e documentos que não são da empresa (29/12/2026).
-- Nada é apagado: o lançamento separado fica 'cancelado' (sai dos totais e da fila) guardando o motivo,
-- quem separou e a situação anterior, para poder voltar.
-- =====================================================================
ALTER TABLE public.fin_lancamentos ADD COLUMN IF NOT EXISTS duplicado_de uuid REFERENCES public.fin_lancamentos(id) ON DELETE SET NULL;
ALTER TABLE public.fin_lancamentos ADD COLUMN IF NOT EXISTS separado_tipo text;
ALTER TABLE public.fin_lancamentos ADD COLUMN IF NOT EXISTS separado_motivo text;
ALTER TABLE public.fin_lancamentos ADD COLUMN IF NOT EXISTS separado_status text;
ALTER TABLE public.fin_lancamentos ADD COLUMN IF NOT EXISTS separado_por uuid;
ALTER TABLE public.fin_lancamentos ADD COLUMN IF NOT EXISTS separado_em timestamptz;
ALTER TABLE public.fin_lancamentos ADD COLUMN IF NOT EXISTS pagador_documento text;
ALTER TABLE public.fin_lancamentos DROP CONSTRAINT IF EXISTS fin_lancamentos_separado_check;
ALTER TABLE public.fin_lancamentos ADD CONSTRAINT fin_lancamentos_separado_check
  CHECK (separado_tipo IS NULL OR separado_tipo IN ('duplicado','nao_pertence','nao_cobranca','suspeito'));
CREATE INDEX IF NOT EXISTS fin_lancamentos_duplicado_idx ON public.fin_lancamentos (duplicado_de) WHERE duplicado_de IS NOT NULL;
COMMENT ON COLUMN public.fin_lancamentos.duplicado_de IS 'Lançamento que ficou valendo quando este era a mesma conta.';
COMMENT ON COLUMN public.fin_lancamentos.pagador_documento IS 'CNPJ/CPF de quem a cobrança manda pagar, lido do documento.';

ALTER TABLE public.fin_evidencias DROP CONSTRAINT IF EXISTS fin_evidencias_tipo_check;
ALTER TABLE public.fin_evidencias ADD CONSTRAINT fin_evidencias_tipo_check
  CHECK (tipo IN ('regra_alterada','valor_divergente','aumento_valor','boleto_fora_dda','dda_sem_cobranca','aprovacao','pagamento','tributo_divergente','tarifa_alterada','medicao_conferida','conclusao','pendencia','duplicidade','separado','risco_golpe'));
