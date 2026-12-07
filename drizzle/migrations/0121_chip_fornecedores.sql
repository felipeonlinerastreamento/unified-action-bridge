-- Estoque › Equipamentos & Chips: fornecedor do chip pela faixa do ICCID (prefixo).
-- O GSystem não informa o fornecedor do chip; a equipe cadastra uma vez por faixa e vale para todos os chips dela.
CREATE TABLE IF NOT EXISTS public.estoque_chip_fornecedores (
  prefixo text PRIMARY KEY CHECK (prefixo ~ '^[0-9]{4,19}$'),
  fornecedor text NOT NULL CHECK (length(btrim(fornecedor)) BETWEEN 1 AND 80),
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.estoque_chip_fornecedores ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "estoque_chip_fornecedores_staff" ON public.estoque_chip_fornecedores;
CREATE POLICY "estoque_chip_fornecedores_staff" ON public.estoque_chip_fornecedores FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.estoque_chip_fornecedores TO authenticated;
GRANT ALL ON public.estoque_chip_fornecedores TO service_role;
