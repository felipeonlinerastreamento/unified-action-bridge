-- Catálogo: lê a pasta Catalogo do Google Drive sozinho, de hora em hora (antes só pelo botão "Atualizar do Drive").
-- Pastas novas viram catálogos e aparecem no app do técnico. Sem a conta de serviço Google, a rotina não faz nada.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
  PERFORM cron.unschedule('catalogo-drive') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'catalogo-drive');
  PERFORM cron.schedule('catalogo-drive', '17 * * * *',
    $cmd$SELECT net.http_post(url := 'https://gestao.onlinerastreamento.com.br/api/public/hooks/catalogo-drive', headers := jsonb_build_object('Content-Type', 'application/json', 'x-app-cron-token', (SELECT token FROM public.app_cron_token WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 120000)$cmd$);
END $$;
