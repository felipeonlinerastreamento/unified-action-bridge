-- =====================================================================
-- 0191 — Financeiro › Auditoria de fornecedores (28/12/2026).
-- Conferência da medição (item a item) contra os preços e o cadastro do GSystem. O que ainda não foi
-- informado (ciclo, vencimento, pro-rata, vigência...) aparece como pendência na tela, sem travar o resto.
--   fin_fornecedores.auditoria:   parâmetros da auditoria (jsonb; vazio = pendente)
--   fin_fornecedor_tarifas:       preços por serviço, com vigência
--   fin_fornecedor_medicoes:      uma conferência por fornecedor e competência
--   fin_fornecedor_medicao_itens: resultado de cada item cobrado (e dos ativos não cobrados)
--   fin_cadastro_historico:       histórico do cadastro (equipamentos e chips), com início e fim
-- Só leitura do GSystem. Acesso: can_access_finance(), como o resto dos fin_*.
-- =====================================================================

ALTER TABLE public.fin_fornecedores ADD COLUMN IF NOT EXISTS auditoria jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.fin_fornecedor_tarifas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fornecedor_id uuid NOT NULL REFERENCES public.fin_fornecedores(id) ON DELETE CASCADE,
  servico text NOT NULL CHECK (length(btrim(servico)) BETWEEN 1 AND 120),
  valor_min numeric(14,4) NOT NULL CHECK (valor_min >= 0),
  valor_max numeric(14,4) NOT NULL,
  vigencia_inicio date,                          -- vazio = ainda não informado (pendência)
  vigencia_fim date,
  observacao text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valor_max >= valor_min),
  CHECK (vigencia_fim IS NULL OR vigencia_inicio IS NULL OR vigencia_fim >= vigencia_inicio)
);
CREATE INDEX IF NOT EXISTS fin_fornecedor_tarifas_forn_idx ON public.fin_fornecedor_tarifas (fornecedor_id, servico);

CREATE TABLE IF NOT EXISTS public.fin_fornecedor_medicoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fornecedor_id uuid NOT NULL REFERENCES public.fin_fornecedores(id) ON DELETE CASCADE,
  competencia date NOT NULL,                     -- dia 1 do mês
  periodo_inicio date NOT NULL,
  periodo_fim date NOT NULL,
  valor_nota numeric(14,2),
  valor_itens numeric(14,2) NOT NULL DEFAULT 0,
  arquivo_nome text,
  base_cadastro text NOT NULL CHECK (base_cadastro IN ('historico','atual')),
  resumo jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (fornecedor_id, competencia),
  CHECK (periodo_fim >= periodo_inicio)
);

CREATE TABLE IF NOT EXISTS public.fin_fornecedor_medicao_itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  medicao_id uuid NOT NULL REFERENCES public.fin_fornecedor_medicoes(id) ON DELETE CASCADE,
  identificador text NOT NULL,
  servico text,
  valor numeric(14,2) NOT NULL DEFAULT 0,
  dias int,
  resultado text NOT NULL,
  motivo text,
  cadastro jsonb,
  tratativa text NOT NULL DEFAULT 'pendente' CHECK (tratativa IN ('pendente','contestar','aceito','resolvido')),
  tratativa_obs text
);
CREATE INDEX IF NOT EXISTS fin_fornecedor_medicao_itens_idx ON public.fin_fornecedor_medicao_itens (medicao_id, resultado);

CREATE TABLE IF NOT EXISTS public.fin_cadastro_historico (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo text NOT NULL CHECK (tipo IN ('equipamento','chip')),
  chave text NOT NULL,                           -- código do equipamento ou ICCID
  identificadores text[] NOT NULL DEFAULT '{}',
  alvo text,                                     -- plataforma do equipamento ou fornecedor do chip
  status text,
  cliente text,
  modelo text,
  valido_de date NOT NULL,
  valido_ate date                                -- vazio = situação atual
);
CREATE UNIQUE INDEX IF NOT EXISTS fin_cadastro_historico_atual_uq ON public.fin_cadastro_historico (tipo, chave) WHERE valido_ate IS NULL;
CREATE INDEX IF NOT EXISTS fin_cadastro_historico_periodo_idx ON public.fin_cadastro_historico (tipo, valido_de, valido_ate);

ALTER TABLE public.fin_evidencias DROP CONSTRAINT IF EXISTS fin_evidencias_tipo_check;
ALTER TABLE public.fin_evidencias ADD CONSTRAINT fin_evidencias_tipo_check
  CHECK (tipo IN ('regra_alterada','valor_divergente','aumento_valor','boleto_fora_dda','dda_sem_cobranca','aprovacao','pagamento','tributo_divergente','tarifa_alterada','medicao_conferida'));

-- Mudança de regra: agora também guarda os parâmetros da auditoria e o vencimento.
CREATE OR REPLACE FUNCTION public.fin_fornecedor_evidencia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.regras IS DISTINCT FROM OLD.regras OR NEW.tolerancia_pct IS DISTINCT FROM OLD.tolerancia_pct
     OR NEW.competencia_ref IS DISTINCT FROM OLD.competencia_ref OR NEW.auditoria IS DISTINCT FROM OLD.auditoria
     OR NEW.dia_vencimento IS DISTINCT FROM OLD.dia_vencimento THEN
    INSERT INTO public.fin_evidencias (fornecedor_id, tipo, titulo, descricao, dados, user_id)
    VALUES (NEW.id, 'regra_alterada', 'Regra de cobrança alterada', NEW.nome,
      jsonb_build_object('antes', jsonb_build_object('regras', OLD.regras, 'tolerancia_pct', OLD.tolerancia_pct, 'competencia_ref', OLD.competencia_ref, 'auditoria', OLD.auditoria, 'dia_vencimento', OLD.dia_vencimento),
                         'depois', jsonb_build_object('regras', NEW.regras, 'tolerancia_pct', NEW.tolerancia_pct, 'competencia_ref', NEW.competencia_ref, 'auditoria', NEW.auditoria, 'dia_vencimento', NEW.dia_vencimento)),
      auth.uid());
  END IF;
  RETURN NEW;
END $$;

-- Preço incluído, alterado ou excluído também vira evidência.
CREATE OR REPLACE FUNCTION public.fin_tarifa_evidencia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.fornecedor_id ELSE NEW.fornecedor_id END;
BEGIN
  -- Fornecedor sendo excluído (cascata): não há mais a quem ligar a evidência.
  IF NOT EXISTS (SELECT 1 FROM public.fin_fornecedores WHERE id = f) THEN RETURN NULL; END IF;
  INSERT INTO public.fin_evidencias (fornecedor_id, tipo, titulo, descricao, dados, user_id)
  VALUES (f, 'tarifa_alterada',
    CASE TG_OP WHEN 'INSERT' THEN 'Preço incluído' WHEN 'UPDATE' THEN 'Preço alterado' ELSE 'Preço excluído' END,
    CASE WHEN TG_OP = 'DELETE' THEN OLD.servico ELSE NEW.servico END,
    jsonb_build_object('antes', CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END, 'depois', CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END),
    auth.uid());
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fin_tarifa_evidencia ON public.fin_fornecedor_tarifas;
CREATE TRIGGER fin_tarifa_evidencia AFTER INSERT OR UPDATE OR DELETE ON public.fin_fornecedor_tarifas FOR EACH ROW EXECUTE FUNCTION public.fin_tarifa_evidencia();

-- Histórico diário: fecha a linha do que mudou (ou sumiu) e abre outra. Rodar de novo no mesmo dia não duplica.
CREATE OR REPLACE FUNCTION public.fin_atualizar_historico_cadastro()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date; n integer;
BEGIN
  CREATE TEMP TABLE _cad ON COMMIT DROP AS
    SELECT 'equipamento'::text AS tipo, codigo::text AS chave,
           array_remove(ARRAY[nullif(raw->>'Serie',''), nullif(raw->>'Equipamento','')], NULL) AS identificadores,
           nullif(raw->>'Plataforma','') AS alvo, nullif(raw->>'Status','') AS status,
           nullif(raw->>'Cliente','') AS cliente, nullif(raw->>'Modelo','') AS modelo
      FROM public.gsystem_equipamentos
    UNION ALL
    SELECT 'chip', iccid::text, array_remove(ARRAY[iccid::text, nullif(numero::text,'')], NULL),
           nullif(btrim(fornecedor),''), coalesce(nullif(gsystem_status,''), nullif(status,'')), NULL, nullif(plano::text,'')
      FROM public.estoque_chips;

  -- Espelho vazio (sincronização com falha): não fecha nada daquele tipo.
  DELETE FROM public.fin_cadastro_historico h USING _cad c
   WHERE h.valido_ate IS NULL AND h.valido_de = hoje AND h.tipo = c.tipo AND h.chave = c.chave
     AND (h.identificadores, h.alvo, h.status, h.cliente, h.modelo) IS DISTINCT FROM (c.identificadores, c.alvo, c.status, c.cliente, c.modelo);
  UPDATE public.fin_cadastro_historico h SET valido_ate = hoje - 1
   WHERE h.valido_ate IS NULL AND h.valido_de < hoje
     AND EXISTS (SELECT 1 FROM _cad x WHERE x.tipo = h.tipo)
     AND NOT EXISTS (SELECT 1 FROM _cad c WHERE c.tipo = h.tipo AND c.chave = h.chave
       AND (h.identificadores, h.alvo, h.status, h.cliente, h.modelo) IS NOT DISTINCT FROM (c.identificadores, c.alvo, c.status, c.cliente, c.modelo));
  INSERT INTO public.fin_cadastro_historico (tipo, chave, identificadores, alvo, status, cliente, modelo, valido_de)
  SELECT c.tipo, c.chave, c.identificadores, c.alvo, c.status, c.cliente, c.modelo, hoje FROM _cad c
   WHERE NOT EXISTS (SELECT 1 FROM public.fin_cadastro_historico h WHERE h.tipo = c.tipo AND h.chave = c.chave AND h.valido_ate IS NULL);
  GET DIAGNOSTICS n = ROW_COUNT;
  DROP TABLE _cad;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.fin_atualizar_historico_cadastro() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fin_atualizar_historico_cadastro() TO service_role;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fin_fornecedor_tarifas','fin_fornecedor_medicoes','fin_fornecedor_medicao_itens','fin_cadastro_historico']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_all', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Only active staff', t);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_active_staff()) WITH CHECK (public.is_active_staff())', 'Only active staff', t);
    IF t = 'fin_cadastro_historico' THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t);
      EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.can_access_finance())', t || '_all', t);
    ELSE
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.can_access_finance()) WITH CHECK (public.can_access_finance())', t || '_all', t);
    END IF;
  END LOOP;
END $$;

-- Primeira foto agora; depois todo dia às 23:40 de São Paulo (02:40 UTC).
SELECT public.fin_atualizar_historico_cadastro();
DO $$ BEGIN PERFORM cron.unschedule('financeiro-historico-cadastro'); EXCEPTION WHEN OTHERS THEN NULL; END $$;
SELECT cron.schedule('financeiro-historico-cadastro', '40 2 * * *', $job$ SELECT public.fin_atualizar_historico_cadastro(); $job$);
