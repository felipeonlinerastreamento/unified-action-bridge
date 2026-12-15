-- Meu Desempenho: contribuições do operador que melhoram o atendimento.
-- Conta, por pessoa, os ajustes feitos no robô de atendimento, no cadastro de clientes
-- e no assistente de IA. Só ações de quem está logado (auth.uid()); rotinas automáticas
-- e sincronizações (service role) não contam. Uma contribuição por pessoa, tipo,
-- item e dia (editar o mesmo cliente 5 vezes no dia conta 1).

CREATE TABLE IF NOT EXISTS public.contribuicoes_operador (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('robo', 'cadastro_cliente', 'assistente_ia')),
  acao text NOT NULL,                 -- ex.: "Ensinou o robô", "Atualizou o cadastro"
  entidade text NOT NULL,             -- tabela de origem
  entidade_id text NOT NULL DEFAULT '',
  descricao text,                     -- nome do cliente, trecho do ensino etc.
  dia date NOT NULL DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo')::date),
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, tipo, acao, entidade, entidade_id, dia)
);
CREATE INDEX IF NOT EXISTS contribuicoes_operador_user_dia_idx ON public.contribuicoes_operador (user_id, dia DESC);

ALTER TABLE public.contribuicoes_operador ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Vê as próprias contribuições" ON public.contribuicoes_operador;
CREATE POLICY "Vê as próprias contribuições" ON public.contribuicoes_operador FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'gestor'));
DROP POLICY IF EXISTS "Only active staff" ON public.contribuicoes_operador;
CREATE POLICY "Only active staff" ON public.contribuicoes_operador AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT ON public.contribuicoes_operador TO authenticated;
GRANT ALL ON public.contribuicoes_operador TO service_role;
-- Escrita só pelos gatilhos abaixo (security definer).

CREATE OR REPLACE FUNCTION public.registrar_contribuicao(p_tipo text, p_acao text, p_entidade text, p_entidade_id text, p_descricao text, p_user uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user uuid := coalesce(p_user, auth.uid());
BEGIN
  -- Sem usuário (rotina, sincronização com service role e sem autor informado): não conta.
  IF v_user IS NULL THEN RETURN; END IF;
  INSERT INTO public.contribuicoes_operador (user_id, tipo, acao, entidade, entidade_id, descricao)
  VALUES (v_user, p_tipo, p_acao, p_entidade, coalesce(p_entidade_id, ''), left(p_descricao, 200))
  ON CONFLICT DO NOTHING;
EXCEPTION WHEN OTHERS THEN
  -- Contabilizar nunca pode impedir a ação do usuário.
  RAISE WARNING 'registrar_contribuicao: %', SQLERRM;
END $$;
REVOKE ALL ON FUNCTION public.registrar_contribuicao(text, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;

-- Robô de atendimento --------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_contrib_robo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'bot_agente_ensinos' THEN
    PERFORM public.registrar_contribuicao('robo', 'Ensinou o robô', TG_TABLE_NAME, NEW.id::text, NEW.texto, NEW.criado_por);
  ELSIF TG_TABLE_NAME = 'bot_avaliacoes' THEN
    PERFORM public.registrar_contribuicao('robo', 'Avaliou resposta do robô', TG_TABLE_NAME, NEW.message_id::text, NEW.texto_robo, NEW.user_id);
  ELSIF TG_TABLE_NAME = 'bot_auto_reply_rules' THEN
    IF TG_OP = 'INSERT' OR NEW.reply_text IS DISTINCT FROM OLD.reply_text OR NEW.keywords IS DISTINCT FROM OLD.keywords OR NEW.is_enabled IS DISTINCT FROM OLD.is_enabled THEN
      PERFORM public.registrar_contribuicao('robo', 'Ajustou resposta do robô', TG_TABLE_NAME, NEW.id::text, NEW.name,
        CASE WHEN TG_OP = 'INSERT' THEN NEW.created_by ELSE coalesce(NEW.updated_by, auth.uid()) END);
    END IF;
  ELSIF TG_TABLE_NAME = 'bot_aprendizado_sugestoes' THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('aprovada', 'descartada') THEN
      PERFORM public.registrar_contribuicao('robo', 'Revisou sugestão do robô', TG_TABLE_NAME, NEW.id::text, NEW.intencao, NEW.decidido_por);
    END IF;
  END IF;
  RETURN NULL;
END $$;

DO $$
BEGIN
  IF to_regclass('public.bot_agente_ensinos') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_contrib_robo ON public.bot_agente_ensinos;
    CREATE TRIGGER trg_contrib_robo AFTER INSERT ON public.bot_agente_ensinos FOR EACH ROW EXECUTE FUNCTION public.trg_contrib_robo();
  END IF;
  IF to_regclass('public.bot_avaliacoes') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_contrib_robo ON public.bot_avaliacoes;
    CREATE TRIGGER trg_contrib_robo AFTER INSERT ON public.bot_avaliacoes FOR EACH ROW EXECUTE FUNCTION public.trg_contrib_robo();
  END IF;
  IF to_regclass('public.bot_auto_reply_rules') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_contrib_robo ON public.bot_auto_reply_rules;
    CREATE TRIGGER trg_contrib_robo AFTER INSERT OR UPDATE ON public.bot_auto_reply_rules FOR EACH ROW EXECUTE FUNCTION public.trg_contrib_robo();
  END IF;
  IF to_regclass('public.bot_aprendizado_sugestoes') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_contrib_robo ON public.bot_aprendizado_sugestoes;
    CREATE TRIGGER trg_contrib_robo AFTER UPDATE ON public.bot_aprendizado_sugestoes FOR EACH ROW EXECUTE FUNCTION public.trg_contrib_robo();
  END IF;
END $$;

-- Cadastro de clientes -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_contrib_cadastro()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  -- Campos mantidos por rotinas/sincronização: mudar só eles não é atualização de cadastro.
  ignorar text[] := ARRAY['updated_at', 'is_active', 'situacao_gsystem', 'situacao_gsystem_em'];
  v_empresa uuid;
  v_nome text;
BEGIN
  IF TG_TABLE_NAME = 'companies' THEN
    IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - ignorar) = (to_jsonb(OLD) - ignorar) THEN RETURN NULL; END IF;
    PERFORM public.registrar_contribuicao('cadastro_cliente', CASE WHEN TG_OP = 'INSERT' THEN 'Cadastrou cliente' ELSE 'Atualizou o cadastro' END, 'companies', NEW.id::text, NEW.name, NULL);
  ELSE
    v_empresa := CASE WHEN TG_OP = 'DELETE' THEN OLD.company_id ELSE NEW.company_id END;
    SELECT name INTO v_nome FROM public.companies WHERE id = v_empresa;
    PERFORM public.registrar_contribuicao('cadastro_cliente', 'Atualizou o cadastro', 'companies', v_empresa::text, v_nome, NULL);
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_contrib_cadastro ON public.companies;
CREATE TRIGGER trg_contrib_cadastro AFTER INSERT OR UPDATE ON public.companies FOR EACH ROW EXECUTE FUNCTION public.trg_contrib_cadastro();
DROP TRIGGER IF EXISTS trg_contrib_cadastro ON public.company_phones;
CREATE TRIGGER trg_contrib_cadastro AFTER INSERT OR UPDATE OR DELETE ON public.company_phones FOR EACH ROW EXECUTE FUNCTION public.trg_contrib_cadastro();

-- Assistente de IA -----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_contrib_assistente()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'ai_assistant_config' THEN
    IF (to_jsonb(NEW) - 'updated_at') = (to_jsonb(OLD) - 'updated_at') THEN RETURN NULL; END IF;
    PERFORM public.registrar_contribuicao('assistente_ia', 'Nova instrução no assistente', TG_TABLE_NAME, NEW.id::text, NULL, NULL);
  ELSIF TG_TABLE_NAME = 'ai_knowledge_docs' THEN
    PERFORM public.registrar_contribuicao('assistente_ia', 'Enviou documento ao assistente', TG_TABLE_NAME, NEW.id::text, NEW.file_name, NEW.uploaded_by);
  ELSIF TG_TABLE_NAME = 'ai_assistant_files' THEN
    PERFORM public.registrar_contribuicao('assistente_ia', 'Enviou arquivo ao assistente', TG_TABLE_NAME, NEW.id::text, NEW.file_name, NEW.uploaded_by);
  END IF;
  RETURN NULL;
END $$;

DO $$
BEGIN
  IF to_regclass('public.ai_assistant_config') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_contrib_assistente ON public.ai_assistant_config;
    CREATE TRIGGER trg_contrib_assistente AFTER UPDATE ON public.ai_assistant_config FOR EACH ROW EXECUTE FUNCTION public.trg_contrib_assistente();
  END IF;
  IF to_regclass('public.ai_knowledge_docs') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_contrib_assistente ON public.ai_knowledge_docs;
    CREATE TRIGGER trg_contrib_assistente AFTER INSERT ON public.ai_knowledge_docs FOR EACH ROW EXECUTE FUNCTION public.trg_contrib_assistente();
  END IF;
  IF to_regclass('public.ai_assistant_files') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_contrib_assistente ON public.ai_assistant_files;
    CREATE TRIGGER trg_contrib_assistente AFTER INSERT ON public.ai_assistant_files FOR EACH ROW EXECUTE FUNCTION public.trg_contrib_assistente();
  END IF;
END $$;
