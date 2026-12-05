-- Desempenho: a política RESTRITIVA "Only active staff" chamava is_active_staff() uma vez POR LINHA
-- (duas consultas em profiles/user_roles para cada linha). Em service_tickets (11 mil linhas) isso
-- deixava a lista de atendimentos e o contador do menu com 4 a 5 segundos.
-- Com (SELECT public.is_active_staff()) o Postgres calcula uma vez por consulta (InitPlan).
-- Mesma regra de acesso; só muda o custo.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT DISTINCT tablename FROM pg_policies
     WHERE schemaname = 'public' AND policyname = 'Only active staff'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Only active staff" ON public.%I', t.tablename);
    EXECUTE format('CREATE POLICY "Only active staff" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT public.is_active_staff())) WITH CHECK ((SELECT public.is_active_staff()))', t.tablename);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Only active staff files" ON storage.objects;
CREATE POLICY "Only active staff files" ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
USING (bucket_id NOT IN ('ticket-attachments','chat-media','user-signatures','ai-knowledge','ai-attachments','database_export_26_10_26') OR (SELECT public.is_active_staff()))
WITH CHECK (bucket_id NOT IN ('ticket-attachments','chat-media','user-signatures','ai-knowledge','ai-attachments','database_export_26_10_26') OR (SELECT public.is_active_staff()));

-- Setor restrito (0098): mesma ideia para has_role/auth.uid() dentro da política.
DROP POLICY IF EXISTS "Setor restrito" ON public.service_tickets;
CREATE POLICY "Setor restrito" ON public.service_tickets AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    sector IS NULL
    OR assigned_to::text = (SELECT auth.uid())::text
    OR opened_by::text = (SELECT auth.uid())::text
    OR NOT (lower(sector) = ANY ((SELECT public.setores_ocultos_para_mim())::text[]))
  );

ANALYZE public.service_tickets;
