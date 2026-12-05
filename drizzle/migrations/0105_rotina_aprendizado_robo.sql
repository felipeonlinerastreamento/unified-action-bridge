-- Rotina do aprendizado do robô: a cada 30 minutos lê as conversas finalizadas que ainda não analisou.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
  PERFORM cron.unschedule('robo-aprendizado-30min') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'robo-aprendizado-30min');
  PERFORM cron.schedule('robo-aprendizado-30min', '17,47 * * * *',
    $cmd$SELECT net.http_post(url := 'https://gestao.onlinerastreamento.com.br/api/public/hooks/robo-aprendizado', headers := jsonb_build_object('Content-Type', 'application/json', 'x-app-cron-token', (SELECT token FROM public.app_cron_token WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 60000)$cmd$);
END $$;
