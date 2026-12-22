-- Chips Kore (API GSIM da Saitro, https://kore.saitro.com/api). A API só responde para IPs liberados pela
-- Saitro: o Gestão sai pelo IP fixo 209.71.67.84 (egress do app no Fly, reservado em 21/12/2026).
-- A rotina de hora em hora `chips-kore` lê todos os SIM Cards (10 por página) e grava em estoque_chips os
-- campos kore_* (o chip que ainda não existe no Estoque entra com fornecedor Kore). Alertas de chip instalado
-- sem conexão vão uma vez por chip e situação (kore_alertas) para os setores de kore_config (vazio =
-- admin/gestor). Bloqueio/desbloqueio pela API ficam registrados em kore_acoes.
ALTER TABLE public.estoque_chips
  ADD COLUMN IF NOT EXISTS kore_msisdn text,                -- MSISDN com 55 (chave da API)
  ADD COLUMN IF NOT EXISTS kore_id_simcard bigint,
  ADD COLUMN IF NOT EXISTS kore_status text,                -- bloqueado | desbloqueado
  ADD COLUMN IF NOT EXISTS kore_motivo_bloqueio text,
  ADD COLUMN IF NOT EXISTS kore_conexao text,               -- online | offline | nunca_conectou
  ADD COLUMN IF NOT EXISTS kore_ultimo_acesso timestamptz,
  ADD COLUMN IF NOT EXISTS kore_ativacao timestamptz,
  ADD COLUMN IF NOT EXISTS kore_rede text,
  ADD COLUMN IF NOT EXISTS kore_operadora text,
  ADD COLUMN IF NOT EXISTS kore_ultima_apn text,
  ADD COLUMN IF NOT EXISTS kore_tecnologia text,
  ADD COLUMN IF NOT EXISTS kore_consumo_mb numeric(14,3),
  ADD COLUMN IF NOT EXISTS kore_bloqueio_funcional boolean,
  ADD COLUMN IF NOT EXISTS kore_bloqueio_administrativo boolean,
  ADD COLUMN IF NOT EXISTS kore_suspenso boolean,
  ADD COLUMN IF NOT EXISTS kore_synced_at timestamptz;
CREATE INDEX IF NOT EXISTS estoque_chips_kore_msisdn_idx ON public.estoque_chips (kore_msisdn) WHERE kore_msisdn IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.kore_config (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  alertas_ativos boolean NOT NULL DEFAULT true,
  horas_sem_conexao integer NOT NULL DEFAULT 24 CHECK (horas_sem_conexao BETWEEN 1 AND 720),
  avisar_setores uuid[] NOT NULL DEFAULT '{}',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.kore_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.kore_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "kore_config_ler" ON public.kore_config;
CREATE POLICY "kore_config_ler" ON public.kore_config FOR SELECT TO authenticated USING (public.is_active_staff());
DROP POLICY IF EXISTS "Only active staff" ON public.kore_config;
CREATE POLICY "Only active staff" ON public.kore_config AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT ON public.kore_config TO authenticated;
GRANT ALL ON public.kore_config TO service_role;

CREATE TABLE IF NOT EXISTS public.kore_alertas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iccid text NOT NULL,
  tipo text NOT NULL,             -- sem_conexao | nunca_conectou | bloqueado
  chave text NOT NULL,
  mensagem text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (iccid, chave)
);
ALTER TABLE public.kore_alertas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "kore_alertas_ler" ON public.kore_alertas;
CREATE POLICY "kore_alertas_ler" ON public.kore_alertas FOR SELECT TO authenticated USING (public.is_active_staff());
DROP POLICY IF EXISTS "Only active staff" ON public.kore_alertas;
CREATE POLICY "Only active staff" ON public.kore_alertas AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT ON public.kore_alertas TO authenticated;
GRANT ALL ON public.kore_alertas TO service_role;

CREATE TABLE IF NOT EXISTS public.kore_acoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iccid text NOT NULL,
  msisdn text,
  acao text NOT NULL,             -- bloquear | desbloquear
  motivo text,
  ok boolean NOT NULL,
  solicitacao text,               -- número da solicitação na Saitro, quando vier
  detalhe text,
  user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kore_acoes_iccid_idx ON public.kore_acoes (iccid, created_at DESC);
ALTER TABLE public.kore_acoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "kore_acoes_ler" ON public.kore_acoes;
CREATE POLICY "kore_acoes_ler" ON public.kore_acoes FOR SELECT TO authenticated USING (public.is_active_staff());
DROP POLICY IF EXISTS "Only active staff" ON public.kore_acoes;
CREATE POLICY "Only active staff" ON public.kore_acoes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT ON public.kore_acoes TO authenticated;
GRANT ALL ON public.kore_acoes TO service_role;

-- Rotina de hora em hora (não faz nada enquanto usuário/senha da Kore não forem salvos).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
  PERFORM cron.unschedule('chips-kore') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'chips-kore');
  PERFORM cron.schedule('chips-kore', '41 * * * *',
    $cmd$SELECT net.http_post(url := 'https://gestao.onlinerastreamento.com.br/api/public/hooks/chips-kore', headers := jsonb_build_object('Content-Type', 'application/json', 'x-app-cron-token', (SELECT token FROM public.app_cron_token WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 300000)$cmd$);
END $$;
