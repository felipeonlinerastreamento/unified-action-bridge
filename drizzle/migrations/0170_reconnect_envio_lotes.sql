-- Reconnect › Envio em massa em lotes: cada cliente vira um item da fila com o horário de envio já
-- sorteado (intervalo de alguns segundos entre mensagens e de minutos entre lotes), para o número de
-- WhatsApp não parecer robô. O servidor manda cada item na hora; a rotina abaixo (a cada minuto, só
-- quando há item vencido) retoma a fila se o servidor reiniciar. O "Enviado" continua vindo de
-- rc_notification_logs, gravado quando cada item sai.
CREATE TABLE IF NOT EXISTS public.rc_envio_fila (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lote_id text NOT NULL,                 -- mesmo batch_id do histórico
  ordem integer NOT NULL,
  grupo integer NOT NULL DEFAULT 1,      -- número do lote (1, 2, 3...)
  client_id text NOT NULL,
  client_name text NOT NULL DEFAULT '',
  plates text[] NOT NULL DEFAULT '{}',
  channels text[] NOT NULL DEFAULT '{}',
  template_id uuid NOT NULL,
  user_id uuid,
  sent_by text NOT NULL DEFAULT '',
  situacao text NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'enviando', 'enviado', 'erro', 'cancelado')),
  agendado_para timestamptz NOT NULL,
  resultado text NOT NULL DEFAULT '',
  enviado_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rc_envio_fila_pendente_idx ON public.rc_envio_fila (agendado_para) WHERE situacao = 'pendente';
CREATE INDEX IF NOT EXISTS rc_envio_fila_lote_idx ON public.rc_envio_fila (lote_id, ordem);

ALTER TABLE public.rc_envio_fila ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rc_envio_fila_all ON public.rc_envio_fila;
CREATE POLICY rc_envio_fila_all ON public.rc_envio_fila FOR ALL TO authenticated
  USING (public.reconnect_allowed()) WITH CHECK (public.reconnect_allowed());
DROP POLICY IF EXISTS "Only active staff" ON public.rc_envio_fila;
CREATE POLICY "Only active staff" ON public.rc_envio_fila AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT ALL ON public.rc_envio_fila TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'reconnect-envio-fila') THEN
    PERFORM cron.unschedule('reconnect-envio-fila');
  END IF;
  PERFORM cron.schedule('reconnect-envio-fila', '* * * * *',
    $cmd$SELECT net.http_post(url := 'https://gestao.onlinerastreamento.com.br/api/public/hooks/reconnect-envio-fila', headers := jsonb_build_object('Content-Type', 'application/json', 'x-app-cron-token', (SELECT token FROM public.app_cron_token WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 55000) WHERE EXISTS (SELECT 1 FROM public.rc_envio_fila WHERE situacao = 'pendente' AND agendado_para <= now() - interval '30 seconds')$cmd$);
END $$;
