-- 0158 — Configurador: envio de comandos por SMS aos rastreadores pela SMSMarket (pedido do Felipe, 17/12/2026).
-- Menu Aplicações › Configurador, liberado por setor (slug "configurador") como os outros menus; admin e gestor sempre.
-- Envio unitário e em massa para equipamentos do estoque (espelho do GSystem com chip ligado), comandos prontos
-- por modelo ou texto livre, painel de status (entrega da operadora + resposta do equipamento) e reenvio.

CREATE OR REPLACE FUNCTION public.configurador_allowed()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN false
    WHEN public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor') THEN true
    WHEN EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.panel_only = true) THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.user_sector_assignments usa
      JOIN public.sectors s ON s.id = usa.sector_id
      JOIN public.sector_groups g ON g.id = s.group_id
      WHERE usa.user_id = auth.uid() AND 'configurador' = ANY (g.allowed_menus)
    )
  END
$$;
REVOKE ALL ON FUNCTION public.configurador_allowed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.configurador_allowed() TO authenticated, service_role;

-- Ajustes do envio. Usuário e senha da SMSMarket ficam em integracoes_segredos (SMSMARKET_USUARIO/SMSMARKET_SENHA,
-- só o servidor lê; variável de ambiente vence). Só o servidor lê esta tabela (sem política para authenticated).
CREATE TABLE IF NOT EXISTS public.cfg_sms_config (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  tipo_sms int NOT NULL DEFAULT 2,            -- 0 simples, 1 flash, 2 interativo (aceita resposta)
  webhook_token text NOT NULL DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.cfg_sms_config (id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE public.cfg_sms_config ENABLE ROW LEVEL SECURITY;

-- Comandos prontos. modelo nulo = vale para todos os modelos.
CREATE TABLE IF NOT EXISTS public.cfg_comandos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  modelo text,
  conteudo text NOT NULL,                      -- uma linha = um SMS; as linhas saem em sequência
  intervalo_segundos int NOT NULL DEFAULT 10 CHECK (intervalo_segundos BETWEEN 5 AND 600),
  ativo boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cfg_comandos_modelo_idx ON public.cfg_comandos (modelo);

-- Cada SMS enviado a um equipamento. Um comando de várias linhas vira uma sequência (sequencia_id) com um registro
-- por etapa: a etapa seguinte só sai `intervalo_segundos` depois que a anterior foi aceita pela SMSMarket
-- (agendado_para; nulo = esperando a anterior). Etapa que falha cancela as seguintes. Reenvio cria registros novos.
CREATE TABLE IF NOT EXISTS public.cfg_envios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lote_id uuid NOT NULL,
  sequencia_id uuid NOT NULL,
  etapa int NOT NULL DEFAULT 1,
  etapas int NOT NULL DEFAULT 1,
  intervalo_segundos int NOT NULL DEFAULT 10,
  agendado_para timestamptz,
  modo_teste boolean NOT NULL DEFAULT false,
  equipamento text NOT NULL,                   -- IMEI/ID do equipamento no GSystem
  serie text,
  modelo text,
  cliente text,
  numero text NOT NULL,                        -- número do chip, só dígitos, sem 55
  comando_id uuid REFERENCES public.cfg_comandos(id) ON DELETE SET NULL,
  comando_nome text,
  conteudo text NOT NULL,
  situacao text NOT NULL DEFAULT 'pendente'
    CHECK (situacao IN ('pendente', 'na_fila', 'enviado', 'entregue', 'respondido', 'falha')),
  status_codigo int,
  status_texto text,
  sms_id text,                                 -- id da mensagem na SMSMarket
  erro text,
  resposta text,
  resposta_em timestamptz,
  enviado_em timestamptz,
  entregue_em timestamptz,
  status_em timestamptz,
  reenvio_de uuid REFERENCES public.cfg_envios(id) ON DELETE SET NULL,
  created_by uuid,
  created_by_nome text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cfg_envios_created_idx ON public.cfg_envios (created_at DESC);
CREATE INDEX IF NOT EXISTS cfg_envios_equip_idx ON public.cfg_envios (equipamento, created_at DESC);
CREATE INDEX IF NOT EXISTS cfg_envios_numero_idx ON public.cfg_envios (numero, created_at DESC);
CREATE INDEX IF NOT EXISTS cfg_envios_lote_idx ON public.cfg_envios (lote_id);
CREATE INDEX IF NOT EXISTS cfg_envios_seq_idx ON public.cfg_envios (sequencia_id, etapa);
CREATE INDEX IF NOT EXISTS cfg_envios_fila_idx ON public.cfg_envios (agendado_para) WHERE situacao = 'pendente';
CREATE INDEX IF NOT EXISTS cfg_envios_abertos_idx ON public.cfg_envios (created_at) WHERE situacao IN ('na_fila', 'enviado');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cfg_comandos', 'cfg_envios'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_all', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.configurador_allowed()) WITH CHECK (public.configurador_allowed())', t || '_all', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Only active staff', t);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff())', 'Only active staff', t);
  END LOOP;
END $$;

-- Fila das etapas: o servidor manda cada etapa na hora certa; esta rotina (a cada minuto) só garante que nada
-- fique parado se o servidor reiniciar no meio de uma sequência.
-- Conferência do status a cada 5 minutos, para quando o aviso (webhook) da SMSMarket não chegar.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'configurador-sms-fila') THEN
    PERFORM cron.unschedule('configurador-sms-fila');
  END IF;
  PERFORM cron.schedule('configurador-sms-fila', '* * * * *',
    $cmd$SELECT net.http_post(url := 'https://gestao.onlinerastreamento.com.br/api/public/hooks/configurador-sms-fila', headers := jsonb_build_object('Content-Type', 'application/json', 'x-app-cron-token', (SELECT token FROM public.app_cron_token WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 55000) WHERE EXISTS (SELECT 1 FROM public.cfg_envios WHERE situacao = 'pendente' AND agendado_para <= now() - interval '20 seconds')$cmd$);
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'configurador-sms-status') THEN
    PERFORM cron.unschedule('configurador-sms-status');
  END IF;
  PERFORM cron.schedule('configurador-sms-status', '*/5 * * * *',
    $cmd$SELECT net.http_post(url := 'https://gestao.onlinerastreamento.com.br/api/public/hooks/configurador-sms-status', headers := jsonb_build_object('Content-Type', 'application/json', 'x-app-cron-token', (SELECT token FROM public.app_cron_token WHERE id = 1)), body := '{}'::jsonb, timeout_milliseconds := 120000) WHERE EXISTS (SELECT 1 FROM public.cfg_envios WHERE situacao IN ('na_fila', 'enviado') AND created_at > now() - interval '3 days')$cmd$);
END $$;
