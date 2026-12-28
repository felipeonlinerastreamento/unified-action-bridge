-- =====================================================================
-- 0196 — Financeiro › Auditoria de fornecedores › Conclusões (28/12/2026).
-- As conclusões são calculadas na hora; aqui fica só a decisão tomada sobre cada uma, com a foto dos
-- números vistos naquele momento. Acesso: can_access_finance(), como o resto dos fin_*.
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.fin_fornecedor_conclusoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fornecedor_id uuid NOT NULL REFERENCES public.fin_fornecedores(id) ON DELETE CASCADE,
  chave text NOT NULL CHECK (length(chave) BETWEEN 1 AND 200),
  decisao text NOT NULL CHECK (decisao IN ('contestar','aceito','resolvido')),
  observacao text CHECK (observacao IS NULL OR length(observacao) <= 1000),
  dados jsonb NOT NULL DEFAULT '{}'::jsonb,
  decidido_por uuid DEFAULT auth.uid(),
  decidido_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fornecedor_id, chave)
);
ALTER TABLE public.fin_fornecedor_conclusoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_fornecedor_conclusoes FROM anon;
GRANT ALL ON public.fin_fornecedor_conclusoes TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fin_fornecedor_conclusoes TO authenticated;
DROP POLICY IF EXISTS "Only active staff" ON public.fin_fornecedor_conclusoes;
CREATE POLICY "Only active staff" ON public.fin_fornecedor_conclusoes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
DROP POLICY IF EXISTS fin_fornecedor_conclusoes_all ON public.fin_fornecedor_conclusoes;
CREATE POLICY fin_fornecedor_conclusoes_all ON public.fin_fornecedor_conclusoes FOR ALL TO authenticated
  USING (public.can_access_finance()) WITH CHECK (public.can_access_finance());
