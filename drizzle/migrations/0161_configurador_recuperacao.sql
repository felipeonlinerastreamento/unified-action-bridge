-- 0161 — "Tentar recuperar" placa sem comunicação (pedido do Felipe, 18/12/2026).
-- Manda por SMS o comando de reinício padrão do modelo do rastreador (Configurador › Comandos, marcado como
-- "Reinício padrão"), espera alguns minutos e diz se voltou. Sem retorno, a manutenção já nasce com a tentativa
-- marcada. O envio automático pelo Reconnect fica pronto, mas DESLIGADO até o Felipe ligar em Configurador › Ajustes.
-- O reset do chip entra depois, quando a API dos chips chegar.

ALTER TABLE public.cfg_comandos
  ADD COLUMN IF NOT EXISTS recuperacao boolean NOT NULL DEFAULT false;

ALTER TABLE public.cfg_sms_config
  ADD COLUMN IF NOT EXISTS recuperacao_auto boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS recuperacao_espera_min integer NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS recuperacao_max_dia integer NOT NULL DEFAULT 200;

DO $$ BEGIN
  ALTER TABLE public.cfg_sms_config ADD CONSTRAINT cfg_sms_config_recuperacao_chk
    CHECK (recuperacao_espera_min BETWEEN 5 AND 240 AND recuperacao_max_dia BETWEEN 0 AND 5000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.cfg_recuperacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  placa text NOT NULL,
  equipamento text,
  modelo text,
  cliente text,
  numero text,
  comando_id uuid REFERENCES public.cfg_comandos(id) ON DELETE SET NULL,
  comando_nome text,
  sequencia_id uuid,
  origem text NOT NULL DEFAULT 'botao' CHECK (origem IN ('botao', 'reconnect')),
  espera_min integer NOT NULL DEFAULT 15,
  modo_teste boolean NOT NULL DEFAULT false,
  voltou_em timestamptz,
  voltou_por text CHECK (voltou_por IS NULL OR voltou_por IN ('manual', 'reconnect')),
  voltou_by uuid,
  created_by uuid,
  created_by_nome text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cfg_recuperacoes_placa_idx ON public.cfg_recuperacoes (placa, created_at DESC);
CREATE INDEX IF NOT EXISTS cfg_recuperacoes_created_idx ON public.cfg_recuperacoes (created_at DESC);

-- Leitura para quem usa o Configurador ou o Reconnect; gravação só pelo servidor (service role).
ALTER TABLE public.cfg_recuperacoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cfg_recuperacoes_select ON public.cfg_recuperacoes;
CREATE POLICY cfg_recuperacoes_select ON public.cfg_recuperacoes FOR SELECT TO authenticated
  USING (public.configurador_allowed() OR public.reconnect_allowed());
DROP POLICY IF EXISTS "Only active staff" ON public.cfg_recuperacoes;
CREATE POLICY "Only active staff" ON public.cfg_recuperacoes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
