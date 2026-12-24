-- 23/12/2026: cada empresa (Online e Seu Instalador) usa só as respostas aprendidas dela.
ALTER TABLE public.bot_agente_ensinos ADD COLUMN IF NOT EXISTS empresa text NOT NULL DEFAULT 'Online';
ALTER TABLE public.bot_auto_reply_rules ADD COLUMN IF NOT EXISTS empresa text NOT NULL DEFAULT 'Online';
ALTER TABLE public.bot_aprendizado_sugestoes ADD COLUMN IF NOT EXISTS empresa text NOT NULL DEFAULT 'Online';

-- Respostas já aprovadas: empresa do canal da conversa de onde vieram.
UPDATE public.bot_agente_ensinos e SET empresa = COALESCE(NULLIF(TRIM(ch.empresa), ''), 'Online')
  FROM public.zapi_chats c JOIN public.channels ch ON ch.id = c.channel_id WHERE c.id = e.chat_id;
UPDATE public.bot_aprendizado_sugestoes s SET empresa = COALESCE(NULLIF(TRIM(ch.empresa), ''), 'Online')
  FROM public.zapi_chats c JOIN public.channels ch ON ch.id = c.channel_id WHERE c.id = s.ultima_conversa;
UPDATE public.bot_auto_reply_rules r SET empresa = s.empresa
  FROM public.bot_aprendizado_sugestoes s WHERE s.regra_id = r.id;

-- A mesma pergunta pode ter respostas diferentes em cada empresa.
ALTER TABLE public.bot_aprendizado_sugestoes DROP CONSTRAINT IF EXISTS bot_aprendizado_sugestoes_pacote_chave_key;
DROP INDEX IF EXISTS public.bot_aprendizado_sugestoes_pacote_chave_key;
CREATE UNIQUE INDEX IF NOT EXISTS bot_aprendizado_sugestoes_empresa_pacote_chave_key
  ON public.bot_aprendizado_sugestoes (empresa, pacote, chave);
CREATE INDEX IF NOT EXISTS bot_agente_ensinos_empresa_idx ON public.bot_agente_ensinos (empresa, status, criado_em DESC);
