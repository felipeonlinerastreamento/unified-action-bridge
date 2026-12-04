-- Auditoria de qualidade do atendimento no chat com IA (Configurações › Auditoria de qualidade).
-- Por enquanto só administradores e gestores veem e configuram.
CREATE TABLE IF NOT EXISTS public.auditoria_qualidade_config (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ativo boolean NOT NULL DEFAULT false,
  setores text[] NOT NULL DEFAULT '{}',          -- vazio = todos os setores
  percentual integer NOT NULL DEFAULT 100 CHECK (percentual BETWEEN 0 AND 100),
  criterios jsonb,                               -- null = critérios padrão do sistema
  instrucoes text,                               -- regras da empresa (ex.: "confirmar a placa")
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid
);
INSERT INTO public.auditoria_qualidade_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.auditoria_qualidade (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL,
  encerrada_em timestamptz NOT NULL,             -- closed_at da conversa auditada
  operador_id uuid,
  setor text,
  contato text,
  nota numeric(4,1),
  notas jsonb NOT NULL DEFAULT '{}',
  resumo text,
  pontos jsonb NOT NULL DEFAULT '[]',
  mensagens integer,
  modelo text,
  tokens_entrada integer,
  tokens_saida integer,
  nota_revisada numeric(4,1),
  comentario_revisao text,
  revisado_por uuid,
  revisado_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (chat_id, encerrada_em)
);
CREATE INDEX IF NOT EXISTS auditoria_qualidade_operador_idx ON public.auditoria_qualidade (operador_id, encerrada_em DESC);
CREATE INDEX IF NOT EXISTS auditoria_qualidade_data_idx ON public.auditoria_qualidade (encerrada_em DESC);

ALTER TABLE public.auditoria_qualidade_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria_qualidade ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Gestão lê config da auditoria" ON public.auditoria_qualidade_config;
CREATE POLICY "Gestão lê config da auditoria" ON public.auditoria_qualidade_config FOR SELECT TO authenticated
  USING ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')));
DROP POLICY IF EXISTS "Gestão altera config da auditoria" ON public.auditoria_qualidade_config;
CREATE POLICY "Gestão altera config da auditoria" ON public.auditoria_qualidade_config FOR UPDATE TO authenticated
  USING ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')))
  WITH CHECK ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')));

DROP POLICY IF EXISTS "Gestão lê auditorias" ON public.auditoria_qualidade;
CREATE POLICY "Gestão lê auditorias" ON public.auditoria_qualidade FOR SELECT TO authenticated
  USING ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')));
DROP POLICY IF EXISTS "Gestão revisa auditorias" ON public.auditoria_qualidade;
CREATE POLICY "Gestão revisa auditorias" ON public.auditoria_qualidade FOR UPDATE TO authenticated
  USING ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')))
  WITH CHECK ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')));
-- Inserir: só o servidor (service role), que é quem chama a IA.

DROP POLICY IF EXISTS "Only active staff" ON public.auditoria_qualidade_config;
CREATE POLICY "Only active staff" ON public.auditoria_qualidade_config AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_active_staff())) WITH CHECK ((SELECT public.is_active_staff()));
DROP POLICY IF EXISTS "Only active staff" ON public.auditoria_qualidade;
CREATE POLICY "Only active staff" ON public.auditoria_qualidade AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_active_staff())) WITH CHECK ((SELECT public.is_active_staff()));
