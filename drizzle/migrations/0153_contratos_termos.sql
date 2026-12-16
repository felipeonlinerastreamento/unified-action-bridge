-- 0153 — Contratos: envio de outros termos para assinatura ao cliente já cadastrado (pedido do Felipe, 16/12/2026).
-- Os modelos ganham um tipo: 'contrato' (as duas partes do contrato: licenciamento + Termo de Adesão)
-- ou 'termo' (modelos avulsos criados em Contratos › Modelos, ex.: termo aditivo, termo de responsabilidade).
-- Cada documento em public.contratos passa a ter tipo_documento 'contrato' | 'termo'; o termo guarda o
-- modelo usado e o nome dele congelado (o texto é congelado no envio, como no contrato).
-- Termos não entram em vigência, vencimento, reajuste nem conferência financeira.

ALTER TABLE public.contratos_modelos ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'contrato';
ALTER TABLE public.contratos_modelos ADD COLUMN IF NOT EXISTS ativo boolean NOT NULL DEFAULT true;
DO $$ BEGIN
  ALTER TABLE public.contratos_modelos ADD CONSTRAINT contratos_modelos_tipo_chk CHECK (tipo IN ('contrato','termo'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.contratos ADD COLUMN IF NOT EXISTS tipo_documento text NOT NULL DEFAULT 'contrato';
ALTER TABLE public.contratos ADD COLUMN IF NOT EXISTS modelo_termo_id uuid REFERENCES public.contratos_modelos(id) ON DELETE SET NULL;
ALTER TABLE public.contratos ADD COLUMN IF NOT EXISTS modelo_termo_nome text;
ALTER TABLE public.contratos ADD COLUMN IF NOT EXISTS origem_contrato_id uuid REFERENCES public.contratos(id) ON DELETE SET NULL;
DO $$ BEGIN
  ALTER TABLE public.contratos ADD CONSTRAINT contratos_tipo_documento_chk CHECK (tipo_documento IN ('contrato','termo'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS contratos_tipo_documento_idx ON public.contratos (tipo_documento);
