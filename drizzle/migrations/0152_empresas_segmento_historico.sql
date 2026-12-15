-- 0152 — Histórico de quem atualizou o Segmento das empresas (pedido do Felipe, 15/12/2026).
-- Cada mudança de companies.segmento (cadastro em Empresas › Dados, busca pelo CNPJ ou o botão
-- "Preencher segmentos pelo CNPJ" da Carteira do Pós-venda) vira uma linha aqui, com quem alterou.
-- Alimenta o gráfico de evolução em CRM › Pós-venda › Histórico. Só o gatilho grava.

CREATE TABLE IF NOT EXISTS public.empresas_segmento_historico (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  company_name text,
  segmento_anterior text,
  segmento_novo text,
  alterado_por uuid,             -- auth user id (null = rotina/sistema)
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS empresas_segmento_historico_data_idx ON public.empresas_segmento_historico (created_at DESC);
CREATE INDEX IF NOT EXISTS empresas_segmento_historico_empresa_idx ON public.empresas_segmento_historico (company_id, created_at DESC);

ALTER TABLE public.empresas_segmento_historico ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "segmento_historico_select" ON public.empresas_segmento_historico;
CREATE POLICY "segmento_historico_select" ON public.empresas_segmento_historico FOR SELECT TO authenticated
  USING (public.crm_tab_allowed('posvenda') OR public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor'));
DROP POLICY IF EXISTS "Only active staff" ON public.empresas_segmento_historico;
CREATE POLICY "Only active staff" ON public.empresas_segmento_historico AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT ON public.empresas_segmento_historico TO authenticated;
GRANT ALL ON public.empresas_segmento_historico TO service_role;

CREATE OR REPLACE FUNCTION public.registrar_mudanca_segmento()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  antes text := CASE WHEN TG_OP = 'UPDATE' THEN nullif(trim(OLD.segmento), '') END;
  depois text := nullif(trim(NEW.segmento), '');
BEGIN
  IF antes IS NOT DISTINCT FROM depois THEN RETURN NEW; END IF;
  INSERT INTO public.empresas_segmento_historico (company_id, company_name, segmento_anterior, segmento_novo, alterado_por)
  VALUES (NEW.id, NEW.name, antes, depois, auth.uid());
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_registrar_mudanca_segmento ON public.companies;
CREATE TRIGGER trg_registrar_mudanca_segmento
  AFTER INSERT OR UPDATE OF segmento ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.registrar_mudanca_segmento();
