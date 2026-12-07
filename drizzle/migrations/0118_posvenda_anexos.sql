-- Pós-venda: anexos do cliente da carteira (arquivos no bucket privado crm-projetos, pasta carteira/<id>/).
CREATE TABLE IF NOT EXISTS public.crm_posvenda_anexos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  carteira_id uuid NOT NULL REFERENCES public.crm_posvenda_carteira(id) ON DELETE CASCADE,
  nome text NOT NULL,
  path text NOT NULL UNIQUE,
  tamanho bigint,
  tipo text,
  user_id uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_posvenda_anexos_cliente_idx ON public.crm_posvenda_anexos (carteira_id, created_at DESC);

ALTER TABLE public.crm_posvenda_anexos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "posvenda_anexos_select" ON public.crm_posvenda_anexos;
CREATE POLICY "posvenda_anexos_select" ON public.crm_posvenda_anexos FOR SELECT TO authenticated
  USING (public.crm_tab_allowed('posvenda'));
DROP POLICY IF EXISTS "posvenda_anexos_insert" ON public.crm_posvenda_anexos;
CREATE POLICY "posvenda_anexos_insert" ON public.crm_posvenda_anexos FOR INSERT TO authenticated
  WITH CHECK (public.crm_tab_allowed('posvenda') AND user_id = auth.uid());
DROP POLICY IF EXISTS "posvenda_anexos_delete" ON public.crm_posvenda_anexos;
CREATE POLICY "posvenda_anexos_delete" ON public.crm_posvenda_anexos FOR DELETE TO authenticated
  USING (public.crm_tab_allowed('posvenda') AND (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin')));
DROP POLICY IF EXISTS "Only active staff" ON public.crm_posvenda_anexos;
CREATE POLICY "Only active staff" ON public.crm_posvenda_anexos AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, INSERT, DELETE ON public.crm_posvenda_anexos TO authenticated;
GRANT ALL ON public.crm_posvenda_anexos TO service_role;
