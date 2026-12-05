-- Atendimentos de setores restritos (ex.: Gestão e Financeiro) só aparecem para quem é do setor,
-- para quem abriu ou é o responsável, e para admin/gestor. Vale para lista, busca por número e detalhe
-- (comentários, anexos e histórico seguem o atendimento).
ALTER TABLE public.sectors ADD COLUMN IF NOT EXISTS restringir_atendimentos boolean NOT NULL DEFAULT false;

UPDATE public.sectors SET restringir_atendimentos = true
WHERE lower(name) IN ('gestão', 'gestao', 'financeiro');

-- Nomes (em minúsculas) dos setores restritos que o usuário logado NÃO pode ver. Admin e gestor veem tudo.
CREATE OR REPLACE FUNCTION public.setores_ocultos_para_mim()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor') THEN '{}'::text[]
    ELSE coalesce(array_agg(lower(s.name)), '{}'::text[])
  END
  FROM public.sectors s
  WHERE s.restringir_atendimentos
    AND NOT EXISTS (
      SELECT 1 FROM public.user_sector_assignments a WHERE a.user_id = auth.uid() AND a.sector_id = s.id)
$$;
GRANT EXECUTE ON FUNCTION public.setores_ocultos_para_mim() TO authenticated;

DROP POLICY IF EXISTS "Setor restrito" ON public.service_tickets;
CREATE POLICY "Setor restrito" ON public.service_tickets AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    sector IS NULL
    OR assigned_to::text = auth.uid()::text
    OR opened_by::text = auth.uid()::text
    OR NOT (lower(sector) = ANY ((SELECT public.setores_ocultos_para_mim())::text[]))
  );

-- Tabelas filhas: só o que pertence a um atendimento visível (a subconsulta respeita a regra acima).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ticket_comments', 'ticket_attachments', 'ticket_activities'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t AND column_name = 'ticket_id') THEN
      EXECUTE format('DROP POLICY IF EXISTS "Setor restrito" ON public.%I', t);
      EXECUTE format(
        'CREATE POLICY "Setor restrito" ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
           USING (EXISTS (SELECT 1 FROM public.service_tickets st WHERE st.id = %I.ticket_id))', t, t);
    END IF;
  END LOOP;
END $$;
