-- 0137 — Data do serviço vinda do Seu Instalador: quando a solicitação vira OS (ou a OS é reagendada),
-- a rotina comenta no chamado e usa o mesmo dia como liberação no Laboratório (src/lib/si-datas.server.ts).
ALTER TABLE public.technical_service_terms
  ADD COLUMN IF NOT EXISTS si_os_id text,
  ADD COLUMN IF NOT EXISTS si_data_servico timestamptz,
  ADD COLUMN IF NOT EXISTS si_verificado_em timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
  PERFORM cron.unschedule('si-datas-servico') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'si-datas-servico');
  PERFORM cron.schedule('si-datas-servico', '4,19,34,49 * * * *',
    $cmd$SELECT net.http_post(url := 'https://gestao.onlinerastreamento.com.br/api/public/hooks/si-datas-servico', headers := jsonb_build_object('Content-Type', 'application/json', 'x-app-cron-token', (SELECT token FROM public.app_cron_token WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 60000)$cmd$);
END $$;
