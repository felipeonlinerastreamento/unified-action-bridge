-- Estoque › Chips: o GSystem passou a devolver os chips pela API (GET /chips, dez/2026).
-- A rotina de hora em hora (sync-gsystem-equipamentos) também copia os chips para estoque_chips,
-- atualizando número, status, fornecedor, operadora e APN pelo ICCID. Plano, observação e data de
-- ativação continuam sendo do Gestão (não vêm do GSystem e não são sobrescritos).
ALTER TABLE public.estoque_chips
  ADD COLUMN IF NOT EXISTS gsystem_codigo integer,
  ADD COLUMN IF NOT EXISTS gsystem_status text,
  ADD COLUMN IF NOT EXISTS equipamento_gsystem text,
  ADD COLUMN IF NOT EXISTS valor_mensal numeric(12,2),
  ADD COLUMN IF NOT EXISTS empresa text,
  ADD COLUMN IF NOT EXISTS gsystem_synced_at timestamptz;
CREATE INDEX IF NOT EXISTS estoque_chips_gsystem_codigo_idx ON public.estoque_chips (gsystem_codigo);
