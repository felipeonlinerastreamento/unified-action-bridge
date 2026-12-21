-- Contratos › GSystem: traz os contratos anexados nos clientes do GSystem para o módulo Contratos.
-- - contratos.provedor ganha 'gsystem' (documento que já existia no GSystem, só o arquivo, sem texto congelado)
--   e contratos.status ganha 'nao_assinado' (documento importado sem sinal de assinatura; não recebe lembretes,
--   avisos de vencimento, reajuste nem conferência do Financeiro).
-- - contratos_gsystem_anexos: espelho dos anexos da área Clientes do GSystem (GET /anexos), com o tipo
--   (pelo nome) e a assinatura encontrada no arquivo (assinatura digital, página de plataforma, "assinado" no
--   nome, PDF escaneado); contrato_id liga ao contrato importado.
-- - contratos_gsystem_clientes: clientes do GSystem (nome, CPF/CNPJ, campo "Contrato" do cadastro).
-- Só o servidor (service role) grava as duas tabelas; quem tem Contratos (contratos_allowed()) lê.

ALTER TABLE public.contratos DROP CONSTRAINT IF EXISTS contratos_provedor_check;
ALTER TABLE public.contratos ADD CONSTRAINT contratos_provedor_check CHECK (provedor IN ('proprio', 'autentique', 'gsystem'));
ALTER TABLE public.contratos DROP CONSTRAINT IF EXISTS contratos_status_check;
ALTER TABLE public.contratos ADD CONSTRAINT contratos_status_check CHECK (status IN ('rascunho', 'enviado', 'assinado', 'cancelado', 'nao_assinado'));
CREATE UNIQUE INDEX IF NOT EXISTS contratos_gsystem_anexo_uidx ON public.contratos (provedor_documento_id) WHERE provedor = 'gsystem';

CREATE TABLE IF NOT EXISTS public.contratos_gsystem_clientes (
  cliente_key text PRIMARY KEY,
  nome text NOT NULL DEFAULT '',
  documento text NOT NULL DEFAULT '',             -- só dígitos
  contrato_cadastro text,                         -- campo "Contrato" do cadastro no GSystem (SIM/NÃO/…)
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.contratos_gsystem_anexos (
  codigo integer PRIMARY KEY,                     -- Codigo do anexo no GSystem
  cliente_key text NOT NULL,                      -- ItemKey (código do cliente)
  nome text NOT NULL DEFAULT '',
  extensao text NOT NULL DEFAULT '',
  data_anexo timestamptz,
  url text,
  observacao text,
  colaborador text,
  tipo text NOT NULL DEFAULT 'outro',             -- contrato | adesao | aditivo | termo | proposta | distrato | documento_empresa | outro
  assinatura text,                                -- null = ainda não lido; digital | plataforma | nome | escaneado | sem_assinatura | nao_se_aplica | erro
  evidencia text,
  lido_em timestamptz,
  contrato_id uuid REFERENCES public.contratos(id) ON DELETE SET NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contratos_gsystem_anexos_cliente_idx ON public.contratos_gsystem_anexos (cliente_key);
CREATE INDEX IF NOT EXISTS contratos_gsystem_anexos_pendente_idx ON public.contratos_gsystem_anexos (codigo) WHERE assinatura IS NULL;

ALTER TABLE public.contratos_gsystem_clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contratos_gsystem_anexos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "contratos_gsystem_clientes_select" ON public.contratos_gsystem_clientes;
CREATE POLICY "contratos_gsystem_clientes_select" ON public.contratos_gsystem_clientes FOR SELECT TO authenticated USING (public.contratos_allowed());
DROP POLICY IF EXISTS "Only active staff" ON public.contratos_gsystem_clientes;
CREATE POLICY "Only active staff" ON public.contratos_gsystem_clientes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
DROP POLICY IF EXISTS "contratos_gsystem_anexos_select" ON public.contratos_gsystem_anexos;
CREATE POLICY "contratos_gsystem_anexos_select" ON public.contratos_gsystem_anexos FOR SELECT TO authenticated USING (public.contratos_allowed());
DROP POLICY IF EXISTS "Only active staff" ON public.contratos_gsystem_anexos;
CREATE POLICY "Only active staff" ON public.contratos_gsystem_anexos AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT ON public.contratos_gsystem_clientes, public.contratos_gsystem_anexos TO authenticated;
GRANT ALL ON public.contratos_gsystem_clientes, public.contratos_gsystem_anexos TO service_role;
