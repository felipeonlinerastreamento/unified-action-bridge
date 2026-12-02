-- CRM › Parâmetros: produtos (as categorias das oportunidades) com valor mínimo e ideal.
ALTER TABLE public.crm_categories
  ADD COLUMN IF NOT EXISTS valor_minimo numeric,
  ADD COLUMN IF NOT EXISTS valor_ideal numeric,
  ADD COLUMN IF NOT EXISTS ativo boolean NOT NULL DEFAULT true;

-- Projetos: produto = categoria da oportunidade; previsão de entrega para os filtros por data.
ALTER TABLE public.crm_projetos
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.crm_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS previsao_entrega date;

-- Projetos criados pela automação herdam a categoria da oportunidade.
UPDATE public.crm_projetos p SET category_id = o.category_id
FROM public.crm_opportunities o
WHERE p.opportunity_id = o.id AND p.category_id IS NULL AND o.category_id IS NOT NULL;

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
  INSERT INTO public.crm_projetos (opportunity_id, etapa_id, title, produto, category_id, company_id, company_name,
    contact_name, contact_phone, owner_id, expected_value, origem, created_by)
  VALUES (NEW.id, primeira, coalesce(NEW.title, 'Projeto Online 360'), 'Online 360', NEW.category_id, NEW.company_id, NEW.company_name,
    NEW.contact_name, NEW.contact_phone, NEW.owner_id, NEW.expected_value, 'automatico', NEW.owner_id)
  ON CONFLICT (opportunity_id) DO NOTHING;
  RETURN NEW;
END $$;

-- Comentários dos projetos.
CREATE TABLE IF NOT EXISTS public.crm_projeto_comentarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  projeto_id uuid NOT NULL REFERENCES public.crm_projetos(id) ON DELETE CASCADE,
  user_id uuid DEFAULT auth.uid(),
  texto text NOT NULL CHECK (length(texto) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_projeto_comentarios_projeto_idx ON public.crm_projeto_comentarios (projeto_id, created_at);

-- Anexos dos projetos (arquivos no bucket privado crm-projetos).
CREATE TABLE IF NOT EXISTS public.crm_projeto_anexos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  projeto_id uuid NOT NULL REFERENCES public.crm_projetos(id) ON DELETE CASCADE,
  nome text NOT NULL,
  path text NOT NULL UNIQUE,
  tamanho bigint,
  tipo text,
  user_id uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_projeto_anexos_projeto_idx ON public.crm_projeto_anexos (projeto_id);

ALTER TABLE public.crm_projeto_comentarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_projeto_anexos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "projeto_comentarios_select" ON public.crm_projeto_comentarios;
CREATE POLICY "projeto_comentarios_select" ON public.crm_projeto_comentarios FOR SELECT TO authenticated
  USING (public.crm_tab_allowed('posvenda'));
DROP POLICY IF EXISTS "projeto_comentarios_insert" ON public.crm_projeto_comentarios;
CREATE POLICY "projeto_comentarios_insert" ON public.crm_projeto_comentarios FOR INSERT TO authenticated
  WITH CHECK (public.crm_tab_allowed('posvenda') AND user_id = auth.uid());
DROP POLICY IF EXISTS "projeto_comentarios_delete" ON public.crm_projeto_comentarios;
CREATE POLICY "projeto_comentarios_delete" ON public.crm_projeto_comentarios FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "projeto_anexos_all" ON public.crm_projeto_anexos;
CREATE POLICY "projeto_anexos_all" ON public.crm_projeto_anexos FOR ALL TO authenticated
  USING (public.crm_tab_allowed('posvenda')) WITH CHECK (public.crm_tab_allowed('posvenda'));

DROP POLICY IF EXISTS "Only active staff" ON public.crm_projeto_comentarios;
CREATE POLICY "Only active staff" ON public.crm_projeto_comentarios AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
DROP POLICY IF EXISTS "Only active staff" ON public.crm_projeto_anexos;
CREATE POLICY "Only active staff" ON public.crm_projeto_anexos AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());

GRANT SELECT, INSERT, DELETE ON public.crm_projeto_comentarios TO authenticated;
GRANT ALL ON public.crm_projeto_comentarios TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_projeto_anexos TO authenticated;
GRANT ALL ON public.crm_projeto_anexos TO service_role;

INSERT INTO storage.buckets (id, name, public) VALUES ('crm-projetos', 'crm-projetos', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "crm_projetos_files_select" ON storage.objects;
CREATE POLICY "crm_projetos_files_select" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'crm-projetos' AND public.crm_tab_allowed('posvenda'));
DROP POLICY IF EXISTS "crm_projetos_files_insert" ON storage.objects;
CREATE POLICY "crm_projetos_files_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'crm-projetos' AND public.crm_tab_allowed('posvenda'));
DROP POLICY IF EXISTS "crm_projetos_files_delete" ON storage.objects;
CREATE POLICY "crm_projetos_files_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'crm-projetos' AND public.crm_tab_allowed('posvenda'));
