-- A 0096 (responsáveis, termômetro e lembretes dos projetos) não chegou ao banco novo na virada:
-- o script marca tudo até a 0102 como aplicado. Reaplica (tudo idempotente) e recarrega o cache da API.
-- Projetos: vários responsáveis, termômetro (chance de dar certo) e lembretes recorrentes com notificação.
ALTER TABLE public.crm_projetos
  ADD COLUMN IF NOT EXISTS responsaveis uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS termometro text CHECK (termometro IN ('frio', 'morno', 'quente'));

-- Quem já era o responsável principal passa a constar também na lista.
UPDATE public.crm_projetos SET responsaveis = ARRAY[owner_id]
WHERE owner_id IS NOT NULL AND (responsaveis IS NULL OR cardinality(responsaveis) = 0);

-- Avisa quem foi incluído como responsável.
CREATE OR REPLACE FUNCTION public.crm_projetos_avisar_responsaveis()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE novos uuid[];
BEGIN
  novos := ARRAY(
    SELECT DISTINCT u FROM unnest(coalesce(NEW.responsaveis, '{}') || CASE WHEN NEW.owner_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[NEW.owner_id] END) u
    WHERE u IS NOT NULL AND u IS DISTINCT FROM auth.uid()
      AND (TG_OP = 'INSERT' OR NOT (u = ANY (coalesce(OLD.responsaveis, '{}') || CASE WHEN OLD.owner_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[OLD.owner_id] END)))
  );
  IF cardinality(novos) > 0 THEN
    INSERT INTO public.notifications (user_id, type, title, message, metadata, show_as_popup)
    SELECT u, 'crm_projeto', 'Você foi incluído em um projeto', NEW.title || coalesce(' · ' || NEW.company_name, ''),
      jsonb_build_object('projeto_id', NEW.id, 'link', '/crm?tab=posvenda'), true
    FROM unnest(novos) u;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_crm_projetos_avisar ON public.crm_projetos;
CREATE TRIGGER trg_crm_projetos_avisar AFTER INSERT OR UPDATE OF responsaveis, owner_id ON public.crm_projetos
  FOR EACH ROW EXECUTE FUNCTION public.crm_projetos_avisar_responsaveis();

-- Lembretes: única vez, diário, semanal (mesmo dia da semana) ou mensal (mesmo dia do mês).
CREATE TABLE IF NOT EXISTS public.crm_projeto_lembretes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  projeto_id uuid NOT NULL REFERENCES public.crm_projetos(id) ON DELETE CASCADE,
  titulo text NOT NULL CHECK (length(titulo) BETWEEN 1 AND 200),
  mensagem text,
  recorrencia text NOT NULL DEFAULT 'unica' CHECK (recorrencia IN ('unica', 'diaria', 'semanal', 'mensal')),
  proxima_em timestamptz NOT NULL,
  termina_em date,
  -- Vazio = todos os envolvidos (responsável principal e responsáveis) no momento do aviso.
  destinatarios uuid[] NOT NULL DEFAULT '{}',
  ativo boolean NOT NULL DEFAULT true,
  ultimo_envio timestamptz,
  envios int NOT NULL DEFAULT 0,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_projeto_lembretes_proxima_idx ON public.crm_projeto_lembretes (proxima_em) WHERE ativo;

ALTER TABLE public.crm_projeto_lembretes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "projeto_lembretes_all" ON public.crm_projeto_lembretes;
CREATE POLICY "projeto_lembretes_all" ON public.crm_projeto_lembretes FOR ALL TO authenticated
  USING (public.crm_tab_allowed('posvenda')) WITH CHECK (public.crm_tab_allowed('posvenda'));
DROP POLICY IF EXISTS "Only active staff" ON public.crm_projeto_lembretes;
CREATE POLICY "Only active staff" ON public.crm_projeto_lembretes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_projeto_lembretes TO authenticated;
GRANT ALL ON public.crm_projeto_lembretes TO service_role;

-- Próxima ocorrência depois de "agora" (pula as perdidas, sem mandar várias de uma vez).
CREATE OR REPLACE FUNCTION public.crm_lembrete_proxima(atual timestamptz, recorrencia text)
RETURNS timestamptz LANGUAGE plpgsql STABLE AS $$
DECLARE passo interval; n timestamptz := atual; i int := 0;
BEGIN
  passo := CASE recorrencia WHEN 'diaria' THEN interval '1 day' WHEN 'semanal' THEN interval '7 days' WHEN 'mensal' THEN interval '1 month' ELSE NULL END;
  IF passo IS NULL THEN RETURN NULL; END IF;
  LOOP
    i := i + 1;
    -- mensal a partir da data original (31 → 28/30 → volta a 31 quando existir)
    n := CASE WHEN recorrencia = 'mensal' THEN atual + (passo * i) ELSE n + passo END;
    EXIT WHEN n > now() OR i > 5000;
  END LOOP;
  RETURN n;
END $$;

-- Dispara os lembretes vencidos: notificação no sino (com pop-up) para os destinatários.
CREATE OR REPLACE FUNCTION public.crm_disparar_lembretes()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l record; p record; alvo uuid[]; total int := 0; prox timestamptz;
BEGIN
  FOR l IN SELECT * FROM public.crm_projeto_lembretes WHERE ativo AND proxima_em <= now() ORDER BY proxima_em LIMIT 500 FOR UPDATE SKIP LOCKED LOOP
    SELECT id, title, company_name, owner_id, responsaveis, status INTO p FROM public.crm_projetos WHERE id = l.projeto_id;
    IF p.id IS NULL OR p.status <> 'ativo' THEN
      UPDATE public.crm_projeto_lembretes SET ativo = false WHERE id = l.id;
      CONTINUE;
    END IF;
    alvo := CASE WHEN cardinality(l.destinatarios) > 0 THEN l.destinatarios
                 ELSE coalesce(p.responsaveis, '{}') || CASE WHEN p.owner_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[p.owner_id] END END;
    INSERT INTO public.notifications (user_id, type, title, message, metadata, show_as_popup)
    SELECT DISTINCT u, 'crm_projeto_lembrete', 'Lembrete: ' || l.titulo,
      p.title || coalesce(' · ' || p.company_name, '') || coalesce(E'\n' || l.mensagem, ''),
      jsonb_build_object('projeto_id', p.id, 'lembrete_id', l.id, 'link', '/crm?tab=posvenda'), true
    FROM unnest(alvo) u
    JOIN public.profiles pr ON pr.user_id = u AND coalesce(pr.is_active, true)
    WHERE u IS NOT NULL;
    total := total + 1;
    prox := public.crm_lembrete_proxima(l.proxima_em, l.recorrencia);
    UPDATE public.crm_projeto_lembretes SET
      ultimo_envio = now(), envios = envios + 1,
      proxima_em = coalesce(prox, proxima_em),
      ativo = prox IS NOT NULL AND (termina_em IS NULL OR (prox AT TIME ZONE 'America/Sao_Paulo')::date <= termina_em)
    WHERE id = l.id;
  END LOOP;
  RETURN total;
END $$;
REVOKE ALL ON FUNCTION public.crm_disparar_lembretes() FROM PUBLIC, anon, authenticated;

-- Verifica os lembretes a cada 5 minutos.
DO $$
BEGIN
  PERFORM cron.unschedule('crm-projetos-lembretes') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'crm-projetos-lembretes');
  PERFORM cron.schedule('crm-projetos-lembretes', '*/5 * * * *', 'SELECT public.crm_disparar_lembretes()');
END $$;

NOTIFY pgrst, 'reload schema';
