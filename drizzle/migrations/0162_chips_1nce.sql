-- Chips 1NCE (API de gerenciamento da 1NCE, https://api.1nce.com/management-api).
-- A rotina de hora em hora `chips-1nce` lê todos os SIMs da conta e grava em estoque_chips os campos
-- nce_* (o chip que ainda não existe no Estoque entra com fornecedor 1NCE). A franquia de dados e a
-- validade vêm de uma chamada por chip, feita aos poucos (os mais antigos primeiro).
-- Os alertas de franquia/validade vão uma vez por chip e situação (nce_alertas) para os setores
-- escolhidos em nce_config (vazio = admin/gestor). Ações na 1NCE (reset, ativar, desativar, recarga)
-- ficam registradas em nce_acoes.
ALTER TABLE public.estoque_chips
  ADD COLUMN IF NOT EXISTS nce_iccid text,                 -- ICCID como a 1NCE usa na API (19 dígitos)
  ADD COLUMN IF NOT EXISTS nce_status text,                -- Enabled | Disabled
  ADD COLUMN IF NOT EXISTS nce_ip text,
  ADD COLUMN IF NOT EXISTS nce_imei text,
  ADD COLUMN IF NOT EXISTS nce_imei_lock boolean,
  ADD COLUMN IF NOT EXISTS nce_label text,
  ADD COLUMN IF NOT EXISTS nce_msisdn text,
  ADD COLUMN IF NOT EXISTS nce_ativacao timestamptz,
  ADD COLUMN IF NOT EXISTS nce_quota_nivel smallint,       -- 0 mais de 20% | 1 menos de 20% | 2 esgotada
  ADD COLUMN IF NOT EXISTS nce_dados_restante_mb numeric(14,3),
  ADD COLUMN IF NOT EXISTS nce_dados_total_mb numeric(14,3),
  ADD COLUMN IF NOT EXISTS nce_validade timestamptz,
  ADD COLUMN IF NOT EXISTS nce_cota_em timestamptz,
  ADD COLUMN IF NOT EXISTS nce_synced_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS estoque_chips_nce_iccid_idx ON public.estoque_chips (nce_iccid) WHERE nce_iccid IS NOT NULL;

-- Configuração dos alertas (linha única).
CREATE TABLE IF NOT EXISTS public.nce_config (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  alertas_ativos boolean NOT NULL DEFAULT true,
  dias_validade integer NOT NULL DEFAULT 30 CHECK (dias_validade BETWEEN 1 AND 365),
  avisar_setores uuid[] NOT NULL DEFAULT '{}',
  forma_pagamento text NOT NULL DEFAULT 'monthlyinvoice' CHECK (forma_pagamento IN ('banktransfer','creditcard','monthlyinvoice','boleto')),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.nce_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.nce_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nce_config_ler" ON public.nce_config;
CREATE POLICY "nce_config_ler" ON public.nce_config FOR SELECT TO authenticated USING (public.is_active_staff());
DROP POLICY IF EXISTS "Only active staff" ON public.nce_config;
CREATE POLICY "Only active staff" ON public.nce_config AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT ON public.nce_config TO authenticated;
GRANT ALL ON public.nce_config TO service_role;

-- Alertas já enviados: um por chip e situação (a chave muda depois de recarga ou renovação).
CREATE TABLE IF NOT EXISTS public.nce_alertas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iccid text NOT NULL,
  tipo text NOT NULL,             -- dados_baixo | dados_esgotado | validade
  chave text NOT NULL,
  mensagem text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (iccid, chave)
);
ALTER TABLE public.nce_alertas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nce_alertas_ler" ON public.nce_alertas;
CREATE POLICY "nce_alertas_ler" ON public.nce_alertas FOR SELECT TO authenticated USING (public.is_active_staff());
DROP POLICY IF EXISTS "Only active staff" ON public.nce_alertas;
CREATE POLICY "Only active staff" ON public.nce_alertas AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT ON public.nce_alertas TO authenticated;
GRANT ALL ON public.nce_alertas TO service_role;

-- Registro das ações feitas na 1NCE pelo Gestão (só o servidor grava).
CREATE TABLE IF NOT EXISTS public.nce_acoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iccid text NOT NULL,
  acao text NOT NULL,             -- reset | ativar | desativar | recarga
  motivo text,
  ok boolean NOT NULL,
  detalhe text,
  user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nce_acoes_iccid_idx ON public.nce_acoes (iccid, created_at DESC);
ALTER TABLE public.nce_acoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nce_acoes_ler" ON public.nce_acoes;
CREATE POLICY "nce_acoes_ler" ON public.nce_acoes FOR SELECT TO authenticated USING (public.is_active_staff());
DROP POLICY IF EXISTS "Only active staff" ON public.nce_acoes;
CREATE POLICY "Only active staff" ON public.nce_acoes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT ON public.nce_acoes TO authenticated;
GRANT ALL ON public.nce_acoes TO service_role;

-- Rotina de hora em hora (a própria rotina não faz nada enquanto as credenciais da 1NCE não forem salvas).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
  PERFORM cron.unschedule('chips-1nce') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'chips-1nce');
  PERFORM cron.schedule('chips-1nce', '23 * * * *',
    $cmd$SELECT net.http_post(url := 'https://gestao.onlinerastreamento.com.br/api/public/hooks/chips-1nce', headers := jsonb_build_object('Content-Type', 'application/json', 'x-app-cron-token', (SELECT token FROM public.app_cron_token WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 300000)$cmd$);
END $$;
