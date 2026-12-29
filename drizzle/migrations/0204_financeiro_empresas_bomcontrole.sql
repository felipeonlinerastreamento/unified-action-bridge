-- =====================================================================
-- 0204 — Financeiro: cada empresa com as suas contas e Bom Controle atualizado todo dia (29/12/2026).
-- A importação gravava tudo como Online Rastreamento. Agora: `principal` marca a empresa do Financeiro,
-- `apelidos` reconhece a empresa pelo nome da conta do Bom Controle, e `bomcontrole_dados` guarda o último
-- valor lido de lá, para atualizar sem sobrescrever o que foi editado aqui.
-- =====================================================================
ALTER TABLE public.fin_empresas ADD COLUMN IF NOT EXISTS principal boolean NOT NULL DEFAULT false;
ALTER TABLE public.fin_empresas ADD COLUMN IF NOT EXISTS apelidos text[] NOT NULL DEFAULT '{}';
UPDATE public.fin_empresas SET principal = true WHERE codigo = 'OR';
UPDATE public.fin_empresas SET apelidos = ARRAY['ontelemetria','online telemetria'] WHERE codigo = 'OT' AND apelidos = '{}';
INSERT INTO public.fin_empresas (codigo, nome, ativo, apelidos) VALUES
  ('SI', 'Seu Instalador', true, ARRAY['seu instalador']),
  ('IV', 'Intervisão', true, ARRAY['intervisao'])
ON CONFLICT (codigo) DO UPDATE SET apelidos = EXCLUDED.apelidos;

ALTER TABLE public.fin_lancamentos ADD COLUMN IF NOT EXISTS bomcontrole_dados jsonb;
ALTER TABLE public.fin_lancamentos ADD COLUMN IF NOT EXISTS bomcontrole_visto_em timestamptz;
ALTER TABLE public.fin_bomcontrole_importacoes ADD COLUMN IF NOT EXISTS removidos int NOT NULL DEFAULT 0;
ALTER TABLE public.fin_bomcontrole_importacoes ADD COLUMN IF NOT EXISTS aviso text;

ALTER TABLE public.fin_lancamentos DROP CONSTRAINT IF EXISTS fin_lancamentos_separado_check;
ALTER TABLE public.fin_lancamentos ADD CONSTRAINT fin_lancamentos_separado_check
  CHECK (separado_tipo IS NULL OR separado_tipo IN ('duplicado','nao_pertence','nao_cobranca','suspeito','fora_bc'));

-- O que já foi importado: empresa pela conta do Bom Controle (fica no fim da observação) e o retrato para comparar.
-- A conta bancária do nosso cadastro é só da empresa principal: nas outras ela tinha sido presumida pelo banco.
UPDATE public.fin_lancamentos l SET empresa_id = e.id, conta_bancaria_id = NULL
FROM public.fin_empresas e, public.fin_empresas p
WHERE p.principal AND NOT e.principal AND l.origem = 'bomcontrole' AND l.empresa_id = p.id AND l.bomcontrole_dados IS NULL
  AND EXISTS (SELECT 1 FROM unnest(e.apelidos) a WHERE translate(lower(substring(l.observacao from '.*Conta: ([^·]+)')), 'áàâãéêíóôõúç', 'aaaaeeiooouc') LIKE '%' || a || '%');
UPDATE public.fin_lancamentos SET bomcontrole_dados = jsonb_build_object('valor', valor, 'vencimento', vencimento, 'empresa_id', empresa_id)
WHERE origem = 'bomcontrole' AND bomcontrole_dados IS NULL;

-- Atualização diária (05:20 de Brasília); a importação em si segue no job de cada minuto.
DO $$ BEGIN PERFORM cron.unschedule('financeiro-bomcontrole-diario'); EXCEPTION WHEN OTHERS THEN NULL; END $$;
SELECT cron.schedule('financeiro-bomcontrole-diario', '20 8 * * *', $job$
  SELECT net.http_post(
    url := 'https://gestao.onlinerastreamento.com.br/api/public/hooks/financeiro-bomcontrole',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-fin-cron-token', (SELECT token FROM public.fin_cron_token WHERE id = 1)),
    body := '{"diaria":true}'::jsonb, timeout_milliseconds := 60000);
$job$);
