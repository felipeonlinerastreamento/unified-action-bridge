-- Oportunidade × Pós-venda e anexos na oportunidade.
-- 1) crm_opportunities.carteira_id liga a oportunidade ao cliente da carteira do Pós-venda
--    (preenchido sozinho pelo CNPJ/CPF da oportunidade ou pelo CNPJ da empresa vinculada).
-- 2) crm_posvenda_contatos.opportunity_id liga o contato que gerou a oportunidade.
-- 3) crm_opportunity_anexos: arquivos da oportunidade no bucket privado crm-projetos, pasta oportunidades/<id>/.

ALTER TABLE public.crm_opportunities
  ADD COLUMN IF NOT EXISTS carteira_id uuid REFERENCES public.crm_posvenda_carteira(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS crm_opportunities_carteira_idx ON public.crm_opportunities (carteira_id, created_at DESC);

ALTER TABLE public.crm_posvenda_contatos
  ADD COLUMN IF NOT EXISTS opportunity_id uuid REFERENCES public.crm_opportunities(id) ON DELETE SET NULL;

-- Cliente da carteira pelo documento (só dígitos) da oportunidade ou da empresa vinculada.
-- SECURITY DEFINER porque a carteira só é visível para quem tem a aba Pós-venda; devolve só o id.
CREATE OR REPLACE FUNCTION public.crm_carteira_da_oportunidade(_cnpj text, _company_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _doc text := regexp_replace(coalesce(_cnpj, ''), '\D', '', 'g');
  _id uuid;
BEGIN
  IF _doc = '' AND _company_id IS NOT NULL THEN
    SELECT regexp_replace(coalesce(cnpj, ''), '\D', '', 'g') INTO _doc FROM public.companies WHERE id = _company_id;
  END IF;
  IF coalesce(_doc, '') = '' THEN RETURN NULL; END IF;
  SELECT id INTO _id FROM public.crm_posvenda_carteira
   WHERE regexp_replace(documento, '\D', '', 'g') = _doc
   ORDER BY ativo DESC, created_at
   LIMIT 1;
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public.crm_carteira_da_oportunidade(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_carteira_da_oportunidade(text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.crm_oportunidade_liga_carteira()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  _id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.carteira_id IS NULL THEN
      NEW.carteira_id := public.crm_carteira_da_oportunidade(NEW.cnpj, NEW.company_id);
    END IF;
  ELSIF NEW.cnpj IS DISTINCT FROM OLD.cnpj OR NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    -- Trocou o cliente da oportunidade: religa; sem cliente na carteira, mantém o vínculo anterior.
    _id := public.crm_carteira_da_oportunidade(NEW.cnpj, NEW.company_id);
    IF _id IS NOT NULL THEN NEW.carteira_id := _id; END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_crm_oportunidade_liga_carteira ON public.crm_opportunities;
CREATE TRIGGER trg_crm_oportunidade_liga_carteira
  BEFORE INSERT OR UPDATE OF cnpj, company_id ON public.crm_opportunities
  FOR EACH ROW EXECUTE FUNCTION public.crm_oportunidade_liga_carteira();

-- Liga as oportunidades que já existem, sem mexer na data de atualização nem disparar a criação de projetos.
ALTER TABLE public.crm_opportunities DISABLE TRIGGER update_crm_opportunities_updated_at;
ALTER TABLE public.crm_opportunities DISABLE TRIGGER trg_crm_projeto_online360;
UPDATE public.crm_opportunities
   SET carteira_id = public.crm_carteira_da_oportunidade(cnpj, company_id)
 WHERE carteira_id IS NULL
   AND public.crm_carteira_da_oportunidade(cnpj, company_id) IS NOT NULL;
ALTER TABLE public.crm_opportunities ENABLE TRIGGER update_crm_opportunities_updated_at;
ALTER TABLE public.crm_opportunities ENABLE TRIGGER trg_crm_projeto_online360;

-- Anexos da oportunidade: quem enxerga a oportunidade (regras da própria crm_opportunities) vê e anexa.
CREATE TABLE IF NOT EXISTS public.crm_opportunity_anexos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES public.crm_opportunities(id) ON DELETE CASCADE,
  nome text NOT NULL,
  path text NOT NULL UNIQUE,
  tamanho bigint,
  tipo text,
  user_id uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_opportunity_anexos_opp_idx ON public.crm_opportunity_anexos (opportunity_id, created_at DESC);

ALTER TABLE public.crm_opportunity_anexos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "opp_anexos_select" ON public.crm_opportunity_anexos;
CREATE POLICY "opp_anexos_select" ON public.crm_opportunity_anexos FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.crm_opportunities o WHERE o.id = opportunity_id));
DROP POLICY IF EXISTS "opp_anexos_insert" ON public.crm_opportunity_anexos;
CREATE POLICY "opp_anexos_insert" ON public.crm_opportunity_anexos FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.crm_opportunities o WHERE o.id = opportunity_id));
DROP POLICY IF EXISTS "opp_anexos_delete" ON public.crm_opportunity_anexos;
CREATE POLICY "opp_anexos_delete" ON public.crm_opportunity_anexos FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.crm_opportunities o WHERE o.id = opportunity_id)
         AND (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor')));
DROP POLICY IF EXISTS "Only active staff" ON public.crm_opportunity_anexos;
CREATE POLICY "Only active staff" ON public.crm_opportunity_anexos AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, INSERT, DELETE ON public.crm_opportunity_anexos TO authenticated;
GRANT ALL ON public.crm_opportunity_anexos TO service_role;

-- Arquivos: pasta oportunidades/<id da oportunidade>/ no bucket crm-projetos, para quem enxerga a oportunidade
-- (as regras antigas do bucket continuam valendo para quem tem a aba Pós-venda).
DROP POLICY IF EXISTS "crm_oportunidades_files_select" ON storage.objects;
CREATE POLICY "crm_oportunidades_files_select" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'crm-projetos' AND (storage.foldername(name))[1] = 'oportunidades'
         AND EXISTS (SELECT 1 FROM public.crm_opportunities o WHERE o.id::text = (storage.foldername(name))[2]));
DROP POLICY IF EXISTS "crm_oportunidades_files_insert" ON storage.objects;
CREATE POLICY "crm_oportunidades_files_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'crm-projetos' AND (storage.foldername(name))[1] = 'oportunidades'
              AND EXISTS (SELECT 1 FROM public.crm_opportunities o WHERE o.id::text = (storage.foldername(name))[2]));
DROP POLICY IF EXISTS "crm_oportunidades_files_delete" ON storage.objects;
CREATE POLICY "crm_oportunidades_files_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'crm-projetos' AND (storage.foldername(name))[1] = 'oportunidades'
         AND EXISTS (SELECT 1 FROM public.crm_opportunities o WHERE o.id::text = (storage.foldername(name))[2]));
