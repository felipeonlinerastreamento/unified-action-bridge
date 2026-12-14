-- 0147 — CRM › Oportunidades: lembrete junto com a nota.
-- Ao escrever uma nota na oportunidade, o usuário pode marcar data/hora para ser lembrado.
-- Na hora, o sistema cria a notificação no sino (com pop-up) para o destinatário
-- (por padrão o responsável da oportunidade) e o Claude lê os lembretes pelo conector
-- (ferramenta `crm_lembretes`).

CREATE TABLE IF NOT EXISTS public.crm_oportunidade_lembretes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES public.crm_opportunities(id) ON DELETE CASCADE,
  nota text NOT NULL CHECK (length(nota) BETWEEN 1 AND 2000),
  lembrar_em timestamptz NOT NULL,
  -- Quem recebe o aviso (auth user id).
  user_id uuid NOT NULL,
  notificado_em timestamptz,
  concluido_em timestamptz,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_oport_lembretes_pendentes_idx
  ON public.crm_oportunidade_lembretes (lembrar_em) WHERE notificado_em IS NULL AND concluido_em IS NULL;
CREATE INDEX IF NOT EXISTS crm_oport_lembretes_opp_idx ON public.crm_oportunidade_lembretes (opportunity_id, lembrar_em);
CREATE INDEX IF NOT EXISTS crm_oport_lembretes_user_idx ON public.crm_oportunidade_lembretes (user_id, lembrar_em);

ALTER TABLE public.crm_oportunidade_lembretes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "oport_lembretes_all" ON public.crm_oportunidade_lembretes;
CREATE POLICY "oport_lembretes_all" ON public.crm_oportunidade_lembretes FOR ALL TO authenticated
  USING (public.crm_tab_allowed('pipeline')) WITH CHECK (public.crm_tab_allowed('pipeline'));
DROP POLICY IF EXISTS "Only active staff" ON public.crm_oportunidade_lembretes;
CREATE POLICY "Only active staff" ON public.crm_oportunidade_lembretes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_oportunidade_lembretes TO authenticated;
GRANT ALL ON public.crm_oportunidade_lembretes TO service_role;

-- Dispara os lembretes vencidos: uma notificação no sino (com pop-up) para o destinatário.
CREATE OR REPLACE FUNCTION public.crm_disparar_lembretes_oportunidades()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l record; o record; total int := 0;
BEGIN
  FOR l IN
    SELECT * FROM public.crm_oportunidade_lembretes
     WHERE notificado_em IS NULL AND concluido_em IS NULL AND lembrar_em <= now()
     ORDER BY lembrar_em LIMIT 500 FOR UPDATE SKIP LOCKED
  LOOP
    SELECT id, title, company_name INTO o FROM public.crm_opportunities WHERE id = l.opportunity_id;
    IF o.id IS NOT NULL AND EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = l.user_id AND coalesce(pr.is_active, true)) THEN
      INSERT INTO public.notifications (user_id, type, title, message, metadata, show_as_popup)
      VALUES (
        l.user_id, 'crm_oportunidade_lembrete',
        'Lembrete: ' || coalesce(o.title, 'oportunidade'),
        coalesce(o.company_name || E'\n', '') || l.nota,
        jsonb_build_object('opportunity_id', o.id, 'lembrete_id', l.id, 'link', '/crm?tab=pipeline&opp=' || o.id),
        true
      );
      total := total + 1;
    END IF;
    UPDATE public.crm_oportunidade_lembretes SET notificado_em = now() WHERE id = l.id;
  END LOOP;
  RETURN total;
END $$;
REVOKE ALL ON FUNCTION public.crm_disparar_lembretes_oportunidades() FROM PUBLIC, anon, authenticated;

-- Verifica a cada minuto (lembrete com hora marcada).
DO $$
BEGIN
  PERFORM cron.unschedule('crm-oportunidades-lembretes') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'crm-oportunidades-lembretes');
  PERFORM cron.schedule('crm-oportunidades-lembretes', '* * * * *', 'SELECT public.crm_disparar_lembretes_oportunidades()');
END $$;
