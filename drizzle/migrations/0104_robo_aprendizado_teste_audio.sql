-- Robô: aprendizado com as conversas (sugestões para aprovação por pacote), teste manual por conversa
-- e transcrição de áudio.

-- 1) Teste manual: a gestão permite, e o operador liga o robô numa conversa específica.
ALTER TABLE public.bot_auto_reply_settings ADD COLUMN IF NOT EXISTS permite_teste_manual boolean NOT NULL DEFAULT false;
ALTER TABLE public.zapi_chats ADD COLUMN IF NOT EXISTS robo_ativo boolean NOT NULL DEFAULT false;
ALTER TABLE public.zapi_chats ADD COLUMN IF NOT EXISTS robo_ativo_por uuid;
ALTER TABLE public.zapi_chats ADD COLUMN IF NOT EXISTS robo_ativo_em timestamptz;
CREATE INDEX IF NOT EXISTS zapi_chats_robo_ativo_idx ON public.zapi_chats (id) WHERE robo_ativo;

-- 2) Pacote do assunto (Primeiras interações, Agendamento, Comercial...).
ALTER TABLE public.bot_auto_reply_rules ADD COLUMN IF NOT EXISTS pacote text;

-- 3) Transcrição de áudio (texto do áudio do cliente).
ALTER TABLE public.zapi_messages ADD COLUMN IF NOT EXISTS transcricao text;

-- 4) Aprendizado: intenções sugeridas a partir das conversas reais.
CREATE TABLE IF NOT EXISTS public.bot_aprendizado_sugestoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pacote text NOT NULL,
  intencao text NOT NULL,                 -- nome curto do assunto (ex.: "Localização do veículo")
  chave text NOT NULL,                    -- intenção normalizada, para juntar ocorrências
  exemplos_cliente jsonb NOT NULL DEFAULT '[]',   -- frases reais do cliente (até 10)
  resposta_operador text,                 -- melhor resposta real do operador
  respostas jsonb NOT NULL DEFAULT '[]',  -- 2 a 3 versões humanizadas e diretas
  palavras_chave text[] NOT NULL DEFAULT '{}',
  setor text,
  produto_relacionado text,
  ocorrencias integer NOT NULL DEFAULT 1,
  ultima_conversa uuid,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovada', 'descartada')),
  regra_id uuid,                          -- bot_auto_reply_rules criada na aprovação
  decidido_por uuid,
  decidido_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pacote, chave)
);
CREATE TABLE IF NOT EXISTS public.bot_aprendizado_conversas (
  chat_id uuid NOT NULL,
  encerrada_em timestamptz NOT NULL,
  pares integer NOT NULL DEFAULT 0,
  analisada_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, encerrada_em)
);

ALTER TABLE public.bot_aprendizado_sugestoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bot_aprendizado_conversas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Gestão vê sugestões do robô" ON public.bot_aprendizado_sugestoes;
CREATE POLICY "Gestão vê sugestões do robô" ON public.bot_aprendizado_sugestoes FOR SELECT TO authenticated
  USING ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')));
DROP POLICY IF EXISTS "Gestão decide sugestões do robô" ON public.bot_aprendizado_sugestoes;
CREATE POLICY "Gestão decide sugestões do robô" ON public.bot_aprendizado_sugestoes FOR UPDATE TO authenticated
  USING ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')))
  WITH CHECK ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')));
DROP POLICY IF EXISTS "Gestão vê conversas analisadas" ON public.bot_aprendizado_conversas;
CREATE POLICY "Gestão vê conversas analisadas" ON public.bot_aprendizado_conversas FOR SELECT TO authenticated
  USING ((SELECT public.has_role(auth.uid(), 'admin')) OR (SELECT public.has_role(auth.uid(), 'gestor')));
DROP POLICY IF EXISTS "Only active staff" ON public.bot_aprendizado_sugestoes;
CREATE POLICY "Only active staff" ON public.bot_aprendizado_sugestoes AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_active_staff())) WITH CHECK ((SELECT public.is_active_staff()));
DROP POLICY IF EXISTS "Only active staff" ON public.bot_aprendizado_conversas;
CREATE POLICY "Only active staff" ON public.bot_aprendizado_conversas AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_active_staff())) WITH CHECK ((SELECT public.is_active_staff()));
