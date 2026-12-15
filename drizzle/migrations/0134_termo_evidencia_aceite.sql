-- Evidência do aceite/recusa do termo técnico: aparelho e localização informados pelo navegador
-- e o relatório em PDF anexado ao chamado.
ALTER TABLE public.technical_service_terms
  ADD COLUMN IF NOT EXISTS responder_device jsonb,
  ADD COLUMN IF NOT EXISTS responder_geo jsonb,
  ADD COLUMN IF NOT EXISTS evidence_report_path text,
  ADD COLUMN IF NOT EXISTS evidence_report_at timestamptz;
