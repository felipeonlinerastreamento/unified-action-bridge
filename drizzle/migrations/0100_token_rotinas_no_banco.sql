-- Rotinas automáticas (pg_cron) que mandavam x-cron-secret lido do Vault pararam no banco novo
-- (o servidor recusava: o valor do Vault não confere com o CRON_SECRET do Fly, ou não é lido pelo cron).
-- Igual às rotinas do financeiro (fin_cron_token), o token passa a morar numa tabela que só o
-- servidor lê (service role) e é gerado aqui mesmo: ninguém precisa copiar segredo.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.app_cron_token (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  token text NOT NULL DEFAULT encode(extensions.gen_random_bytes(32), 'hex'),
  criado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.app_cron_token ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_cron_token FROM anon, authenticated;
INSERT INTO public.app_cron_token (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Troca, nas rotinas existentes, o cabeçalho do Vault pelo token da tabela.
DO $$
DECLARE j record; novo text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
  FOR j IN SELECT jobid, command FROM cron.job WHERE command LIKE '%x-cron-secret%' LOOP
    novo := replace(j.command, '''x-cron-secret''', '''x-app-cron-token''');
    novo := regexp_replace(novo,
      '\(SELECT decrypted_secret FROM vault\.decrypted_secrets WHERE name = ''cron_secret''\)',
      '(SELECT token FROM public.app_cron_token WHERE id = 1)', 'g');
    PERFORM cron.alter_job(j.jobid, command := novo);
  END LOOP;
END $$;
