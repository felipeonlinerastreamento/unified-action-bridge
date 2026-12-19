-- Custos do sistema (Relatórios › Custos do sistema) e limite mensal de IA.
-- - ai_usage_logs passa a receber TODA chamada de IA do servidor (antes só o assistente/IA supervisor
--   gravava): provider e audio_minutos novos; o custo do relatório é recalculado pelos tokens e pela
--   tabela de preços (src/lib/custos-sistema.ts + custos_config.precos_ia), não pelo estimated_cost_usd.
-- - custos_config (linha única): limite mensal de IA em dólar, % do aviso, ação no limite (avisar ou
--   pausar), cotação do dólar, preços por modelo, preço da transcrição e os avisos já enviados no mês.
-- - custos_sistema_itens: as integrações pagas, cada uma medida (IA, transcrição), lida do Financeiro
--   (busca pelo nome do fornecedor) ou informada à mão.
-- Acesso: só quem tem acesso ao Financeiro (can_access_finance()), como o resto dos valores da empresa.

ALTER TABLE public.ai_usage_logs
  ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS audio_minutos numeric(10,3) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.custos_config (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ia_limite_mensal_usd numeric(12,2) CHECK (ia_limite_mensal_usd IS NULL OR ia_limite_mensal_usd > 0),
  ia_aviso_pct integer NOT NULL DEFAULT 80 CHECK (ia_aviso_pct BETWEEN 10 AND 100),
  ia_acao_no_limite text NOT NULL DEFAULT 'avisar' CHECK (ia_acao_no_limite IN ('avisar', 'pausar')),
  cotacao_dolar numeric(8,4) NOT NULL DEFAULT 5.50 CHECK (cotacao_dolar > 0),
  precos_ia jsonb NOT NULL DEFAULT '{}'::jsonb,          -- {"modelo": {"entrada": USD/milhão, "saida": USD/milhão}}
  transcricao_usd_hora numeric(10,4),                    -- preço do serviço de transcrição por hora de áudio
  ia_avisos jsonb NOT NULL DEFAULT '{}'::jsonb,          -- {"2026-12": {"aviso": ts, "limite": ts}}
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.custos_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.custos_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "custos_config_financeiro" ON public.custos_config;
CREATE POLICY "custos_config_financeiro" ON public.custos_config FOR ALL TO authenticated
  USING (public.can_access_finance()) WITH CHECK (public.can_access_finance());
DROP POLICY IF EXISTS "Only active staff" ON public.custos_config;
CREATE POLICY "Only active staff" ON public.custos_config AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, UPDATE ON public.custos_config TO authenticated;
GRANT ALL ON public.custos_config TO service_role;

CREATE TABLE IF NOT EXISTS public.custos_sistema_itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  categoria text NOT NULL DEFAULT 'Outros',
  origem text NOT NULL DEFAULT 'manual' CHECK (origem IN ('ia', 'transcricao', 'financeiro', 'manual')),
  valor_mensal numeric(12,2),                            -- informado à mão (ou quando o Financeiro não tem o mês)
  moeda text NOT NULL DEFAULT 'BRL' CHECK (moeda IN ('BRL', 'USD')),
  busca_financeiro text,                                 -- termos do fornecedor no Financeiro, separados por ;
  observacao text,
  ativo boolean NOT NULL DEFAULT true,
  ordem integer NOT NULL DEFAULT 100,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.custos_sistema_itens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "custos_itens_financeiro" ON public.custos_sistema_itens;
CREATE POLICY "custos_itens_financeiro" ON public.custos_sistema_itens FOR ALL TO authenticated
  USING (public.can_access_finance()) WITH CHECK (public.can_access_finance());
DROP POLICY IF EXISTS "Only active staff" ON public.custos_sistema_itens;
CREATE POLICY "Only active staff" ON public.custos_sistema_itens AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.custos_sistema_itens TO authenticated;
GRANT ALL ON public.custos_sistema_itens TO service_role;

-- Ponto de partida: o que o código usa e os fornecedores de sistema já lançados no Financeiro.
-- Sem valor = "a informar" na tela. Tudo pode ser editado, desligado ou apagado.
INSERT INTO public.custos_sistema_itens (nome, categoria, origem, busca_financeiro, moeda, ordem, observacao)
SELECT v.nome, v.categoria, v.origem, v.busca, v.moeda, v.ordem, v.obs
FROM (VALUES
  ('IA (Claude, Anthropic)', 'IA', 'ia', NULL, 'USD', 10, 'Medido pelos tokens de cada chamada'),
  ('Transcrição de áudio', 'IA', 'transcricao', NULL, 'USD', 20, 'Minutos estimados pelo tamanho do áudio'),
  ('Servidor (Fly.io)', 'Infraestrutura', 'manual', 'fly.io;flyio', 'USD', 30, NULL),
  ('Banco de dados (Supabase)', 'Infraestrutura', 'manual', 'supabase', 'USD', 40, NULL),
  ('WhatsApp (Z-API)', 'Mensagens', 'manual', 'z-api;zapi', 'BRL', 50, NULL),
  ('SMS (SMS Market)', 'Mensagens', 'financeiro', 'smsmarket', 'BRL', 60, NULL),
  ('Chips 1NCE', 'Chips', 'financeiro', '1nce', 'BRL', 70, NULL),
  ('GSystem', 'Sistemas', 'financeiro', 'g-system', 'BRL', 80, NULL),
  ('G-Chat', 'Sistemas', 'financeiro', 'g-chat', 'BRL', 90, NULL),
  ('Field Control', 'Sistemas', 'financeiro', 'field control', 'BRL', 100, NULL),
  ('Bom Controle', 'Sistemas', 'financeiro', 'bom controle', 'BRL', 110, NULL),
  ('Autentique (assinaturas)', 'Sistemas', 'manual', 'autentique', 'BRL', 120, NULL),
  ('Systemsat', 'Plataformas de rastreamento', 'financeiro', 'systemsat', 'BRL', 130, NULL),
  ('YUV', 'Plataformas de rastreamento', 'financeiro', 'yuv tecnologia', 'BRL', 140, NULL)
) AS v(nome, categoria, origem, busca, moeda, ordem, obs)
WHERE NOT EXISTS (SELECT 1 FROM public.custos_sistema_itens);

-- Uso de IA agregado por mês (Brasília), recurso e modelo. Só o servidor chama (service_role).
CREATE OR REPLACE FUNCTION public.custos_ia_uso(p_desde timestamptz)
RETURNS TABLE (mes text, feature text, model text, provider text, chamadas bigint, entrada bigint, saida bigint, minutos numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT to_char(created_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') AS mes,
         coalesce(nullif(feature, ''), 'outros') AS feature,
         coalesce(model, '') AS model,
         coalesce(provider, '') AS provider,
         count(*) AS chamadas,
         coalesce(sum(input_tokens), 0)::bigint AS entrada,
         coalesce(sum(output_tokens), 0)::bigint AS saida,
         coalesce(sum(audio_minutos), 0) AS minutos
  FROM public.ai_usage_logs
  WHERE created_at >= p_desde
  GROUP BY 1, 2, 3, 4
$$;
REVOKE ALL ON FUNCTION public.custos_ia_uso(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.custos_ia_uso(timestamptz) TO service_role;

-- Correção do histórico: o assistente gravava o Haiku 5.5 com o preço do Haiku 4.5 (US$ 1 / 5 por milhão),
-- dez vezes acima da tabela (US$ 0,10 / 0,50). O relatório recalcula pelos tokens; aqui só deixa a
-- coluna antiga coerente para a tela Configurações › Assistente IA › Créditos.
UPDATE public.ai_usage_logs
SET estimated_cost_usd = input_tokens * 0.10 / 1000000.0 + output_tokens * 0.50 / 1000000.0
WHERE model = 'claude-haiku-5-5';
