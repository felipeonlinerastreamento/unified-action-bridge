-- Estoque › Chips: cadastro dos chips (o GSystem não devolve a lista de chips pela API).
-- Alimentado pela planilha exportada do GSystem (ICCID, Número, Status, Fornecedor, Operadora, APN, Plano,
-- Observação, Data de Ativação). O vínculo com equipamento é gravado no GSystem e espelhado aqui.
CREATE TABLE IF NOT EXISTS public.estoque_chips (
  iccid text PRIMARY KEY CHECK (iccid ~ '^[0-9]{8,22}$'),
  numero text,
  status text,
  fornecedor text,
  operadora text,
  apn text,
  plano text,
  observacao text,
  data_ativacao date,
  equipamento_codigo bigint,
  importado_em timestamptz,
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS estoque_chips_numero_idx ON public.estoque_chips (regexp_replace(coalesce(numero, ''), '\D', '', 'g'));
ALTER TABLE public.estoque_chips ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "estoque_chips_staff" ON public.estoque_chips;
CREATE POLICY "estoque_chips_staff" ON public.estoque_chips FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.estoque_chips TO authenticated;
GRANT ALL ON public.estoque_chips TO service_role;
