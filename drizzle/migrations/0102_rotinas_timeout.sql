-- Rotinas pg_cron que chamam o servidor sem timeout_milliseconds usam o padrão do pg_net (5 s);
-- leitura do e-mail, saúde do sistema e varreduras podem passar disso. Põe 60 s em todas.
DO $$
DECLARE j record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
  FOR j IN SELECT jobid, command FROM cron.job
            WHERE command LIKE '%net.http_post(%' AND command NOT LIKE '%timeout_milliseconds%' LOOP
    PERFORM cron.alter_job(j.jobid, command := regexp_replace(j.command, 'body := ''\{\}''::jsonb\)', 'body := ''{}''::jsonb, timeout_milliseconds := 60000)'));
  END LOOP;
END $$;
