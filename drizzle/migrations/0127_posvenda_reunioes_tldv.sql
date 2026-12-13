-- Pós-venda › Reuniões (tl;dv, plano free): o tl;dv salva cada reunião como documento numa pasta do
-- Google Drive; a rotina lê a pasta, liga a reunião ao cliente da carteira (e-mail, domínio ou nome)
-- e a IA tira resumo e pendências. Sem cliente reconhecido: status 'a_vincular' (escolha manual).

CREATE TABLE IF NOT EXISTS public.crm_posvenda_reunioes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  drive_file_id text NOT NULL UNIQUE,
  drive_url text,
  titulo text NOT NULL,
  realizada_em timestamptz,
  participantes text[] NOT NULL DEFAULT '{}',
  resumo text,
  transcricao text,
  pendencias jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{texto, responsavel, prazo, feita}]
  carteira_id uuid REFERENCES public.crm_posvenda_carteira(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'a_vincular' CHECK (status IN ('vinculada', 'a_vincular', 'ignorada')),
  vinculo text CHECK (vinculo IS NULL OR vinculo IN ('email', 'dominio', 'nome', 'manual')),
  vinculo_detalhe text,
  contato_id uuid REFERENCES public.crm_posvenda_contatos(id) ON DELETE SET NULL,
  vinculada_por uuid,
  vinculada_em timestamptz,
  analise_erro text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_posvenda_reunioes_cliente_idx ON public.crm_posvenda_reunioes (carteira_id, realizada_em DESC);
CREATE INDEX IF NOT EXISTS crm_posvenda_reunioes_status_idx ON public.crm_posvenda_reunioes (status, realizada_em DESC);

ALTER TABLE public.crm_posvenda_reunioes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "posvenda_reunioes_select" ON public.crm_posvenda_reunioes;
CREATE POLICY "posvenda_reunioes_select" ON public.crm_posvenda_reunioes FOR SELECT TO authenticated
  USING (public.crm_tab_allowed('posvenda'));
DROP POLICY IF EXISTS "posvenda_reunioes_update" ON public.crm_posvenda_reunioes;
CREATE POLICY "posvenda_reunioes_update" ON public.crm_posvenda_reunioes FOR UPDATE TO authenticated
  USING (public.crm_tab_allowed('posvenda')) WITH CHECK (public.crm_tab_allowed('posvenda'));
DROP POLICY IF EXISTS "Only active staff" ON public.crm_posvenda_reunioes;
CREATE POLICY "Only active staff" ON public.crm_posvenda_reunioes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, UPDATE ON public.crm_posvenda_reunioes TO authenticated;
GRANT ALL ON public.crm_posvenda_reunioes TO service_role;

-- Configuração (linha única): pasta do Drive e estado da última leitura.
CREATE TABLE IF NOT EXISTS public.crm_posvenda_reunioes_config (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  drive_pasta_id text,
  ativo boolean NOT NULL DEFAULT false,
  ultima_leitura_em timestamptz,
  ultimo_resultado jsonb,
  ultimo_erro text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.crm_posvenda_reunioes_config (id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE public.crm_posvenda_reunioes_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "posvenda_reunioes_config_select" ON public.crm_posvenda_reunioes_config;
CREATE POLICY "posvenda_reunioes_config_select" ON public.crm_posvenda_reunioes_config FOR SELECT TO authenticated
  USING (public.crm_tab_allowed('posvenda'));
DROP POLICY IF EXISTS "Only active staff" ON public.crm_posvenda_reunioes_config;
CREATE POLICY "Only active staff" ON public.crm_posvenda_reunioes_config AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT ON public.crm_posvenda_reunioes_config TO authenticated;
GRANT ALL ON public.crm_posvenda_reunioes_config TO service_role;

-- Rotina: uma vez por dia de manhã (07:10 em São Paulo = 10:10 UTC), só com a leitura ligada.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
  PERFORM cron.unschedule('posvenda-reunioes-tldv') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'posvenda-reunioes-tldv');
  PERFORM cron.schedule('posvenda-reunioes-tldv', '10 10 * * *',
    $cmd$SELECT net.http_post(url := 'https://gestao.onlinerastreamento.com.br/api/public/hooks/posvenda-reunioes', headers := jsonb_build_object('Content-Type', 'application/json', 'x-app-cron-token', (SELECT token FROM public.app_cron_token WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 300000) WHERE EXISTS (SELECT 1 FROM public.crm_posvenda_reunioes_config WHERE id = 1 AND ativo)$cmd$);
END $$;
