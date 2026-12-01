-- CRM › Pós-venda › Projetos: Kanban das oportunidades ganhas (implantação do Online 360).
CREATE TABLE IF NOT EXISTS public.crm_projeto_etapas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  position int NOT NULL,
  color text,
  sla_days int NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.crm_projeto_etapas (name, position, color, sla_days)
SELECT v.name, v.position, v.color, v.sla
FROM (VALUES
  ('Levantamento de necessidades', 1, '#6366f1', 0),
  ('Desenvolvimento', 2, '#0ea5e9', 0),
  ('Validação', 3, '#f59e0b', 0),
  ('Teste', 4, '#a855f7', 0),
  ('Ajustes / Alinhamento', 5, '#ef4444', 0),
  ('Acompanhamento (1 Mês)', 6, '#10b981', 30)
) AS v(name, position, color, sla)
WHERE NOT EXISTS (SELECT 1 FROM public.crm_projeto_etapas);

CREATE TABLE IF NOT EXISTS public.crm_projetos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid UNIQUE REFERENCES public.crm_opportunities(id) ON DELETE SET NULL,
  etapa_id uuid REFERENCES public.crm_projeto_etapas(id) ON DELETE SET NULL,
  etapa_entered_at timestamptz NOT NULL DEFAULT now(),
  title text NOT NULL,
  produto text,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  company_name text,
  contact_name text,
  contact_phone text,
  owner_id uuid,
  expected_value numeric,
  notes text,
  status text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'concluido', 'cancelado')),
  concluido_em timestamptz,
  origem text NOT NULL DEFAULT 'manual',
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_projetos_etapa_idx ON public.crm_projetos (etapa_id);

-- Data de entrada na etapa e updated_at.
CREATE OR REPLACE FUNCTION public.crm_projetos_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' AND NEW.etapa_id IS DISTINCT FROM OLD.etapa_id THEN
    NEW.etapa_entered_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_crm_projetos_touch ON public.crm_projetos;
CREATE TRIGGER trg_crm_projetos_touch BEFORE UPDATE ON public.crm_projetos
  FOR EACH ROW EXECUTE FUNCTION public.crm_projetos_touch();

ALTER TABLE public.crm_projeto_etapas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_projetos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "projeto_etapas_select" ON public.crm_projeto_etapas;
CREATE POLICY "projeto_etapas_select" ON public.crm_projeto_etapas FOR SELECT TO authenticated
  USING (public.crm_tab_allowed('posvenda'));
DROP POLICY IF EXISTS "projeto_etapas_manage" ON public.crm_projeto_etapas;
CREATE POLICY "projeto_etapas_manage" ON public.crm_projeto_etapas FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor'));

DROP POLICY IF EXISTS "projetos_all" ON public.crm_projetos;
CREATE POLICY "projetos_all" ON public.crm_projetos FOR ALL TO authenticated
  USING (public.crm_tab_allowed('posvenda')) WITH CHECK (public.crm_tab_allowed('posvenda'));

DROP POLICY IF EXISTS "Only active staff" ON public.crm_projeto_etapas;
CREATE POLICY "Only active staff" ON public.crm_projeto_etapas AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
DROP POLICY IF EXISTS "Only active staff" ON public.crm_projetos;
CREATE POLICY "Only active staff" ON public.crm_projetos AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());

-- Oportunidade do produto Online 360: tipo, categoria, título ou itens do contrato mencionam "Online 360".
CREATE OR REPLACE FUNCTION public.crm_eh_online360(o public.crm_opportunities)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(o.opportunity_type, '') ~* 'online\s*360'
      OR coalesce(o.title, '') ~* 'online\s*360'
      OR coalesce(o.contract_items::text, '') ~* 'online\s*360'
      OR EXISTS (SELECT 1 FROM public.crm_categories c WHERE c.id = o.category_id AND c.name ~* 'online\s*360');
$$;

-- Automação: oportunidade Online 360 que chega na etapa ganha (última do funil) abre um projeto
-- na primeira etapa de Projetos. Uma oportunidade gera no máximo um projeto.
CREATE OR REPLACE FUNCTION public.crm_criar_projeto_online360()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ganha boolean; primeira uuid;
BEGIN
  SELECT is_won INTO ganha FROM public.crm_pipeline_stages WHERE id = NEW.stage_id;
  IF coalesce(ganha, false) IS NOT TRUE THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.stage_id IS NOT DISTINCT FROM NEW.stage_id
     AND OLD.opportunity_type IS NOT DISTINCT FROM NEW.opportunity_type
     AND OLD.category_id IS NOT DISTINCT FROM NEW.category_id THEN RETURN NEW; END IF;
  IF NOT public.crm_eh_online360(NEW) THEN RETURN NEW; END IF;
  SELECT id INTO primeira FROM public.crm_projeto_etapas WHERE is_active ORDER BY position LIMIT 1;
  INSERT INTO public.crm_projetos (opportunity_id, etapa_id, title, produto, company_id, company_name,
    contact_name, contact_phone, owner_id, expected_value, origem, created_by)
  VALUES (NEW.id, primeira, coalesce(NEW.title, 'Projeto Online 360'), 'Online 360', NEW.company_id, NEW.company_name,
    NEW.contact_name, NEW.contact_phone, NEW.owner_id, NEW.expected_value, 'automatico', NEW.owner_id)
  ON CONFLICT (opportunity_id) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_crm_projeto_online360 ON public.crm_opportunities;
CREATE TRIGGER trg_crm_projeto_online360 AFTER INSERT OR UPDATE ON public.crm_opportunities
  FOR EACH ROW EXECUTE FUNCTION public.crm_criar_projeto_online360();

-- Oportunidades Online 360 já ganhas entram uma vez na primeira etapa.
INSERT INTO public.crm_projetos (opportunity_id, etapa_id, title, produto, company_id, company_name,
  contact_name, contact_phone, owner_id, expected_value, origem, created_by)
SELECT o.id, (SELECT id FROM public.crm_projeto_etapas WHERE is_active ORDER BY position LIMIT 1),
  coalesce(o.title, 'Projeto Online 360'), 'Online 360', o.company_id, o.company_name,
  o.contact_name, o.contact_phone, o.owner_id, o.expected_value, 'automatico', o.owner_id
FROM public.crm_opportunities o
JOIN public.crm_pipeline_stages s ON s.id = o.stage_id AND s.is_won
WHERE public.crm_eh_online360(o)
ON CONFLICT (opportunity_id) DO NOTHING;
