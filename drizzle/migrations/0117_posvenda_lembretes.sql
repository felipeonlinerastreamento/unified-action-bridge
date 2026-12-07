-- Pós-venda: lembretes por cliente da carteira.
--  tipo 'lembrete'    : lembrete livre para quem criou (e o responsável do cliente);
--  tipo 'vencimento'  : vencimento de um item oferecido (cadastro em CRM › Parâmetros);
--  tipo 'agendamento' : cliente passado para o setor Agendamento (avisa quem está nesse setor).
-- O aviso é uma notificação no sino (com pop-up) na data escolhida.
CREATE TABLE IF NOT EXISTS public.crm_posvenda_lembretes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  carteira_id uuid NOT NULL REFERENCES public.crm_posvenda_carteira(id) ON DELETE CASCADE,
  tipo text NOT NULL DEFAULT 'lembrete' CHECK (tipo IN ('lembrete', 'vencimento', 'agendamento')),
  titulo text NOT NULL CHECK (length(titulo) BETWEEN 1 AND 200),
  mensagem text,
  item_id uuid REFERENCES public.crm_categories(id) ON DELETE SET NULL,
  item_nome text,
  vence_em date,
  lembrar_em timestamptz NOT NULL,
  ativo boolean NOT NULL DEFAULT true,
  enviado_em timestamptz,
  concluido_em timestamptz,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_posvenda_lembretes_cliente_idx ON public.crm_posvenda_lembretes (carteira_id, lembrar_em DESC);
CREATE INDEX IF NOT EXISTS crm_posvenda_lembretes_fila_idx ON public.crm_posvenda_lembretes (lembrar_em) WHERE ativo AND enviado_em IS NULL;

ALTER TABLE public.crm_posvenda_lembretes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "posvenda_lembretes_all" ON public.crm_posvenda_lembretes;
CREATE POLICY "posvenda_lembretes_all" ON public.crm_posvenda_lembretes FOR ALL TO authenticated
  USING (public.crm_tab_allowed('posvenda')) WITH CHECK (public.crm_tab_allowed('posvenda'));
DROP POLICY IF EXISTS "Only active staff" ON public.crm_posvenda_lembretes;
CREATE POLICY "Only active staff" ON public.crm_posvenda_lembretes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_posvenda_lembretes TO authenticated;
GRANT ALL ON public.crm_posvenda_lembretes TO service_role;

-- Dispara os lembretes vencidos.
CREATE OR REPLACE FUNCTION public.crm_posvenda_disparar_lembretes()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l record; c record; alvo uuid[]; total int := 0; titulo text;
BEGIN
  FOR l IN SELECT * FROM public.crm_posvenda_lembretes
           WHERE ativo AND enviado_em IS NULL AND lembrar_em <= now()
           ORDER BY lembrar_em LIMIT 500 FOR UPDATE SKIP LOCKED LOOP
    SELECT id, nome, responsavel_id INTO c FROM public.crm_posvenda_carteira WHERE id = l.carteira_id;
    IF c.id IS NULL THEN
      UPDATE public.crm_posvenda_lembretes SET ativo = false WHERE id = l.id;
      CONTINUE;
    END IF;
    IF l.tipo = 'agendamento' THEN
      alvo := ARRAY(
        SELECT DISTINCT a.user_id FROM public.user_sector_assignments a
        JOIN public.sectors s ON s.id = a.sector_id
        WHERE lower(s.name) LIKE '%agend%'
      );
    ELSE
      alvo := ARRAY[]::uuid[];
    END IF;
    IF l.created_by IS NOT NULL THEN alvo := alvo || l.created_by; END IF;
    IF l.tipo <> 'agendamento' AND c.responsavel_id IS NOT NULL THEN alvo := alvo || c.responsavel_id; END IF;
    titulo := CASE l.tipo
      WHEN 'vencimento' THEN 'Vencimento: ' || coalesce(l.item_nome, l.titulo)
      WHEN 'agendamento' THEN 'Agendamento: ' || c.nome
      ELSE 'Lembrete: ' || l.titulo END;
    INSERT INTO public.notifications (user_id, type, title, message, metadata, show_as_popup)
    SELECT DISTINCT u, 'crm_posvenda_lembrete', titulo,
      c.nome || coalesce(' · ' || l.titulo, '')
        || coalesce(E'\nVence em ' || to_char(l.vence_em, 'DD/MM/YYYY'), '')
        || coalesce(E'\n' || l.mensagem, ''),
      jsonb_build_object('carteira_id', c.id, 'lembrete_id', l.id, 'link', '/crm?tab=posvenda'), true
    FROM unnest(alvo) u
    JOIN public.profiles pr ON pr.user_id = u AND coalesce(pr.is_active, true)
    WHERE u IS NOT NULL;
    UPDATE public.crm_posvenda_lembretes SET enviado_em = now() WHERE id = l.id;
    total := total + 1;
  END LOOP;
  RETURN total;
END $$;
REVOKE ALL ON FUNCTION public.crm_posvenda_disparar_lembretes() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  PERFORM cron.unschedule('crm-posvenda-lembretes') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'crm-posvenda-lembretes');
  PERFORM cron.schedule('crm-posvenda-lembretes', '*/5 * * * *', 'SELECT public.crm_posvenda_disparar_lembretes()');
END $$;
